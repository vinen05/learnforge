"""Bounded, sticky provider/model failover for a single generation job.

The caller supplies a frozen approved target list. No credentials, transcripts,
or provider response bodies are recorded in the event log.
"""
from __future__ import annotations
import math, re, time
from providers import ProviderFailure, classify_failure
import httpx

MAX_DISCOVERED_MODELS = 12
MAX_RETRY_WAIT = 900

def eligible_local_model(model):
    name=model.casefold()
    return bool(model.strip()) and len(model)<=120 and not re.search(r"embed|rerank|whisper|(^|[-_/])tts([-_/:]|$)|cloud",name)

class RetryLater(RuntimeError):
    """No currently usable model; scheduler must persist and release the worker."""
    def __init__(self,message,not_before):
        super().__init__(message)
        self.not_before=not_before

class Router:
    def __init__(self,primary,profiles,policy,discover,invoke,event,wait,clock=time.monotonic,*,durable=False,state=None,on_state=None,checkpoint=None):
        self.primary=tuple(primary)
        self.active=self.primary
        self.profiles=profiles
        self.policy=policy
        self.discover=discover
        self.invoke=invoke
        self.event=event
        self.wait=wait
        self.clock=clock
        self.permanent=set()
        self.cooldown={}
        self.discovery_cache={}
        self.discovery_failures={}
        self.targets=[self.primary]
        for t in policy.get("targets",[]):
            target=(t["provider_id"],t["model"])
            if target not in self.targets: self.targets.append(target)
        self.local_providers=policy.get("local_providers",[])
        self.discovered=[]
        self._discovery_complete=False
        self.durable=durable
        self.on_state=on_state or (lambda _state:None)
        self.checkpoint=checkpoint or (lambda:None)
        if durable and state:
            # Only restore routes within the original approved plan (or approved
            # native discovery hosts); never widen a cloud consent snapshot.
            def allowed(t):
                return t in self.targets or (t[0] in self.local_providers and t[0] in profiles and profiles[t[0]]["kind"]=="ollama" and eligible_local_model(t[1]))
            for item in state.get("models",[]):
                target=(item.get("provider_id",""),item.get("model",""))
                if not allowed(target): continue
                when=item.get("retry_at",0)
                if isinstance(when,(int,float)) and math.isfinite(when) and when>0:self.cooldown[target]=when
                if item.get("permanent"):self.permanent.add(target)
                if target not in self.targets and target not in self.discovered and len(self.discovered)<MAX_DISCOVERED_MODELS:self.discovered.append(target)
            active=tuple(state.get("active",[]))
            if len(active)==2 and allowed(active): self.active=active
        # An earlier discovery pass may have found a new local route. It is
        # revalidated as installed before invocation after a restart.

    def snapshot(self):
        pairs=set(self.cooldown)|self.permanent
        return {"active":list(self.active),"models":[{"provider_id":pid,"model":model,"retry_at":self.cooldown.get((pid,model),0),"permanent":(pid,model) in self.permanent} for pid,model in sorted(pairs)]}

    def _persist(self):
        if self.durable:self.on_state(self.snapshot())

    def _models(self,pid):
        if pid not in self.discovery_cache:
            result=self.discover(self.profiles[pid])
            self.discovery_cache[pid]=result
        return self.discovery_cache[pid]

    def _expand_local(self):
        # Discover only explicitly snapshotted native Ollama hosts. Discovery errors
        # are not fatal; the other planned endpoints may still work.
        if self._discovery_complete: return
        self._discovery_complete=True
        for pid in self.local_providers:
            if pid not in self.profiles or self.profiles[pid]["kind"]!="ollama": continue
            try:
                names=self._models(pid)
                for name in sorted(set(names)):
                    target=(pid,name)
                    if len(self.discovered)>=MAX_DISCOVERED_MODELS: return
                    if eligible_local_model(name) and target not in self.targets and target not in self.discovered: self.discovered.append(target)
            except ProviderFailure as exc:
                self.discovery_failures[pid]=exc

    def _failure(self,target,exc):
        if exc.retryable:
            delay=max(self.policy["retry_delay_seconds"],exc.retry_after)
            if not math.isfinite(delay) or (not self.durable and delay>MAX_RETRY_WAIT):
                # Never retry before the provider's requested delay. Long quotas
                # are left for a later resumed job instead of sleeping for hours.
                self.permanent.add(target)
            else: self.cooldown[target]=self.clock()+delay
        else: self.permanent.add(target)
        self._persist()

    def generate(self,day,*args):
        attempts={}
        tried=set()
        failures=[]
        rounds=1 if self.durable else 1+self.policy["retry_rounds"]
        expanded=False
        while True:
            self.checkpoint()
            ordered=list(dict.fromkeys([self.active]+self.targets+self.discovered))
            viable=[t for t in ordered if t not in self.permanent and attempts.get(t,0)<rounds]
            ready=[t for t in viable if self.cooldown.get(t,0)<=self.clock()]
            # First make a full pass across all approved choices, before retrying.
            unused=[t for t in ready if t not in tried]
            if not unused and not expanded:
                self._expand_local()
                expanded=True
                continue
            chosen=(unused or ready or [None])[0]
            if chosen is None:
                if self.durable:
                    # A failed transient target stays in the durable state even
                    # after its single attempt for this sweep. Release the worker
                    # instead of blocking another queued course behind a sleep.
                    transient=[t for t in ordered if t not in self.permanent and t in self.cooldown]
                    times=[self.cooldown[t] for t in transient]
                    times.extend(self.clock()+max(self.policy["retry_delay_seconds"],e.retry_after) for e in self.discovery_failures.values() if e.retryable)
                    if times:
                        detail=failures[-1] if failures else "All available models are cooling down."
                        raise RetryLater("Waiting for an approved AI provider/model. "+detail,min(times))
                if not viable:
                    details=failures[-1] if failures else "No available model."
                    raise RuntimeError(f"All approved AI models exhausted. Completed lessons are saved. {details}")
                wait_for=max(0,min(self.cooldown.get(t,0) for t in viable)-self.clock())
                self.event(day,self.active,"waiting",f"All available models are cooling down. Retrying in {math.ceil(wait_for)}s.")
                if self.wait(wait_for): raise RuntimeError("Generation interrupted during AI cooldown. Resume to continue.")
                continue
            target=chosen
            pid,model=target
            profile=self.profiles[pid]
            attempts[target]=attempts.get(target,0)+1
            tried.add(target)
            kind="switch" if target!=self.active else ("retry" if attempts[target]>1 else "attempt")
            self.event(day,target,kind,"Trying next approved model." if kind=="switch" else "Generating lesson.")
            try:
                if profile["kind"]=="ollama":
                    # Recheck local availability when retrying after transient failures.
                    if attempts[target]>1: self.discovery_cache.pop(pid,None)
                    if model not in self._models(pid):
                        raise ProviderFailure("Ollama model is not installed locally.")
                content=self.invoke(profile,model,day,*args)
            except (ProviderFailure,httpx.HTTPError) as error:
                exc=error if isinstance(error,ProviderFailure) else classify_failure(error,profile)
                self._failure(target,exc)
                failures.append(str(exc))
                self.event(day,target,"failed",str(exc))
                continue
            except RuntimeError:
                # Adapter-level runtime failure (e.g. model output rejected).
                exc=ProviderFailure("Model generation failed. Check the selected model and endpoint.")
                self._failure(target,exc);failures.append(str(exc))
                self.event(day,target,"failed",str(exc))
                continue
            self.active=target
            self.cooldown.pop(target,None)
            self._persist()
            self.event(day,target,"success","Lesson generated and validated.")
            return content,target
