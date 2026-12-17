import asyncio
import base64
from collections import deque
from dataclasses import dataclass
import json
import signal
import time
from typing import Optional
import uuid

import psutil
from fastapi import HTTPException

from backend.database.store import encode
from backend.schemas.config import InferenceStatus
from backend.services.assets import ENGINE, PUBLIC, ROOT, STATE

LIVE = "LIVE INFERENCE"
REPLAY = "RECORDED INFERENCE REPLAY"
SYNTHETIC = "SYNTHETIC SCENARIO TEST"
EVENT_BUFFER_SIZE = 128


@dataclass
class Job:
    session: str
    id: str
    source: str
    mode: str
    model: Optional[str]
    version: Optional[str]
    state: str = "running"
    error: Optional[str] = None
    exit_code: Optional[int] = None
    stopped: bool = False
    process: Optional[asyncio.subprocess.Process] = None
    task: Optional[asyncio.Task] = None


class Runtime:
    def __init__(self, store):
        self.store = store
        self.active = None
        self.jobs = {}
        self.frames = {}
        self.event_updates = {}
        self.lock = asyncio.Lock()

    def config_path(self, session, configuration=None):
        folder = STATE / "sessions" / session
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / "engine.json"
        if configuration is not None:
            temporary = path.with_suffix(".tmp")
            temporary.write_text(encode(configuration))
            temporary.replace(path)
        return path

    def status(self, session):
        job = self.jobs.get(session)
        if job is None:
            return InferenceStatus(state="idle")
        return InferenceStatus(state=job.state, source_id=job.source, mode=job.mode, model_id=job.model,
                               model_version=job.version, run_id=job.id, error=job.error, exit_code=job.exit_code)

    async def start(self, session, mode, source, model=None, version=None, path=None,
                    model_path=None, seek=0, loop=False, camera=False):
        async with self.lock:
            active = self.active
            if active and active.state in ("running", "paused"):
                if active.session != session:
                    raise HTTPException(429, "Single inference channel is already in use")
                await self._stop(active)
            if mode != REPLAY and not ENGINE.is_file():
                raise HTTPException(503, "Build the native C++ engine first")
            job = Job(session, uuid.uuid4().hex, source, mode, model, version)
            self.active = job
            self.jobs[session] = job
            self.frames.pop(session, None)
            self.store.start_run(job.id, session, mode, source, model)
            config = self.config_path(session, self.store.config(session).model_dump(mode="json"))
            if mode == REPLAY:
                job.task = asyncio.create_task(self._replay(job, seek))
                return self.status(session)
            arguments = [str(ENGINE), "--config", str(config), "--session", job.id, "--seek", str(seek)]
            if mode == SYNTHETIC:
                arguments.extend(["--scenario", source])
            else:
                arguments.extend(["--input", str(path), "--model", str(model_path)])
                if camera:
                    arguments.append("--camera")
            job.task = asyncio.create_task(self._run(job, arguments, loop))
            return self.status(session)

    async def _run(self, job, arguments, loop):
        try:
            turn = 0
            bounded = PUBLIC or (not loop and job.source not in {"webcam", "managed-rtsp"})
            hard_deadline = time.monotonic() + 180 if bounded else float("inf")
            while not job.stopped and time.monotonic() < hard_deadline:
                cmd = list(arguments)
                cmd[cmd.index("--session") + 1] = f"{job.id}-{turn}"
                process = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE,
                                                               stderr=asyncio.subprocess.DEVNULL, limit=1024 * 1024)
                job.process = process
                if job.stopped:
                    process.terminate()
                try:
                    while True:
                        remaining = hard_deadline - time.monotonic()
                        if remaining <= 0:
                            raise asyncio.TimeoutError
                        try:
                            data = await asyncio.wait_for(process.stdout.readline(), min(remaining, 12))
                        except asyncio.TimeoutError:
                            if job.state == "paused":
                                if not PUBLIC:
                                    hard_deadline = time.monotonic() + 180
                                continue
                            raise
                        if not data:
                            break
                        item = json.loads(data)
                        self._receive(job, item)
                        if item["kind"] == "error":
                            job.error = "Native engine could not run this input or model"
                    job.exit_code = await process.wait()
                except BaseException:
                    if process.returncode is None:
                        process.kill()
                        await process.wait()
                    raise
                if job.exit_code or job.error or not loop:
                    break
                turn += 1
            job.state = "stopped" if job.stopped else "error" if job.exit_code or job.error else "complete"
        except (asyncio.TimeoutError, OSError, ValueError):
            job.error = "Analysis timed out or the native process failed"
            job.state = "error"
        finally:
            job.process = None
            self.store.set_run_state(job.id, job.state)
            self.store.execute("INSERT INTO system_logs(session_id,level,message) VALUES(?,?,?)",
                               (job.session, "ERROR" if job.error else "INFO", f"{job.mode} {job.state}"))
            # Reconcile active events if the native analyzer was killed without its final transition.
            if job.state == "error":
                self._close_interrupted(job)

    def _receive(self, job, item):
        if item["kind"] not in ("frame", "end"):
            return
        if item["kind"] == "frame":
            item.update(run_id=job.id, mode=job.mode, model_id=job.model, model_version=job.version, source_id=job.source)
            self.frames[job.session] = item
        for event in item.get("events", []):
            snapshot = None
            if event["state"] == "ACTIVE" and event["snapshot_enabled"] and item.get("jpeg"):
                snapshot = base64.b64decode(item["jpeg"])
            record = self.store.event(job.session, job.id, job.mode, job.version, event, item.get("tracks", []), snapshot)
            if record:
                self._publish_event(job.session, record)

    def _publish_event(self, session, record):
        history = self.event_updates.get(session)
        if history is None:
            history = self.event_updates[session] = deque(maxlen=EVENT_BUFFER_SIZE)
        sequence = history[-1]["sequence"] + 1 if history else 1
        history.append({"sequence": sequence, "event": record})

    def event_messages(self, session, cursor):
        history = self.event_updates.get(session)
        latest = history[-1]["sequence"] if history else 0
        if cursor is None or cursor > latest or (history and cursor < history[0]["sequence"] - 1):
            return [{"sequence": latest, "events": self.store.recent_events(session)}]
        return [message for message in (history or ()) if message["sequence"] > cursor]

    def _close_interrupted(self, job):
        rows = self.store.query("SELECT data FROM event_records WHERE run_id=? AND end_time IS NULL", (job.id,))
        last = self.frames.get(job.session, {}).get("timestamp", 0)
        for row in rows:
            event = json.loads(row["data"])
            stop = max(last, event["start_time"])
            event.update(state="CLEARED", reason="PROCESS_INTERRUPTED", end_time=stop,
                         duration=stop - event["start_time"])
            record = self.store.event(job.session, job.id, job.mode, job.version, event, [], None)
            if record:
                self._publish_event(job.session, record)

    async def _replay(self, job, seek):
        try:
            path = ROOT / "demo/videos/logistics-replay.jsonl"
            start = time.monotonic()
            with path.open() as handle:
                for line in handle:
                    if job.stopped:
                        break
                    item = json.loads(line)
                    if item["kind"] != "frame" or item["timestamp"] < seek:
                        continue
                    while job.state == "paused" and not job.stopped:
                        before = time.monotonic()
                        await asyncio.sleep(.1)
                        start += time.monotonic() - before
                    wait = start + item["timestamp"] - seek - time.monotonic()
                    if wait > 0:
                        await asyncio.sleep(min(wait, 1))
                    if job.stopped:
                        break
                    item.update(run_id=job.id, mode=REPLAY, model_id="fp32", model_version=job.version, source_id=job.source)
                    self.frames[job.session] = item
            job.state = "stopped" if job.stopped else "complete"
        except (OSError, ValueError):
            job.state = "error"
            job.error = "Recorded inference asset could not be read"
        finally:
            self.store.set_run_state(job.id, job.state)

    async def _stop(self, job):
        job.stopped = True
        if job.process and job.process.returncode is None:
            if job.state == "paused":
                job.process.send_signal(signal.SIGCONT)
            job.process.terminate()
        if job.task:
            try:
                await asyncio.wait_for(asyncio.shield(job.task), 4)
            except asyncio.TimeoutError:
                if job.process and job.process.returncode is None:
                    job.process.kill()
                job.task.cancel()
                await asyncio.gather(job.task, return_exceptions=True)
        job.state = "stopped"
        self.store.set_run_state(job.id, job.state)
        self._close_interrupted(job)

    async def stop(self, session):
        async with self.lock:
            job = self.jobs.get(session)
            if job and job.state in ("running", "paused"):
                await self._stop(job)
            return self.status(session)

    async def reset_demo(self, session):
        async with self.lock:
            job = self.jobs.get(session)
            if job and job.mode == SYNTHETIC:
                if job.state in ("running", "paused"):
                    await self._stop(job)
                self.jobs.pop(session)
                self.frames.pop(session, None)
                if self.active is job:
                    self.active = None
            return self.status(session)

    def pause(self, session, paused):
        job = self.jobs.get(session)
        if not job or job.state not in ("running", "paused"):
            raise HTTPException(409, "No active input")
        if job.process and job.process.returncode is None:
            job.process.send_signal(signal.SIGSTOP if paused else signal.SIGCONT)
        job.state = "paused" if paused else "running"
        self.store.set_run_state(job.id, job.state)
        return self.status(session)

    def process_info(self):
        active = self.active
        if not active or not active.process:
            return None
        try:
            child = psutil.Process(active.process.pid)
            return {"rss_bytes": child.memory_info().rss, "pid": child.pid}
        except psutil.NoSuchProcess:
            return None
