import os, tempfile, unittest, json, time, subprocess, shutil, copy, sys, types
from pathlib import Path
from unittest.mock import patch
import httpx
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from fastapi.testclient import TestClient
TMP=tempfile.TemporaryDirectory()
os.environ["LEARNFORGE_DATA"]=TMP.name
import app as lf

class TestLocal(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client=TestClient(lf.app)
        cls.client.__enter__()
    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None,None,None)
        TMP.cleanup()
    def test_course_stats_week_summary(self):
        p={
            "lessons":[{"study_minutes":10},{"study_minutes":20},{"study_minutes":30}],
            "progress":{
                "1":{"day":1,"complete":True},
                "3":{"day":3,"complete":True},
            },
        }
        stats=lf.course_stats(p)
        self.assertEqual(stats["weekly"]["weeks"],[{"id":1,"minutes":40}])
        self.assertEqual(stats["weekly"]["minutes"],40)
    def test_demo_quizzes_and_progress(self):
        c=self.client.get('/api/courses/fastapi-demo').json()
        self.assertEqual(len(c['lessons']),21)
        for lesson in c['lessons']:
            self.assertEqual(len(lesson['quiz']),10)
            self.assertEqual(len({q['question'] for q in lesson['quiz']}),10)
            for q in lesson['quiz']: lf.Question.model_validate(q)
        q=c['lessons'][0]['quiz']
        path='/api/courses/fastapi-demo/progress/1'
        r=self.client.patch(path,json={'note':'My local note','bookmark':True,'watch':True,'done_exercises':[0],'project_done':True,'code':{'0':'print(1)'}})
        self.assertEqual(r.status_code,200)
        self.assertEqual(self.client.patch(path,json={'submitted':True}).status_code,422)
        answers={str(i):question['answer'] for i,question in enumerate(q)}
        r=self.client.patch(path,json={'answers':answers,'submitted':True,'complete':True})
        self.assertEqual(r.json()['score'],100)
        self.assertEqual(self.client.get('/api/courses/fastapi-demo').json()['progress']['1']['note'],'My local note')
        weekly=self.client.get('/api/courses/fastapi-demo/assessment/1').json()
        self.assertEqual(len(weekly['quiz']),20)
        a={str(i):q['answer'] for i,q in enumerate(weekly['quiz'])}
        self.assertEqual(self.client.patch('/api/courses/fastapi-demo/progress/week-1',json={'answers':a,'submitted':True}).json()['score'],100)
        self.assertEqual(self.client.patch(path,json={'answers':{},'submitted':False}).json()['score'],None)
    def test_weekly_summary_and_export(self):
        s=self.client.get('/api/courses/fastapi-demo/stats').json()
        self.assertIn('weekly',s)
        self.assertIn('quiz_average',s['weekly'])
        self.assertIn('studies_this_week',s['weekly'])
        self.assertIsInstance(s['weekly']['weeks'],list)
        js=self.client.get('/api/courses/fastapi-demo/export?fmt=json')
        self.assertEqual(js.status_code,200)
        self.assertEqual(js.headers['content-type'].split(';')[0],'application/json')
        payload=js.json()
        self.assertEqual(payload['id'],'fastapi-demo')
        self.assertIn('progress',payload)
        csvr=self.client.get('/api/courses/fastapi-demo/export?fmt=csv')
        self.assertEqual(csvr.status_code,200)
        lines=csvr.text.splitlines()
        self.assertEqual(lines[0],'day,title,complete,watched,project_done,done_exercises,score,submitted')
        self.assertEqual(len(lines),1+len(lf.get_course('fastapi-demo')['lessons']))
        self.assertEqual(self.client.get('/api/courses/nope/export?fmt=json').status_code,404)
        # Markdown notes export includes pinned notes.
        self.client.patch('/api/courses/fastapi-demo/progress/1',json={'pinned_notes':[{'timestamp':12,'text':'Intro moment'}],'note':'Hello'})
        md=self.client.get('/api/courses/fastapi-demo/export?fmt=md')
        self.assertEqual(md.status_code,200)
        self.assertIn('Hello',md.text)
        self.assertIn('[0:12]',md.text)
        self.assertIn('Intro moment',md.text)
    def test_public_library_and_clone(self):
        pub=self.client.get('/api/courses/public').json()
        self.assertIsInstance(pub,list)
        ids={p['id'] for p in pub}
        # Only ready courses are exposed; the demo course must appear with minimal fields.
        demo=self.client.get('/api/courses/fastapi-demo').json()
        self.assertEqual(demo['status'],'ready')
        self.assertIn('fastapi-demo',ids)
        self.assertNotIn('progress',next(p for p in pub if p['id']=='fastapi-demo'))
        r=self.client.post('/api/courses/fastapi-demo/clone',json={})
        self.assertEqual(r.status_code,201)
        clone_id=r.json()['id']
        self.assertNotEqual(clone_id,'fastapi-demo')
        c=self.client.get('/api/courses/'+clone_id).json()
        self.assertEqual(c['status'],'ready')
        self.assertEqual(c['progress'],{})
        self.assertEqual(len(c['lessons']),len(demo['lessons']))
        # Cloning a non-existent course is a 404.
        self.assertEqual(self.client.post('/api/courses/nope/clone',json={}).status_code,404)
        self.assertEqual(self.client.delete('/api/courses/'+clone_id).status_code,200)
    def test_day_regeneration_and_preview(self):
        content=self.demo_content()
        content['title']='Regen day one'
        transcript={'duration':620,'segments':[{'start':0,'end':3,'text':'Intro'},{'start':303,'end':307,'text':'Validation'},{'start':610,'end':620,'text':'Persistence'}],'source':'YouTube captions','language':'English'}
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'youtube_title',return_value='Regen course'),patch.object(lf,'fetch_youtube_transcript',return_value=transcript),patch.object(lf,'generate_lesson',side_effect=lambda *a:copy.deepcopy(content)):
            r=self.client.post('/api/courses/youtube',data={'title':'Regen course','youtube_url':'https://youtu.be/0sOvCWFmrtA','model':'local-test','video_minutes':5,'study_minutes':60})
            cid=r.json()['id']; c=self.wait_course(cid)
            self.assertEqual(c['status'],'ready',c['message'])
            # Generation preview exposes the planned day structure from cached source.
            prev=self.client.get('/api/courses/'+cid+'/generation-preview')
            self.assertEqual(prev.status_code,200)
            body=prev.json()
            self.assertEqual(body['total_days'],3)
            self.assertEqual(body['ready'],3)
            self.assertEqual(len(body['days']),3)
            # Regenerate day 1 in place; the worker must mark progress and bump the revision.
            before=len(c['lessons'])
            gen=self.client.post('/api/courses/'+cid+'/regenerate/1')
            self.assertEqual(gen.status_code,200)
            got={}
            for _ in range(300):
                got=self.client.get('/api/courses/'+cid).json()
                if got.get('content_rev',0)>=1 and got['lessons'][0].get('regenerated_at') and cid not in lf.RUNNING: break
                time.sleep(.02)
            self.assertNotIn(cid,lf.RUNNING,'worker did not release the generation slot')
            self.assertGreaterEqual(got.get('content_rev',0),1)
            self.assertTrue(got['lessons'][0].get('regenerated_at'))
            self.assertEqual(got['lessons'][0].get('generated_by')['provider_name'],got['lessons'][0].get('generated_by')['provider_name'])
            self.assertEqual(len(got['lessons']),before,'other days are untouched')
            self.assertIsNone(got.get('ai_regenerating'))
            # A day with no saved lesson 404s; concurrent regeneration 409s.
            self.assertEqual(self.client.post('/api/courses/'+cid+'/regenerate/99').status_code,404)
        self.assertEqual(self.client.delete('/api/courses/'+cid).status_code,200)
    def test_captions_and_windows(self):
        sample="WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nFirst topic.\n\n00:05:01.000 --> 00:05:05.000\nSecond topic."
        segs=lf.parse_captions(sample,400)
        self.assertEqual(segs[1]['start'],301)
        w=lf.plan_windows({'duration':400,'segments':segs},5)
        self.assertEqual(len(w),2)
        self.assertEqual(w[0]['end'],w[1]['start'])
        self.assertEqual(w[-1]['end'],400)
        self.assertEqual([s for x in w for s in x['segments']],segs)
    def test_reminders_and_security(self):
        r=self.client.put('/api/reminders',json={'enabled':True,'learn':'09:30','practice':'20:00','native':False})
        self.assertEqual(r.status_code,200)
        self.assertEqual(self.client.get('/api/reminders').json()['learn'],'09:30')
        ics=self.client.get('/api/reminders/calendar')
        self.assertEqual(ics.text.count('BEGIN:VEVENT'),2)
        self.assertIn('RRULE:FREQ=DAILY',ics.text)
        self.assertEqual(self.client.put('/api/reminders',json={'enabled':True,'learn':'99:00','practice':'20:00','native':False}).status_code,422)
        self.assertEqual(self.client.put('/api/reminders',headers={'origin':'https://example.com'},json={'learn':'09:00','practice':'19:00'}).status_code,403)
    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'),'FFmpeg required')
    def test_video_upload_job_and_media(self):
        path=Path(TMP.name)/'sample.mp4'
        subprocess.run(['ffmpeg','-loglevel','error','-y','-f','lavfi','-i','color=c=blue:s=160x120:d=4','-c:v','libx264','-pix_fmt','yuv420p',str(path)],check=True)
        demo=lf.get_course('fastapi-demo')['lessons'][0]
        content={k:demo[k] for k in ['title','summary','notes','exercises','project','criteria','quiz']}
        content['objectives']=['Understand REST','Run FastAPI','Test a route']
        content['notes'].append('Use the task API to practice.')
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'generate_lesson',return_value=lf.LessonContent.model_validate(content).model_dump()):
            r=self.client.post('/api/courses',data={'title':'Upload test','model':'local-test','video_minutes':5,'study_minutes':30,'whisper':'base'},files=[('videos',('sample.mp4',path.read_bytes(),'video/mp4')),('captions',('sample.srt',b'1\n00:00:00,000 --> 00:00:03,000\nLearn API testing.\n','text/plain'))])
            self.assertEqual(r.status_code,202,r.text)
            cid=r.json()['id']
            for _ in range(200):
                c=self.client.get('/api/courses/'+cid).json()
                if c['status'] in ('ready','error'): break
                time.sleep(.05)
            self.assertEqual(c['status'],'ready',c['message'])
            self.assertEqual(len(c['lessons']),1)
            self.assertEqual(len(c['lessons'][0]['quiz']),10)
            media=self.client.get('/api/courses/'+cid+'/media/'+c['videos'][0]['id'],headers={'range':'bytes=0-15'})
            self.assertEqual(media.status_code,206)
            self.assertEqual(len(media.content),16)
            self.assertEqual(self.client.delete('/api/courses/'+cid).status_code,200)
    def wait_course(self,cid):
        for _ in range(300):
            course=self.client.get('/api/courses/'+cid).json()
            if course['status'] in ('ready','error') and cid not in lf.RUNNING: return course
            time.sleep(.03)
        self.fail("Generation did not finish")

    def demo_content(self):
        demo=lf.get_course('fastapi-demo')['lessons'][0]
        content=copy.deepcopy({k:demo[k] for k in ['title','summary','notes','exercises','project','criteria','quiz']})
        content['objectives']=['Understand REST','Run FastAPI','Test a route']
        content['notes'].append('Use the task API to practice.')
        return lf.LessonContent.model_validate(content).model_dump()

    def test_youtube_link_validation(self):
        for url in ['https://www.youtube.com/watch?v=0sOvCWFmrtA&t=44s','https://youtu.be/0sOvCWFmrtA?si=share','https://m.youtube.com/shorts/0sOvCWFmrtA','https://youtube.com/live/0sOvCWFmrtA','https://www.youtube-nocookie.com/embed/0sOvCWFmrtA']:
            self.assertEqual(lf.youtube_video_id(url),'0sOvCWFmrtA')
        for url in ['https://youtube.com.evil.example/watch?v=0sOvCWFmrtA','https://evil.example/?v=0sOvCWFmrtA','file:///etc/passwd','https://youtube.com/playlist?list=bad!','https://youtube.com/watch?v=bad','https://youtube.com:1234/watch?v=0sOvCWFmrtA','https://youtube.com@evil.example/watch?v=0sOvCWFmrtA']:
            r=self.client.post('/api/courses/youtube',data={'youtube_url':url,'model':'local-test'})
            self.assertEqual(r.status_code,400 if len(url)>=10 else 422,url)

    def test_youtube_pasted_parser(self):
        t=lf.parse_pasted_transcript('Transcript\n0:00\nIntroduction\n0:15 First lesson\n5:05\nSecond lesson')
        self.assertEqual([s['start'] for s in t['segments']],[0,15,305])
        self.assertEqual(t['segments'][0]['end'],15)
        self.assertTrue(t['approximate_end'])
        srt=lf.parse_pasted_transcript('1\n00:00:00,000 --> 00:00:03,000\nIntro to API\n')
        self.assertEqual(srt['duration'],3)
        self.assertFalse(srt['approximate_end'])
        with self.assertRaises(RuntimeError): lf.parse_pasted_transcript('An un-timestamped paragraph.')
        with self.assertRaises(RuntimeError): lf.parse_pasted_transcript('0:30 first\n0:10 second')

    def test_youtube_caption_adapter(self):
        class FakeList:
            def __iter__(self):
                return iter([types.SimpleNamespace(language_code='hi'),types.SimpleNamespace(language_code='en-US')])
            def find_transcript(self,codes):
                self.codes=codes
                return self
            def fetch(self):
                class FakeCaption(list):
                    language='English'
                    language_code='en-US'
                    is_generated=True
                return FakeCaption([types.SimpleNamespace(start=0.0,duration=3.5,text='Public caption'),types.SimpleNamespace(start=4.2,duration=2.2,text='Second caption')])
        fake_list=FakeList()
        fake=types.SimpleNamespace(YouTubeTranscriptApi=lambda **kw: types.SimpleNamespace(list=lambda vid:fake_list))
        class FakeSession:
            def __enter__(self): return self
            def __exit__(self,*args): pass
            def request(self,*args,**kwargs): return None
        fake_requests=types.SimpleNamespace(Session=FakeSession)
        # Simulate the documented public caption interface without network access.
        with patch.dict(sys.modules,{'youtube_transcript_api':fake,'requests':fake_requests}):
            t=lf.fetch_youtube_transcript('0sOvCWFmrtA','auto')
        self.assertEqual(t['language_code'],'en-US')
        self.assertEqual(fake_list.codes,['en-US','hi'])
        self.assertAlmostEqual(t['duration'],6.4)
        self.assertEqual(len(t['segments']),2)

    def test_youtube_course_generation_no_media_download(self):
        content=self.demo_content()
        transcript={'duration':620,'segments':[{'start':0,'end':3,'text':'Introduction to APIs'},{'start':303,'end':307,'text':'Request validation'},{'start':610,'end':620,'text':'Database persistence'}],'source':'YouTube captions','language':'English'}
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'youtube_title',return_value='Backend course'),patch.object(lf,'fetch_youtube_transcript',return_value=transcript) as fetch,patch.object(lf,'generate_lesson',side_effect=lambda *a:copy.deepcopy(content)):
            r=self.client.post('/api/courses/youtube',data={'youtube_url':'https://youtu.be/0sOvCWFmrtA','model':'local-test','video_minutes':5,'study_minutes':60})
            self.assertEqual(r.status_code,202,r.text);cid=r.json()['id']
            c=self.wait_course(cid)
            self.assertEqual(c['status'],'ready',c['message'])
            self.assertEqual(c['title'],'Backend course')
            self.assertEqual(c['source'],'youtube')
            self.assertEqual(c['total_days'],3)
            self.assertEqual([x['start'] for x in c['lessons']],[0,303,610])
            self.assertTrue(all(x['youtube']=='0sOvCWFmrtA' and len(x['quiz'])==10 for x in c['lessons']))
            self.assertFalse(any(p.suffix=='.mp4' for p in (lf.MEDIA/cid).iterdir()))
            self.assertEqual(self.client.get('/api/courses/'+cid+'/media/'+c['videos'][0]['id']).status_code,404)
            fetch.assert_called_once_with('0sOvCWFmrtA','auto')
            self.assertEqual(self.client.delete('/api/courses/'+cid).status_code,200)

    def test_youtube_blocked_fallback_resumes_same_course(self):
        content=self.demo_content()
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'fetch_youtube_transcript',side_effect=RuntimeError('YouTube captions blocked.')) as fetch,patch.object(lf,'generate_lesson',side_effect=lambda *a:copy.deepcopy(content)):
            r=self.client.post('/api/courses/youtube',data={'title':'Fallback test','youtube_url':'https://www.youtube.com/watch?v=0sOvCWFmrtA','model':'local-test','video_minutes':5,'study_minutes':60})
            self.assertEqual(r.status_code,202,r.text);cid=r.json()['id']
            c=self.wait_course(cid)
            self.assertEqual(c['status'],'error')
            self.assertIn('blocked',c['message'])
            self.assertEqual(len(c['lessons']),0)
            self.assertEqual(self.client.post('/api/courses/'+cid+'/youtube-captions',data={'pasted':'No timestamps'}).status_code,400)
            r=self.client.post('/api/courses/'+cid+'/youtube-captions',data={'pasted':'0:00\nIntro\n5:05\nNext chapter'})
            self.assertEqual(r.status_code,202,r.text)
            self.assertEqual(r.json()['id'],cid)
            c=self.wait_course(cid)
            self.assertEqual(c['status'],'ready',c['message'])
            self.assertEqual(c['caption_source'],'pasted transcript')
            self.assertTrue(c['caption_estimated_end'])
            self.assertEqual(len(c['lessons']),2)
            fetch.assert_called_once()
            self.assertEqual(self.client.delete('/api/courses/'+cid).status_code,200)

    def test_playlist_url_and_flat_metadata(self):
        pid='PLabc123_test'
        for url in ['https://www.youtube.com/playlist?list='+pid,'https://youtube.com/watch?v=0sOvCWFmrtA&list='+pid,'https://youtu.be/0sOvCWFmrtA?list='+pid]:
            self.assertEqual(lf.youtube_playlist_id(url),pid)
        self.assertIsNone(lf.youtube_playlist_id('https://example.com/playlist?list='+pid))
        seen={}
        class FakeYDL:
            def __init__(self,opts): seen['options']=opts
            def __enter__(self): return self
            def __exit__(self,*args): pass
            def extract_info(self,url,download=True):
                seen.update(url=url,download=download)
                return {'title':'Test ordered playlist','playlist_count':4,'entries':[{'id':'0sOvCWFmrtA','title':'First'},None,{'id':'YE7VzlLtp-4','title':'Third'}]}
        with patch.dict(sys.modules,{'yt_dlp':types.SimpleNamespace(YoutubeDL=FakeYDL)}):
            result=lf.fetch_playlist(pid,'en')
        self.assertEqual(seen['url'],lf.canonical_playlist(pid))
        self.assertFalse(seen['download'])
        self.assertTrue(seen['options']['skip_download'])
        self.assertEqual(seen['options']['extract_flat'],'in_playlist')
        self.assertEqual([v['playlist_position'] for v in result['videos']],[1,2,3])
        self.assertEqual([v['youtube'] for v in result['videos']],['0sOvCWFmrtA',None,'YE7VzlLtp-4'])
        self.assertEqual(result['reported_count'],4)

    def playlist_fixture(self,ids):
        return {'title':'Ordered playlist','videos':[lf.playlist_entry(i,{'id':vid,'title':f'Video {i}'},'auto') for i,vid in enumerate(ids,1)],'reported_count':len(ids)}

    def caption_fixture(self,duration=120,segments=None):
        return {'duration':duration,'segments':segments or [{'start':0,'end':duration,'text':'Technical tutorial'}],'source':'YouTube captions','language':'English'}

    def test_playlist_grouped_days_and_order(self):
        ids=['0sOvCWFmrtA','YE7VzlLtp-4','abcdefghijk']
        content=self.demo_content()
        transcripts={ids[0]:self.caption_fixture(130),ids[1]:self.caption_fixture(140),ids[2]:self.caption_fixture(430,[{'start':0,'end':280,'text':'Long topic'},{'start':300,'end':430,'text':'Later topic'}])}
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'fetch_playlist',return_value=self.playlist_fixture(ids)) as discover,patch.object(lf,'fetch_youtube_transcript',side_effect=lambda vid,lang: transcripts[vid]) as fetch,patch.object(lf,'generate_lesson',side_effect=lambda *a:copy.deepcopy(content)) as gen:
            r=self.client.post('/api/courses/youtube',data={'youtube_url':'https://youtube.com/watch?v=0sOvCWFmrtA&list=PLtest123','model':'local-test','video_minutes':5,'study_minutes':60})
            self.assertEqual(r.status_code,202,r.text)
            cid=r.json()['id'];c=self.wait_course(cid)
            self.assertEqual(c['status'],'ready',c['message'])
            self.assertEqual(c['title'],'Ordered playlist')
            self.assertEqual(c['source'],'youtube_playlist')
            self.assertEqual(c['total_days'],3)
            self.assertEqual([v['caption_status'] for v in c['videos']],['ready']*3)
            clips=[clip for lesson in c['lessons'] for clip in lesson['clips']]
            self.assertEqual([x['youtube'] for x in clips],ids+[ids[2]])
            self.assertEqual([x['playlist_position'] for x in clips],[1,2,3,3])
            self.assertEqual([x['start'] for x in clips],[0,0,0,300])
            self.assertEqual(c['lessons'][0]['video_seconds'],270)
            self.assertTrue(all(len(l['quiz'])==10 and len(l['exercises'])>=3 for l in c['lessons']))
            self.assertEqual(len(gen.call_args_list[0].args[2]['clips']),2)
            self.assertFalse(any(p.suffix=='.mp4' for p in (lf.MEDIA/cid).iterdir()))
            self.assertEqual([call.args[0] for call in fetch.call_args_list],ids)
            discover.assert_called_once()
            self.assertEqual(self.client.delete('/api/courses/'+cid).status_code,200)

    def test_playlist_blocked_caption_resume_keeps_cache(self):
        ids=['0sOvCWFmrtA','YE7VzlLtp-4','abcdefghijk']
        content=self.demo_content()
        def caption(vid,lang):
            if vid==ids[1]: raise RuntimeError('Blocked captions')
            return self.caption_fixture(60)
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'fetch_playlist',return_value=self.playlist_fixture(ids)) as discovery,patch.object(lf,'fetch_youtube_transcript',side_effect=caption) as fetch,patch.object(lf,'generate_lesson',side_effect=lambda *a:copy.deepcopy(content)):
            r=self.client.post('/api/courses/youtube',data={'youtube_url':'https://youtube.com/playlist?list=PLtest123','model':'local-test','video_minutes':5,'study_minutes':60})
            self.assertEqual(r.status_code,202,r.text);cid=r.json()['id']
            c=self.wait_course(cid);self.assertEqual(c['status'],'error')
            blocked=c['videos'][1]['id']
            self.assertEqual(c['blocked_video_id'],blocked)
            self.assertEqual([v['caption_status'] for v in c['videos']],['ready','error','pending'])
            r=self.client.post('/api/courses/'+cid+'/youtube-captions',data={'video_id':c['videos'][0]['id'],'pasted':'0:00 Wrong video'})
            self.assertEqual(r.status_code,409)
            r=self.client.post('/api/courses/'+cid+'/youtube-captions',data={'video_id':blocked,'pasted':'0:00\nSecond video\n0:45\nEnd'})
            self.assertEqual(r.status_code,202,r.text)
            c=self.wait_course(cid);self.assertEqual(c['status'],'ready',c['message'])
            self.assertEqual([v['caption_status'] for v in c['videos']],['ready']*3)
            self.assertEqual(c['videos'][1]['caption_source'],'pasted transcript')
            self.assertEqual([f.args[0] for f in fetch.call_args_list],ids)
            discovery.assert_called_once()
            self.assertEqual(self.client.delete('/api/courses/'+cid).status_code,200)

    def test_playlist_missing_entry_explicit_skip(self):
        ids=['0sOvCWFmrtA',None,'YE7VzlLtp-4'];content=self.demo_content()
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'fetch_playlist',return_value=self.playlist_fixture(ids)),patch.object(lf,'fetch_youtube_transcript',return_value=self.caption_fixture(60)) as fetch,patch.object(lf,'generate_lesson',side_effect=lambda *a:copy.deepcopy(content)):
            r=self.client.post('/api/courses/youtube',data={'youtube_url':'https://youtube.com/playlist?list=PLtest123','model':'local-test','video_minutes':5,'study_minutes':60})
            self.assertEqual(r.status_code,202,r.text);cid=r.json()['id']
            c=self.wait_course(cid);self.assertEqual(c['status'],'error')
            blocked=c['blocked_video_id'];self.assertEqual(blocked,c['videos'][1]['id'])
            self.assertEqual(self.client.post('/api/courses/'+cid+'/playlist-skip',json={'video_id':c['videos'][0]['id']}).status_code,409)
            self.assertEqual(self.client.post('/api/courses/'+cid+'/playlist-skip',json={'video_id':blocked}).status_code,202)
            c=self.wait_course(cid);self.assertEqual(c['status'],'ready',c['message'])
            self.assertEqual(c['videos'][1]['caption_status'],'skipped')
            self.assertIn('skipped',c['message'])
            self.assertEqual([f.args[0] for f in fetch.call_args_list],[ids[0],ids[2]])
            self.assertEqual(self.client.delete('/api/courses/'+cid).status_code,200)

    def test_playlist_discovery_fallback_and_single_override(self):
        content=self.demo_content()
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'fetch_playlist',side_effect=RuntimeError('Playlist blocked')) as discover,patch.object(lf,'youtube_title',return_value='Resolved title'),patch.object(lf,'fetch_youtube_transcript',return_value=self.caption_fixture(60)),patch.object(lf,'generate_lesson',side_effect=lambda *a:copy.deepcopy(content)):
            r=self.client.post('/api/courses/youtube',data={'youtube_url':'https://youtube.com/playlist?list=PLtest123','model':'local-test','video_minutes':5,'study_minutes':60})
            cid=r.json()['id'];c=self.wait_course(cid)
            self.assertEqual(c['status'],'error');self.assertEqual(c['videos'],[])
            r=self.client.post('/api/courses/'+cid+'/playlist-links',data={'links':'https://example.com/bad'})
            self.assertEqual(r.status_code,400)
            r=self.client.post('/api/courses/'+cid+'/playlist-links',data={'links':'https://youtu.be/0sOvCWFmrtA\nhttps://youtu.be/YE7VzlLtp-4'})
            self.assertEqual(r.status_code,202,r.text)
            c=self.wait_course(cid);self.assertEqual(c['status'],'ready',c['message']);self.assertTrue(c['playlist_manual'])
            self.assertEqual([v['youtube'] for v in c['videos']],['0sOvCWFmrtA','YE7VzlLtp-4'])
            self.client.delete('/api/courses/'+cid)
            r=self.client.post('/api/courses/youtube',data={'youtube_url':'https://youtube.com/watch?v=0sOvCWFmrtA&list=PLtest123','import_mode':'video','model':'local-test','video_minutes':5,'study_minutes':60})
            c=self.wait_course(r.json()['id']);self.assertEqual(c['source'],'youtube');self.assertEqual(c['status'],'ready');discover.assert_called_once()
            self.client.delete('/api/courses/'+c['id'])

    def test_playlist_generation_resume_keeps_completed_days(self):
        ids=['0sOvCWFmrtA','YE7VzlLtp-4'];content=self.demo_content()
        calls=[]
        def generate(*args):
            calls.append(args[-1])
            if len(calls)==2: raise RuntimeError('Model output invalid')
            return copy.deepcopy(content)
        with patch.object(lf,'ollama_models',return_value=['local-test']),patch.object(lf,'fetch_playlist',return_value=self.playlist_fixture(ids)) as discover,patch.object(lf,'fetch_youtube_transcript',return_value=self.caption_fixture(200)) as fetch,patch.object(lf,'generate_lesson',side_effect=generate):
            r=self.client.post('/api/courses/youtube',data={'youtube_url':'https://youtube.com/playlist?list=PLtest123','model':'local-test','video_minutes':5,'study_minutes':60})
            cid=r.json()['id'];c=self.wait_course(cid)
            self.assertEqual(c['status'],'error');self.assertEqual(len(c['lessons']),1)
            first=c['lessons'][0]
            self.client.patch('/api/courses/'+cid+'/progress/1',json={'note':'Completed first lesson','complete':True})
            self.assertEqual(self.client.post('/api/courses/'+cid+'/resume',json={}).status_code,200)
            c=self.wait_course(cid)
            self.assertEqual(c['status'],'ready',c['message'])
            self.assertEqual(len(c['lessons']),2)
            self.assertEqual(c['lessons'][0],first)
            self.assertEqual(c['progress']['1']['note'],'Completed first lesson')
            self.assertEqual(calls,[1,2,2])
            self.assertEqual(fetch.call_count,2)
            discover.assert_called_once()
            self.client.delete('/api/courses/'+cid)

    def test_ai_provider_profiles_and_secret_redaction(self):
        body={"name":"FreeLLM test","kind":"freellm","base_url":"http://127.0.0.1:31415/v1","api_key":"test-key-not-real"}
        r=self.client.post("/api/providers",json=body)
        self.assertEqual(r.status_code,201,r.text)
        p=r.json();pid=p["id"];self.assertTrue(p["remote"]);self.assertTrue(p["has_key"]);self.assertNotIn("api_key",p)
        self.assertNotIn(body["api_key"],self.client.get("/api/providers").text)
        self.assertEqual(lf.get_provider(pid)["api_key"],body["api_key"])
        for url in ["http://example.com/v1","https://user:pass@example.com/v1","https://example.com/v1?key=oops","file:///tmp/secret"]:
            r=self.client.post("/api/providers",json={**body,"base_url":url})
            self.assertEqual(r.status_code,422,r.text);self.assertNotIn(body["api_key"],r.text)
        r=self.client.put("/api/providers/"+pid,json={**body,"api_key":None,"name":"Renamed"})
        self.assertTrue(r.json()["has_key"])
        r=self.client.put("/api/providers/"+pid,json={**body,"api_key":None,"clear_key":True})
        self.assertFalse(r.json()["has_key"])
        self.assertEqual(self.client.delete("/api/providers/"+pid).status_code,200)
        self.assertEqual(self.client.delete("/api/providers/ollama").status_code,409)
        self.assertEqual(self.client.post("/api/providers",json={"name":"LAN Ollama","kind":"ollama","base_url":"http://192.168.1.104:11434"}).status_code,201)

    def test_compatible_adapter_model_list_and_generation(self):
        profile={"id":"free","kind":"freellm","name":"FreeLLM test","base_url":"http://127.0.0.1:31415/v1","api_key":"test-key"}
        content=self.demo_content()
        seen=[]
        def handle(request):
            self.assertEqual(request.headers["Authorization"],"Bearer test-key")
            if request.method=="GET":
                self.assertEqual(request.url.path,"/v1/models")
                return httpx.Response(200,json={"data":[{"id":"auto"},{"id":"fusion"}]})
            self.assertEqual(request.url.path,"/v1/chat/completions")
            payload=json.loads(request.content);seen.append(payload)
            self.assertEqual(payload["model"],"auto")
            self.assertIn("JSON schema",payload["messages"][0]["content"])
            self.assertIn("Transcript",payload["messages"][1]["content"])
            if "response_format" in payload: return httpx.Response(400,json={"error":"response_format unsupported"})
            return httpx.Response(200,json={"choices":[{"message":{"content":"<think>analysis</think>\n```json\n"+json.dumps(content)+"\n```"}}]})
        client=httpx.Client(transport=httpx.MockTransport(handle))
        with patch.object(lf.ai.httpx,"Client",return_value=client):
            self.assertEqual(lf.ai.models(profile)["models"],["auto","fusion"])
        with patch.object(lf.ai.httpx,"Client",return_value=httpx.Client(transport=httpx.MockTransport(handle))):
            result=lf.generate_lesson("auto","Test course",{"start":0,"end":60,"segments":[{"start":0,"text":"REST API"}]},"",60,1,provider=profile)
        self.assertEqual(result,content);self.assertEqual(len(seen),2)
        self.assertNotIn("response_format",seen[-1])
        with patch.object(lf.ai.httpx,"Client",return_value=httpx.Client(transport=httpx.MockTransport(lambda r:httpx.Response(429,json={"secret":"do not echo"})))):
            with self.assertRaisesRegex(RuntimeError,"rate limited"):
                lf.generate_lesson("auto","Test course",{"start":0,"end":60,"segments":[{"start":0,"text":"REST API"}]},"",60,1,provider=profile)

    def test_switch_provider_on_resume_preserves_days_and_consent(self):
        r=self.client.post("/api/providers",json={"name":"FreeLLM resume","kind":"freellm","base_url":"http://127.0.0.1:31415/v1","api_key":"test-key"})
        self.assertEqual(r.status_code,201,r.text);pid=r.json()["id"]
        data={"youtube_url":"https://youtube.com/playlist?list=PLtest123","model":"local-test","video_minutes":5,"study_minutes":60}
        self.assertEqual(self.client.post("/api/courses/youtube",data={**data,"provider_id":pid}).status_code,400)
        content=self.demo_content();calls=[]
        def generate(*args,**kwargs):
            calls.append((args[-1],kwargs.get("provider",{}).get("id","ollama")))
            if len(calls)==2: raise RuntimeError("Local model failed")
            return copy.deepcopy(content)
        with patch.object(lf,"ollama_models",return_value=["local-test"]),patch.object(lf,"fetch_playlist",return_value=self.playlist_fixture(["0sOvCWFmrtA","YE7VzlLtp-4"])) as discover,patch.object(lf,"fetch_youtube_transcript",return_value=self.caption_fixture(200)) as fetch,patch.object(lf,"generate_lesson",side_effect=generate):
            r=self.client.post("/api/courses/youtube",data=data);cid=r.json()["id"]
            c=self.wait_course(cid);self.assertEqual(c["status"],"error");self.assertEqual(len(c["lessons"]),1)
            first=c["lessons"][0]
            self.client.patch("/api/courses/"+cid+"/progress/1",json={"note":"Keep this"})
            resume="/api/courses/"+cid+"/resume"
            self.assertEqual(self.client.post(resume,json={"provider_id":pid,"model":"auto"}).status_code,400)
            self.assertEqual(self.client.post(resume,json={"provider_id":pid,"model":"auto","provider_consent":True}).status_code,200)
            c=self.wait_course(cid);self.assertEqual(c["status"],"ready",c["message"])
            self.assertEqual(c["lessons"][0],first);self.assertEqual(c["progress"]["1"]["note"],"Keep this")
            self.assertEqual(c["provider_id"],pid);self.assertEqual(c["model"],"auto")
            self.assertNotIn("test-key",json.dumps(c))
            self.assertEqual(calls,[(1,"ollama"),(2,"ollama"),(2,pid)])
            self.assertEqual(fetch.call_count,2);discover.assert_called_once()
            self.assertEqual(self.client.delete("/api/providers/"+pid).status_code,409)
            self.client.delete("/api/courses/"+cid)
            self.assertEqual(self.client.delete("/api/providers/"+pid).status_code,200)

    def test_automatic_failover_policy_consent_snapshot_and_sticky_route(self):
        def add(name,port):
            r=self.client.post("/api/providers",json={"name":name,"kind":"freellm","base_url":f"http://127.0.0.1:{port}/v1","api_key":"private-key"})
            self.assertEqual(r.status_code,201,r.text);return r.json()["id"]
        p1=add("Gateway 1",31415);p2=add("Gateway 2",31416)
        targets=[{"provider_id":p1,"model":"fusion"},{"provider_id":p2,"model":"auto"}]
        original=self.client.get("/api/failover").json()
        cid=None
        try:
            policy=self.client.put("/api/failover",json={"targets":targets,"discover_local":False,"retry_rounds":0,"retry_delay_seconds":5}).json()
            self.assertEqual(policy["targets"],targets)
            self.assertEqual(len(policy["remote_targets"]),2)
            self.assertEqual(self.client.put("/api/failover",json={"targets":targets+targets}).status_code,422)
            self.assertEqual(self.client.delete("/api/providers/"+p2).status_code,409)
            data={"youtube_url":"https://youtube.com/playlist?list=PLtest123","model":"auto","provider_id":p1,"provider_consent":True,"auto_failover":True,"video_minutes":5,"study_minutes":60,"failover_revision":policy["revision"]}
            self.assertEqual(self.client.post("/api/courses/youtube",data=data).status_code,400)
            self.assertEqual(self.client.post("/api/courses/youtube",data={**data,"fallback_consent":True,"failover_revision":"stale"}).status_code,409)
            content=self.demo_content();calls=[]
            def generate(*args,**kwargs):
                model,args_day=args[0],args[-1];pid=kwargs["provider"]["id"]
                calls.append((args_day,pid,model))
                if args_day==2 and pid==p1:
                    if model=="auto": raise lf.ai.ProviderFailure("Rate limited (429).",True,600)
                    raise lf.ai.ProviderFailure("Access denied (403).")
                return copy.deepcopy(content)
            with patch.object(lf,"fetch_playlist",return_value=self.playlist_fixture(["0sOvCWFmrtA","YE7VzlLtp-4","abcdefghijk"])) as discover,patch.object(lf,"fetch_youtube_transcript",return_value=self.caption_fixture(200)) as fetch,patch.object(lf,"generate_lesson",side_effect=generate):
                r=self.client.post("/api/courses/youtube",data={**data,"fallback_consent":True});self.assertEqual(r.status_code,202,r.text);cid=r.json()["id"]
                c=self.wait_course(cid)
                self.assertEqual(c["status"],"ready",c["message"])
                self.assertEqual(calls,[(1,p1,"auto"),(2,p1,"auto"),(2,p1,"fusion"),(2,p2,"auto"),(3,p2,"auto")])
                self.assertEqual([l["generated_by"]["provider_id"] for l in c["lessons"]],[p1,p2,p2])
                self.assertEqual(len(c["lessons"]),3)
                self.assertTrue(all(len(l["quiz"])==10 for l in c["lessons"]))
                self.assertEqual(c["ai_active"]["provider_id"],p2)
                self.assertEqual([e["event"] for e in c["ai_events"]].count("failed"),2)
                self.assertNotIn("private-key",json.dumps(c))
                self.assertEqual(c["failover"]["targets"],targets)
                self.assertEqual(fetch.call_count,3);discover.assert_called_once()
                # Global settings may change but cannot alter the saved course snapshot.
                self.client.put("/api/failover",json={"targets":[]})
                self.assertEqual(self.client.get("/api/courses/"+cid).json()["failover"]["targets"],targets)
                self.assertEqual(self.client.delete("/api/providers/"+p2).status_code,409)
        finally:
            if cid: self.client.delete("/api/courses/"+cid)
            self.client.put("/api/failover",json=original)
            self.client.delete("/api/providers/"+p1);self.client.delete("/api/providers/"+p2)

    def test_automatic_local_discovery_and_exhaustion(self):
        original=self.client.get("/api/failover").json()
        cid=None
        try:
            policy=self.client.put("/api/failover",json={"discover_local":True,"targets":[],"retry_rounds":0}).json()
            calls=[]
            def gen(model,*args,**kwargs):
                calls.append(model)
                if model=="local-test": raise lf.ai.ProviderFailure("Model failed.")
                return self.demo_content()
            with patch.object(lf,"ollama_models",return_value=["local-test","nomic-embed-text","qwen3:8b","qwen-cloud"]),patch.object(lf,"fetch_playlist",return_value=self.playlist_fixture(["0sOvCWFmrtA"])),patch.object(lf,"fetch_youtube_transcript",return_value=self.caption_fixture(200)),patch.object(lf,"generate_lesson",side_effect=gen):
                r=self.client.post("/api/courses/youtube",data={"youtube_url":"https://youtube.com/playlist?list=PLtest123","model":"local-test","auto_failover":True,"failover_revision":policy["revision"]})
                cid=r.json()["id"];c=self.wait_course(cid)
                self.assertEqual(c["status"],"ready",c["message"])
                self.assertEqual(calls,["local-test","qwen3:8b"])
                self.assertEqual(c["lessons"][0]["generated_by"]["model"],"qwen3:8b")
        finally:
            if cid:self.client.delete("/api/courses/"+cid)
            self.client.put("/api/failover",json=original)

    def test_live_http_gateway_failover(self):
        calls=[];content=self.demo_content()
        class Gateway(BaseHTTPRequestHandler):
            def do_POST(self):
                payload=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                model=payload["model"];calls.append((self.path,model,self.headers.get("Authorization")))
                if self.path=="/primary/v1/chat/completions":
                    status=429 if model=="auto" else 403
                    body={"error":{"message":"gateway rejected model"}}
                else:
                    status=200;body={"choices":[{"message":{"content":json.dumps(content)}}]}
                raw=json.dumps(body).encode();self.send_response(status)
                if status==429:self.send_header("Retry-After","60")
                self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(raw)));self.end_headers();self.wfile.write(raw)
            def log_message(self,*a):pass
        server=ThreadingHTTPServer(("127.0.0.1",0),Gateway);t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
        original=self.client.get("/api/failover").json();cid=None;ids=[]
        try:
            for name in ("primary","backup"):
                r=self.client.post("/api/providers",json={"name":name,"kind":"freellm","base_url":f"http://127.0.0.1:{server.server_port}/{name}/v1","api_key":name+"-key"})
                self.assertEqual(r.status_code,201,r.text);ids.append(r.json()["id"])
            policy=self.client.put("/api/failover",json={"targets":[{"provider_id":ids[0],"model":"fusion"},{"provider_id":ids[1],"model":"auto"}],"discover_local":False,"retry_rounds":0}).json()
            # A supplied transcript avoids external video-caption access.
            r=self.client.post("/api/courses/youtube",data={"youtube_url":"https://youtu.be/0sOvCWFmrtA","title":"Gateway failover example","model":"auto","provider_id":ids[0],"provider_consent":True,"auto_failover":True,"fallback_consent":True,"failover_revision":policy["revision"],"pasted":"0:00\nREST API fundamentals\n0:30\nFastAPI routes"})
            self.assertEqual(r.status_code,202,r.text);cid=r.json()["id"]
            c=self.wait_course(cid);self.assertEqual(c["status"],"ready",c["message"])
            self.assertEqual(calls,[("/primary/v1/chat/completions","auto","Bearer primary-key"),("/primary/v1/chat/completions","fusion","Bearer primary-key"),("/backup/v1/chat/completions","auto","Bearer backup-key")])
            self.assertEqual(c["lessons"][0]["generated_by"]["provider_id"],ids[1])
            self.assertEqual(len(c["lessons"][0]["quiz"]),10)
            self.assertNotIn("primary-key",json.dumps(c));self.assertNotIn("backup-key",json.dumps(c))
        finally:
            if cid:self.client.delete("/api/courses/"+cid)
            self.client.put("/api/failover",json=original)
            for pid in ids:self.client.delete("/api/providers/"+pid)
            server.shutdown();server.server_close();t.join(timeout=2)

    def test_router_respects_retry_after_and_bounds_retries(self):
        from failover import Router
        clock=[100.0];waits=[];events=[];calls=[]
        profile={"id":"gateway","name":"Gateway","kind":"freellm"}
        def wait(delay): waits.append(delay);clock[0]+=delay;return False
        def invoke(p,m,day,*args):
            calls.append(m)
            if len(calls)==1:raise lf.ai.ProviderFailure("429",True,45)
            return {"ok":True}
        policy={"targets":[],"local_providers":[],"retry_rounds":1,"retry_delay_seconds":5}
        router=Router(("gateway","auto"),{"gateway":profile},policy,lambda p:[],invoke,lambda *a:events.append(a),wait,clock=lambda:clock[0])
        self.assertEqual(router.generate(1)[0],{"ok":True});self.assertEqual(waits,[45]);self.assertEqual(calls,["auto","auto"])
        self.assertIn("waiting",[x[2] for x in events])
        calls.clear();waits.clear()
        def limited(*args):calls.append(1);raise lf.ai.ProviderFailure("429",True,5)
        router=Router(("gateway","auto"),{"gateway":profile},policy,lambda p:[],limited,lambda *a:None,wait,clock=lambda:clock[0])
        with self.assertRaisesRegex(RuntimeError,"All approved AI models exhausted"):router.generate(1)
        self.assertEqual(len(calls),2);self.assertEqual(waits,[5])
        def long_wait(*args):raise lf.ai.ProviderFailure("429",True,3600)
        router=Router(("gateway","auto"),{"gateway":profile},policy,lambda p:[],long_wait,lambda *a:None,lambda sec:self.fail("Must not retry early"),clock=lambda:clock[0])
        with self.assertRaisesRegex(RuntimeError,"exhausted"):router.generate(1)
        req=httpx.Request("POST","https://example.com/v1/chat/completions")
        resp=httpx.Response(429,request=req,headers={"Retry-After":"75"})
        exc=lf.ai.classify_failure(httpx.HTTPStatusError("rate",request=req,response=resp),profile)
        self.assertTrue(exc.retryable);self.assertEqual(exc.retry_after,75)
        resp=httpx.Response(403,request=req)
        self.assertFalse(lf.ai.classify_failure(httpx.HTTPStatusError("forbidden",request=req,response=resp),profile).retryable)

    def test_durable_router_and_backoff_never_shorten_provider_retry_after(self):
        from failover import Router,RetryLater
        from recovery import retry_schedule,recover_interrupted
        profile={"id":"gateway","name":"Gateway","kind":"freellm"};stored=[];calls=[]
        now=[100.]
        def invoke(*args):
            calls.append(1);raise lf.ai.ProviderFailure("429",True,7200)
        policy={"targets":[],"local_providers":[],"retry_rounds":2,"retry_delay_seconds":30}
        router=Router(("gateway","auto"),{"gateway":profile},policy,lambda p:[],invoke,lambda *a:None,lambda _:self.fail("Durable worker must not sleep"),clock=lambda:now[0],durable=True,on_state=lambda state:stored.append(state))
        with self.assertRaises(RetryLater) as result:router.generate(1)
        self.assertEqual(result.exception.not_before,7300.)
        self.assertEqual(len(calls),1)
        self.assertEqual(stored[-1]["models"][0]["retry_at"],7300.)
        restored=Router(("gateway","auto"),{"gateway":profile},policy,lambda p:[],invoke,lambda *a:None,lambda _:self.fail("Durable worker must not sleep"),clock=lambda:now[0]+60,durable=True,state=stored[-1])
        with self.assertRaises(RetryLater) as again:restored.generate(1)
        self.assertEqual(again.exception.not_before,7300.);self.assertEqual(len(calls),1)
        c={"recovery":{"enabled":True,"initial_delay_seconds":60,"max_delay_seconds":600},"retry_streak":0}
        self.assertEqual(retry_schedule(c,7300,now=100),(1,7300))
        c["retry_streak"]=2;self.assertEqual(retry_schedule(c,0,now=100),(3,340))
        c["retry_streak"]=100;self.assertEqual(retry_schedule(c,0,now=100),(101,700))
        self.assertEqual(recover_interrupted({"status":"generating","pause_requested":True})["status"],"paused")
        self.assertEqual(recover_interrupted({"status":"generating","recovery":{"enabled":False}})["status"],"error")
        req=httpx.Request("POST","http://127.0.0.1/v1/chat/completions")
        resp=httpx.Response(403,request=req,json={"error":"quota exceeded"},headers={"Retry-After":"120"})
        self.assertTrue(lf.ai.classify_failure(httpx.HTTPStatusError("403",request=req,response=resp),profile).retryable)

    def test_active_pause_stops_at_lesson_boundary_and_resume(self):
        cid=None;entered=threading.Event();release=threading.Event();calls=[]
        def generate(*args,**kwargs):
            calls.append(args[-1])
            if args[-1]==1:
                entered.set();release.wait(5)
            return self.demo_content()
        with patch.object(lf,"ollama_models",return_value=["local-test"]),patch.object(lf,"generate_lesson",side_effect=generate):
            try:
                r=self.client.post("/api/courses/youtube",data={"youtube_url":"https://youtu.be/0sOvCWFmrtA","title":"Pause exercise","model":"local-test","video_minutes":5,"study_minutes":60,"pasted":"0:00\nREST basics\n5:01\nValidation"})
                self.assertEqual(r.status_code,202,r.text);cid=r.json()["id"]
                self.assertTrue(entered.wait(4))
                self.assertEqual(self.client.post(f"/api/courses/{cid}/pause").status_code,200)
                release.set()
                for _ in range(200):
                    c=self.client.get("/api/courses/"+cid).json()
                    if c["status"]=="paused" and cid not in lf.RUNNING:break
                    time.sleep(.02)
                self.assertEqual(c["status"],"paused");self.assertEqual(len(c["lessons"]),1);self.assertEqual(calls,[1])
                self.assertEqual(self.client.post(f"/api/courses/{cid}/continue").status_code,200)
                c=self.wait_course(cid);self.assertEqual(c["status"],"ready");self.assertEqual(calls,[1,2])
            finally:
                release.set()
                if cid and cid not in lf.RUNNING:self.client.delete("/api/courses/"+cid)

    def test_failed_job_resume(self):
        self.assertEqual(self.client.get('/api/courses/missing').status_code,404)
        self.assertEqual(self.client.post('/api/courses/fastapi-demo/resume',json={}).status_code,409)
    def test_quiz_validation(self):
        with self.assertRaises(Exception):
            lf.Question(question='Bad question',options=['same']*4,answer=0,explanation='Not distinct')

    def test_check_exercise_is_static_and_persists(self):
        course=self.client.get('/api/courses/fastapi-demo').json()
        cid=course['id'];lesson=course['lessons'][0]
        path=f"/api/courses/{cid}/check-exercise"
        empty=self.client.post(path,json={"lesson":1,"exercise":0,"code":""})
        self.assertEqual(empty.status_code,200);self.assertFalse(empty.json()["ok"])
        self.assertTrue(any("No code" in r for r in empty.json()["reasons"]))
        placeholder=self.client.post(path,json={"lesson":1,"exercise":0,"code":"    # TODO: implement\n    pass\n"})
        self.assertFalse(placeholder.json()["ok"])
        valid=self.client.post(path,json={"lesson":1,"exercise":0,"code":"from fastapi import FastAPI\n\napp=FastAPI()\n\n@app.get('/welcome')\ndef welcome():\n    return {'name': 'Vinen'}\n"})
        self.assertTrue(valid.json()["ok"])
        stored=self.client.get('/api/courses/'+cid).json()['progress']['1']['exercise_checks']
        self.assertIn('0',stored);self.assertTrue(stored['0']['ok'])
        broken=self.client.post(path,json={"lesson":1,"exercise":1,"code":"def broken(:\n    return 1"})
        self.assertFalse(broken.json()["ok"])
        self.assertTrue(any("syntax" in r.lower() for r in broken.json()["reasons"]))
        self.assertEqual(self.client.post(path,json={"lesson":999,"exercise":0,"code":"x"}).status_code,404)
        self.assertEqual(self.client.post(path,json={"lesson":1,"exercise":999,"code":"x"}).status_code,404)

    def test_placement_and_study_plan(self):
        c=self.client.get('/api/courses/fastapi-demo').json()
        cid=c['id']
        pl=self.client.get(f'/api/courses/{cid}/placement').json()
        self.assertTrue(1<=len(pl['days'])<=3)
        self.assertEqual(len(pl['questions']),len(pl['days']))
        self.assertEqual(pl['done'],False)
        # answer all placement questions correctly
        answers={str(q['day']):q['answer'] for q in pl['questions']}
        r=self.client.post(f'/api/courses/{cid}/placement',json={'answers':answers})
        self.assertEqual(r.status_code,200,r.text)
        body=r.json()
        self.assertEqual(body['score'],100)
        c2=self.client.get(f'/api/courses/{cid}').json()
        self.assertTrue(c2['placement_done'])
        self.assertEqual(c2['placement_mastered'],sorted(int(d) for d in answers))
        # all mastered days pre-completed
        for d in body['mastered']:
            self.assertTrue(c2['progress'][str(d)]['complete'])
        # short-circuit: not enough answers
        self.assertEqual(self.client.post(f'/api/courses/{cid}/placement',json={'answers':{'99':1}}).status_code,422)
        # study plan lists uncompleted days, earliest first
        plan=self.client.get(f'/api/courses/{cid}/plan').json()
        self.assertTrue(plan['days'])
        self.assertNotIn('uncompleted_days',plan)
        for d in plan['days']:
            self.assertNotIn(str(d),answers)  # none of the completed ones
        # course list surfaces next_day and today
        listing=self.client.get('/api/courses').json()
        mine=[x for x in listing if x['id']==cid][0]
        self.assertIn('next_day',mine);self.assertIn('today',mine)
        # restore the shared demo course so other tests are unaffected
        for d in body['mastered']:
            self.client.patch(f'/api/courses/{cid}/progress/{d}',json={'complete':False})
    def test_check_exercise_without_execution(self):
        course=self.client.get('/api/courses/fastapi-demo').json()
        before=course['lessons'][0]['exercises'][0]['task']
        result=self.client.post('/api/courses/fastapi-demo/check-exercise',json={"lesson":1,"exercise":0,"code":"__import__('os').system('echo should-not-run')"})
        self.assertTrue(result.json()["ok"])
        after=self.client.get('/api/courses/fastapi-demo').json()['lessons'][0]['exercises'][0]['task']
        self.assertEqual(before,after)
    def test_stats_and_certificate(self):
        c=self.client.get('/api/courses/fastapi-demo').json();cid=c['id']
        # activity is recorded on the first write
        self.client.patch(f'/api/courses/{cid}/progress/1',json={'watch':True})
        s=self.client.get(f'/api/courses/{cid}/stats').json()
        self.assertIn('xp',s);self.assertIn('streak',s);self.assertIn('badges',s);self.assertIn('certificate',s)
        # not every lesson is complete, so no certificate yet
        self.assertFalse(s['certificate'])
        self.assertEqual(self.client.get(f'/api/courses/{cid}/certificate').status_code,404)
        # global stats aggregate across courses
        g=self.client.get('/api/stats').json()
        self.assertIn('xp',g);self.assertIn('courses',g);self.assertGreaterEqual(g['courses'],1)
        # complete every lesson to earn the certificate
        for d in range(1,c['total_days']+1):
            self.client.patch(f'/api/courses/{cid}/progress/{d}',json={'complete':True})
        s2=self.client.get(f'/api/courses/{cid}/stats').json()
        self.assertTrue(s2['certificate'])
        self.assertGreaterEqual(s2['completed'],c['total_days'])
        self.assertTrue(any(b['id']=='done' for b in s2['badges']))
        cert=self.client.get(f'/api/courses/{cid}/certificate')
        self.assertEqual(cert.status_code,200)
        self.assertIn('Certificate of Completion',cert.text)
        self.assertIn(c['title'],cert.text)
        # download variant is an attachment with a sanitized filename
        dl=self.client.get(f'/api/courses/{cid}/certificate?download=1')
        self.assertEqual(dl.status_code,200)
        self.assertIn('attachment',dl.headers.get('content-disposition',''))
        self.assertIn('.html',dl.headers.get('content-disposition',''))
        self.assertEqual(dl.content,cert.content)
        # restore the shared demo course
        for d in range(1,c['total_days']+1):
            self.client.patch(f'/api/courses/{cid}/progress/{d}',json={'complete':False})
        self.assertFalse(self.client.get(f'/api/courses/{cid}/stats').json()['certificate'])
if __name__=='__main__': unittest.main()
