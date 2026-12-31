"""Durable retry policy, schedule calculations, and a single-writer process lock."""
from __future__ import annotations
from contextlib import contextmanager
import math, os, time
from pathlib import Path

DEFAULT_RECOVERY = {"enabled":True,"initial_delay_seconds":60,"max_delay_seconds":3600}
ACTIVE = {"queued","transcribing","generating","pausing"}
SCHEDULABLE = {"queued","retry_wait"}

class JobPaused(RuntimeError): pass
class JobInterrupted(RuntimeError): pass

def recovery_for(course):
    return {**DEFAULT_RECOVERY,**(course.get("recovery") or {})}

def retry_schedule(course, not_before=0, now=None):
    """Use an absolute Unix timestamp, including long provider Retry-After values."""
    now=time.time() if now is None else now
    config=recovery_for(course)
    count=int(course.get("retry_streak",0))+1
    delay=min(config["max_delay_seconds"],config["initial_delay_seconds"]*2**min(count-1,30))
    not_before=not_before if math.isfinite(not_before) else now+delay
    return count,max(now+delay,not_before)

def recover_interrupted(course):
    """Migrate old active jobs, retain durable retry times and never unpause."""
    status=course.get("status")
    if status=="pausing" or (status in ACTIVE and course.get("pause_requested")):
        return {**course,"status":"paused","pause_requested":False,"message":"Generation paused. Your saved lessons are intact."}
    if status in ACTIVE:
        if recovery_for(course)["enabled"]:
            return {**course,"recovery":recovery_for(course),"status":"queued","pause_requested":False,"message":"Restored after server restart; continuing from the last saved lesson."}
        return {**course,"status":"error","message":"Generation was interrupted. Resume to continue from cached work."}
    return course

@contextmanager
def exclusive_data_lock(folder:Path):
    """Prevent two running servers from generating against the same SQLite database."""
    folder.mkdir(parents=True,exist_ok=True)
    path=folder/".learnforge.lock"
    f=path.open("a+b")
    locked=False
    try:
        try:
            if os.name=="nt":
                import msvcrt
                f.seek(0,os.SEEK_END)
                if f.tell()==0: f.write(b"0");f.flush()
                f.seek(0);msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
            locked=True
        except OSError as exc:
            raise RuntimeError("Another Learnforge server is already using this data directory.") from exc
        yield
    finally:
        if locked:
            if os.name=="nt":
                import msvcrt
                f.seek(0);msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)
            else:
                import fcntl
                fcntl.flock(f.fileno(),fcntl.LOCK_UN)
        f.close()
