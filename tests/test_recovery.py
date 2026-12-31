"""Durability tests: real local mock HTTP gateway and real server process restart."""
import copy, json, os, re, socket, subprocess, sys, tempfile, threading, time, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import httpx

ROOT=Path(__file__).resolve().parents[1]

class TestDurableRecovery(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.proc=None
        self.calls=[]
        self.mode="healthy"
        self.block_entered=threading.Event()
        self.block_release=threading.Event()
        self.block_once=False
        lesson=json.loads((ROOT/"demo.json").read_text())["lessons"][0]
        content=copy.deepcopy({k:lesson[k] for k in ("title","summary","notes","exercises","project","criteria","quiz")})
        content["objectives"]=["Understand REST","Run FastAPI","Test a route"]
        content["notes"].append("Use the task API to practice.")
        owner=self
        class Gateway(BaseHTTPRequestHandler):
            def do_POST(self):
                payload=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                prompt=payload["messages"][-1]["content"]
                day=int(re.search(r"Day: (\d+)",prompt).group(1))
                model=payload["model"]
                owner.calls.append((time.time(),self.path,model,day))
                if owner.mode=="block" and day==2 and not owner.block_once and model!="other":
                    owner.block_once=True;owner.block_entered.set();owner.block_release.wait(20)
                if owner.mode=="limited" and day>=2 and model!="other":
                    status=429;body={"error":{"message":"temporary rate limit"}}
                else:
                    status=200;body={"choices":[{"message":{"content":json.dumps(content)}}]}
                try:
                    raw=json.dumps(body).encode();self.send_response(status)
                    if status==429:self.send_header("Retry-After","7")
                    self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(raw)));self.end_headers();self.wfile.write(raw)
                except (BrokenPipeError,ConnectionResetError):pass
            def log_message(self,*args):pass
        self.gateway=ThreadingHTTPServer(("127.0.0.1",0),Gateway)
        threading.Thread(target=self.gateway.serve_forever,daemon=True).start()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0));self.port=sock.getsockname()[1]
        self.client=httpx.Client(base_url=f"http://127.0.0.1:{self.port}",trust_env=False,timeout=3)
        self.start()
        self.ids=[]
        for name in ("primary","backup"):
            r=self.client.post("/api/providers",json={"name":name,"kind":"freellm","base_url":f"http://127.0.0.1:{self.gateway.server_port}/{name}/v1","api_key":name+"-key"})
            self.assertEqual(r.status_code,201,r.text);self.ids.append(r.json()["id"])
        response=self.client.put("/api/failover",json={"targets":[{"provider_id":self.ids[1],"model":"backup"}],"discover_local":False,"recovery_initial_delay_seconds":5,"recovery_max_delay_seconds":10})
        self.assertEqual(response.status_code,200,response.text)
        self.policy=response.json()

    def tearDown(self):
        self.block_release.set()
        self.stop()
        self.client.close()
        self.gateway.shutdown();self.gateway.server_close()
        self.tmp.cleanup()

    def start(self):
        env={**os.environ,"LEARNFORGE_DATA":self.tmp.name}
        self.proc=subprocess.Popen([sys.executable,"-m","uvicorn","app:app","--host","127.0.0.1","--port",str(self.port),"--log-level","error"],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        deadline=time.monotonic()+10
        while time.monotonic()<deadline:
            if self.proc.poll() is not None:self.fail("Learnforge process exited during startup")
            try:
                if self.client.get("/api/courses").status_code==200:return
            except httpx.HTTPError:pass
            time.sleep(.05)
        self.fail("Learnforge process did not start")

    def stop(self):
        if self.proc and self.proc.poll() is None:
            # Simulate a hard crash, not an API resume or graceful cleanup.
            self.proc.kill();self.proc.wait(timeout=5)
        self.proc=None

    def submit(self,model="primary",multi=True,failover=True):
        form={"youtube_url":"https://youtu.be/0sOvCWFmrtA","title":"Durable course "+model,"model":model,"provider_id":self.ids[0],"provider_consent":True,"auto_failover":failover,"fallback_consent":True,"auto_recovery":True,"failover_revision":self.policy["revision"],"video_minutes":5,"study_minutes":60,
              "pasted":"0:00\nREST API fundamentals\n5:01\nFastAPI routes\n10:02\nPractical validation" if multi else "0:00\nREST API fundamentals\n0:30\nFastAPI routes"}
        r=self.client.post("/api/courses/youtube",data=form)
        self.assertEqual(r.status_code,202,r.text);return r.json()["id"]

    def get(self,cid):return self.client.get("/api/courses/"+cid).json()

    def wait_for(self,cid,states,timeout=12):
        deadline=time.monotonic()+timeout
        while time.monotonic()<deadline:
            c=self.get(cid)
            if c["status"] in states:return c
            if c["status"]=="error":self.fail(c["message"])
            time.sleep(.05)
        c=self.get(cid);self.fail("Unexpected state: "+str({k:c.get(k) for k in ("status","message","next_retry_at","retry_streak","last_retry_reason","ai_route_state","ai_events")})+" now="+str(time.time())+" calls="+str(self.calls))

    def test_all_providers_rate_limited_retry_after_restart_and_other_course(self):
        self.mode="limited"
        cid=self.submit()
        c=self.wait_for(cid,{"retry_wait"})
        self.assertEqual(len(c["lessons"]),1)
        first=copy.deepcopy(c["lessons"][0]);due=c["next_retry_at"]
        self.assertEqual(c["retry_streak"],1)
        self.assertGreaterEqual(due,max(x[0] for x in self.calls if x[3]==2)-.1+7)
        self.client.patch(f"/api/courses/{cid}/progress/1",json={"note":"Keep across restart","bookmark":True})
        # A waiting course must not block an unrelated queued course.
        other=self.submit("other",multi=False,failover=False)
        self.assertEqual(self.wait_for(other,{"ready"})["status"],"ready")
        before=len([x for x in self.calls if x[2]!="other"])
        self.stop();self.start()
        c=self.get(cid)
        self.assertEqual(c["status"],"retry_wait")
        self.assertEqual(c["next_retry_at"],due)
        self.assertEqual(c["lessons"][0],first)
        self.mode="healthy"
        # Wait until the persisted Retry-After then verify automatic completion.
        c=self.wait_for(cid,{"ready"},timeout=15)
        self.assertEqual(len(c["lessons"]),3)
        self.assertEqual(c["lessons"][0],first)
        self.assertEqual(c["progress"]["1"]["note"],"Keep across restart")
        self.assertTrue(c["progress"]["1"]["bookmark"])
        resumed=[x for x in self.calls if x[2]!="other"][before:]
        self.assertTrue(resumed);self.assertGreaterEqual(resumed[0][0],due-.05)
        self.assertEqual([x[3] for x in resumed],[2,3])
        self.assertEqual(c["retry_streak"],0);self.assertIsNone(c["next_retry_at"])

    def test_crash_mid_generation_and_manual_pause_survives_restart(self):
        self.mode="block";cid=self.submit()
        self.assertTrue(self.block_entered.wait(6),"Day 2 request not started")
        c=self.get(cid);self.assertEqual(len(c["lessons"]),1)
        first=copy.deepcopy(c["lessons"][0])
        # Kill the process while it is generating a lesson, before committing it.
        self.stop();self.block_release.set();self.mode="healthy";self.start()
        c=self.wait_for(cid,{"ready"})
        self.assertEqual([l["id"] for l in c["lessons"]],[1,2,3]);self.assertEqual(c["lessons"][0],first)
        self.assertEqual([x[3] for x in self.calls],[1,2,2,3])
        # Paused jobs must not restart on their own.
        self.mode="limited";cid2=self.submit();c=self.wait_for(cid2,{"retry_wait"})
        due=c["next_retry_at"];r=self.client.post(f"/api/courses/{cid2}/pause");self.assertEqual(r.status_code,200)
        calls_before=len(self.calls);self.stop();self.start()
        self.assertEqual(self.get(cid2)["status"],"paused");self.assertEqual(len(self.calls),calls_before)
        self.mode="healthy"
        r=self.client.post(f"/api/courses/{cid2}/continue");self.assertEqual(r.status_code,200,r.text)
        c=self.wait_for(cid2,{"ready"},timeout=22)
        self.assertEqual(len(c["lessons"]),3)
        self.assertGreaterEqual(self.calls[calls_before][0],due-.05)

if __name__=="__main__":unittest.main()
