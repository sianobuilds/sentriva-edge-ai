"""Same-origin web portal, native engine supervisor and SQLite API."""
from contextlib import asynccontextmanager
import asyncio
import csv
from datetime import datetime, timezone
import io
import ipaddress
import json
import os
import platform
import secrets
import sys
import tempfile
import time
from typing import Optional
from urllib.parse import urlsplit

import psutil
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.database.store import Store, encode
from backend.schemas.config import (BenchmarkStart, Calibration, Collision, Configuration, DemoStart, EVENTS,
                                    Health, InferenceStatus, Line, ModelSelection, Rule, Start, Zone)
from backend.services.assets import (BENCHMARK_DIR, ENGINE, PUBLIC, ROOT, SAMPLE, SCENARIOS, STATE,
                                     model_path, models, preset, read_json, sample_video)
from backend.services.runtime import LIVE, REPLAY, SYNTHETIC, Runtime
from backend.services.security import Sessions, admin
from backend.services.uploads import receive

VERSION = "0.1.0"
STARTED = time.monotonic()
COOKIE = "sentriva_session"


@asynccontextmanager
async def lifespan(app):
    STATE.mkdir(parents=True, exist_ok=True)
    app.state.store = Store(STATE / "sentriva.sqlite3")
    app.state.sessions = Sessions()
    app.state.runtime = Runtime(app.state.store)
    app.state.sockets = {}
    app.state.benchmark = None
    app.state.benchmark_status = {"state": "idle"}
    for scenario in SCENARIOS:
        app.state.store.execute("INSERT OR REPLACE INTO demo_scenarios(id,data) VALUES(?,?)",
                                (scenario["id"], encode(scenario)))
    task = asyncio.create_task(expiration(app))
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        active = app.state.runtime.active
        if active:
            await app.state.runtime.stop(active.session)
        if app.state.benchmark and not app.state.benchmark.done():
            app.state.benchmark.cancel()
            await asyncio.gather(app.state.benchmark, return_exceptions=True)


app = FastAPI(title="SENTRIVA Edge AI", version=VERSION, lifespan=lifespan)


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return JSONResponse({"error": {"message": exc.detail}}, status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    issues = [{"path": list(item["loc"]), "message": item["msg"]} for item in exc.errors()]
    return JSONResponse({"error": {"message": "Invalid request", "issues": issues}}, status_code=422)


@app.middleware("http")
async def isolate(request, call_next):
    session = None
    new = False
    if request.url.path.startswith("/api/") and request.url.path != "/api/health":
        sessions = request.app.state.sessions
        session = sessions.parse(request.cookies.get(COOKIE))
        new = session is None
        peer = request.client.host if request.client else "local"
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            configured = os.getenv("SENTRIVA_ORIGIN")
            if origin and ((configured and origin != configured) or
                           (not configured and urlsplit(origin).netloc != request.headers.get("host"))):
                return JSONResponse({"error": {"message": "Cross-origin changes are disabled"}}, status_code=403)
        if PUBLIC:
            try:
                sessions.throttle(peer, "requests", 360)
                if new:
                    sessions.throttle(peer, "sessions", 24)
                if request.method in ("POST", "PUT", "DELETE"):
                    sessions.throttle(peer, "changes", 45)
            except HTTPException as exc:
                return JSONResponse({"error": {"message": exc.detail}}, status_code=exc.status_code)
        session = session or secrets.token_hex(16)
        request.state.session = session
        request.app.state.store.ensure_session(session)
    response = await call_next(request)
    if new and session:
        response.set_cookie(COOKIE, request.app.state.sessions.token(session), httponly=True,
                            secure=PUBLIC, samesite="strict", max_age=7 * 86400)
    if request.url.path.startswith("/api/") and not request.url.path.endswith("/content"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    return response


async def expiration(application):
    while True:
        database = application.state.store
        now = datetime.now(timezone.utc).isoformat()
        database.execute("DELETE FROM event_records WHERE expires_at < ?", (now,))
        upload_rows = database.query("SELECT id,session_id FROM video_sources WHERE session_id IS NOT NULL "
                                     "AND created_at < datetime('now','-1 day')")
        active = application.state.runtime.active
        for row in upload_rows:
            if active and active.state in ("running", "paused") and active.source == row["id"]:
                continue
            (STATE / "uploads" / row["session_id"] / (row["id"] + ".mp4")).unlink(missing_ok=True)
            database.execute("DELETE FROM video_sources WHERE id=?", (row["id"],))
        old_sessions = database.query("SELECT id FROM portal_sessions WHERE updated_at < datetime('now','-7 days')")
        for row in old_sessions:
            key = row["id"]
            if active and active.session == key and active.state in ("running", "paused"):
                continue
            for table in (application.state.runtime.jobs, application.state.runtime.frames,
                          application.state.runtime.event_updates):
                table.pop(key, None)
            if PUBLIC:
                database.execute("DELETE FROM portal_sessions WHERE id=?", (key,))
        database.execute("DELETE FROM system_logs WHERE created_at < datetime('now','-30 days')")
        await asyncio.sleep(900)


def db(request):
    return request.app.state.store


def sid(request):
    return request.state.session


def runtime(request):
    return request.app.state.runtime


def registry(request):
    records = models(include_uninstalled=True)
    for model in records:
        db(request).execute("INSERT INTO model_versions(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
                            (model["id"], encode(model)))
    dataset = read_json(ROOT / "data/processed/dataset.json")
    if dataset:
        db(request).execute("INSERT OR IGNORE INTO datasets(id,data) VALUES(?,?)", (dataset["version"], encode(dataset)))
    return records


def chosen(request):
    row = db(request).query("SELECT active_model FROM portal_sessions WHERE id=?", (sid(request),))
    return row[0]["active_model"] or "fp32"


def persist(request, config, apply=True):
    data = db(request).save_config(sid(request), Configuration.model_validate(config))
    if apply:
        native = runtime(request)
        job = native.jobs.get(sid(request))
        scope = f"scenario-{job.source}" if job and job.mode == SYNTHETIC else job.source if job else data["source_scope"]
        effective = data if data["source_scope"] == scope else {**data, **db(request).geometry(sid(request), scope)}
        native.config_path(sid(request), effective)
    return data


def select_geometry(request, scope):
    data = current(request)
    if data["source_scope"] != scope:
        return persist(request, {**data, **db(request).geometry(sid(request), scope), "source_scope": scope}, apply=False)
    return data


def current(request):
    return db(request).config(sid(request)).model_dump(mode="json")


def video(request, key):
    if key == "logistics":
        info = sample_video()
        if SAMPLE.is_file():
            return info, SAMPLE
    rows = db(request).query("SELECT data FROM video_sources WHERE id=? AND session_id=?", (key, sid(request)))
    if rows:
        return json.loads(rows[0]["data"]), STATE / "uploads" / sid(request) / (key + ".mp4")
    raise HTTPException(404, "Video source not found")


def configured_rtsp():
    value = os.getenv("SENTRIVA_RTSP_URL", "")
    if not value:
        raise HTTPException(404, "RTSP input is not configured")
    try:
        url = urlsplit(value)
        host = ipaddress.ip_address(url.hostname or "")
        explicit_interface = os.environ["SENTRIVA_RTSP_HOST"]
        if (url.scheme not in {"rtsp", "rtsps"} or str(host) != explicit_interface or host.is_loopback
                or host.is_link_local or host.is_multicast or host.is_unspecified or url.fragment):
            raise ValueError("RTSP endpoint denied")
    except (ValueError, KeyError):
        raise HTTPException(503, "Configured RTSP endpoint is invalid")
    return value


@app.get("/api/health", response_model=Health)
async def health():
    engine = ENGINE.is_file()
    model = any(not PUBLIC or item["public_artifact_cleared"] for item in models())
    sample = sample_video()
    replay = bool(sample["available"] and sample["replay_available"] and sample["replay_url"])
    return Health(status="ok" if engine and (model or replay) else "degraded", engine_available=engine,
                  model_available=model, replay_available=replay, version=VERSION)


def system(application, session):
    analyzer = application.state.runtime
    frame = analyzer.frames.get(session, {})
    status = analyzer.status(session)
    memory = psutil.virtual_memory()
    active = status.state in ("running", "paused")
    return {"version": VERSION, "os": platform.platform(), "architecture": platform.machine(),
            "cpu_percent": psutil.cpu_percent(), "memory_total_bytes": memory.total, "memory_used_bytes": memory.used,
            "rss_bytes": psutil.Process().memory_info().rss, "native_process": analyzer.process_info() if active else None,
            "uptime_seconds": time.monotonic() - STARTED, "channels": int(active),
            "model_loaded": bool(active and frame.get("backend") == "ONNX Runtime CPU" and status.mode == LIVE),
            "backend": frame.get("backend") if active else None, "device": "DEVICE_NOT_CONNECTED",
            "sdk": "PENDING_VENDOR_SDK",
            "target": {"architecture": "ARM", "npu_tops": 1.6, "memory_mb": 270, "storage_mb": 60, "channels": 1},
            "inference": status.model_dump()}


@app.get("/api/system/status")
async def system_status(request: Request):
    return system(request.app, sid(request))


@app.get("/api/system/diagnostics")
async def diagnostics(request: Request):
    return {"engine": ENGINE.is_file(), "device": "DEVICE_NOT_CONNECTED", "sdk": "PENDING_VENDOR_SDK",
            "logs": [dict(row) for row in db(request).query("SELECT level,message,created_at FROM system_logs "
                    "WHERE session_id=? ORDER BY id DESC LIMIT 100", (sid(request),))]}


@app.get("/api/videos")
async def video_index(request: Request):
    result = [sample_video()]
    result.extend(json.loads(row["data"]) for row in db(request).query(
        "SELECT data FROM video_sources WHERE session_id=? ORDER BY created_at DESC", (sid(request),)))
    if not PUBLIC:
        result.append({"id": "webcam", "name": "Local webcam / 0", "available": ENGINE.is_file(), "kind": "WEBCAM"})
        if os.getenv("SENTRIVA_RTSP_URL"):
            result.append({"id": "managed-rtsp", "name": "Managed RTSP", "available": True, "kind": "MANAGED_RTSP"})
    return result


@app.get("/api/videos/{key}/content")
async def video_content(key: str, request: Request):
    _, path = video(request, key)
    if not path.is_file():
        raise HTTPException(404, "Video expired")
    return FileResponse(path, media_type="video/mp4")


@app.get("/api/videos/logistics/replay-media")
async def replay_media():
    derivative = SAMPLE.with_suffix(".webm")
    if not derivative.is_file():
        raise HTTPException(404, "Browser replay derivative is unavailable")
    return FileResponse(derivative, media_type="video/webm")


@app.get("/api/videos/{key}/poster")
async def video_poster(key: str, request: Request):
    if key == "logistics":
        path = ROOT / "demo/videos/logistics-poster.jpg"
        if path.is_file():
            return FileResponse(path, media_type="image/jpeg")
    raise HTTPException(404, "Poster unavailable")


@app.post("/api/videos/upload", status_code=201)
async def upload(request: Request, filename: str = Query(min_length=1, max_length=180)):
    if PUBLIC and not any(model["public_artifact_cleared"] for model in models()):
        raise HTTPException(403, "Uploads require an enabled live inference model")
    peer = request.client.host if request.client else "local"
    request.app.state.sessions.throttle(peer, "upload", 6)
    item = await receive(request, filename, sid(request))
    db(request).execute("INSERT INTO video_sources(id,session_id,data) VALUES(?,?,?)",
                        (item["id"], sid(request), encode(item)))
    return item


@app.post("/api/inference/start", response_model=InferenceStatus)
async def start(body: Start, request: Request):
    if PUBLIC:
        request.app.state.sessions.throttle(request.client.host, "inference", 12)
    all_models = registry(request)
    model_id = body.model_id or chosen(request)
    if body.mode == REPLAY:
        if body.source_id != "logistics" or not sample_video()["replay_available"]:
            raise HTTPException(409, "This video has no recorded inference artifact")
        meta = read_json(ROOT / "demo/videos/logistics-replay.meta.json", {})
        return await runtime(request).start(sid(request), REPLAY, body.source_id, version=meta.get("version"), seek=body.seek)
    model = next((item for item in all_models if item["id"] == model_id), None)
    if not model:
        raise HTTPException(409, "Selected model is not installed")
    if PUBLIC and not model["public_artifact_cleared"]:
        raise HTTPException(403, "Public inference is available through the recorded replay")
    if not model["installed"]:
        raise HTTPException(409, "Selected model is not installed")
    camera = False
    if body.source_id in ("webcam", "managed-rtsp"):
        if PUBLIC:
            raise HTTPException(404, "Video source not found")
        admin(request)
        camera = body.source_id == "webcam"
        path = "0" if camera else configured_rtsp()
    else:
        info, path = video(request, body.source_id)
        if body.seek >= info["duration"]:
            raise HTTPException(422, "Seek is beyond the media duration")
    active = runtime(request).active
    if active and active.state in ("running", "paused") and active.session != sid(request):
        raise HTTPException(429, "Single inference channel is already in use")
    select_geometry(request, body.source_id)
    return await runtime(request).start(sid(request), LIVE, body.source_id, model_id, model["version"], path,
                                        model_path(model_id), body.seek, camera=camera)


@app.post("/api/inference/stop", response_model=InferenceStatus)
async def stop(request: Request):
    return await runtime(request).stop(sid(request))


@app.post("/api/inference/pause", response_model=InferenceStatus)
async def pause(request: Request, paused: bool = True):
    return runtime(request).pause(sid(request), paused)


@app.get("/api/inference/status", response_model=InferenceStatus)
async def get_status(request: Request):
    return runtime(request).status(sid(request))


@app.post("/api/inference/restart", response_model=InferenceStatus)
async def restart(request: Request):
    admin(request)
    previous = runtime(request).status(sid(request))
    if previous.mode == SYNTHETIC:
        return await demo_start(DemoStart(scenario_id=previous.source_id, apply_preset=False), request)
    if previous.source_id:
        return await start(Start(source_id=previous.source_id, model_id=previous.model_id,
                                mode=previous.mode), request)
    return previous


@app.get("/api/configuration", response_model=Configuration)
async def configuration(request: Request):
    return current(request)


@app.post("/api/configuration", response_model=Configuration)
async def import_configuration(body: Configuration, request: Request):
    if body.calibration:
        result = await check_calibration(request, [point.model_dump(mode="json") for point in body.calibration])
        if not result["valid"]:
            raise HTTPException(422, result["reason"])
    return persist(request, body.model_dump(mode="json"))


@app.get("/api/configuration/history")
async def configuration_versions(request: Request):
    return [dict(row) for row in db(request).query("SELECT revision,created_at FROM configuration_versions "
                                                  "WHERE session_id=? ORDER BY revision DESC LIMIT 30", (sid(request),))]


@app.post("/api/configuration/reset", response_model=Configuration)
async def reset_configuration(request: Request, rules_only: bool = False):
    if rules_only:
        data = current(request)
        default = Configuration().model_dump(mode="json")
        for key in ("rules", "collision", "detector_threshold", "forklift_anchor"):
            data[key] = default[key]
        return persist(request, data)
    return persist(request, Configuration(source_scope=current(request)["source_scope"]).model_dump(mode="json"))


def edit_collection(request, group, key, item, mode):
    data = current(request)
    original = data[group]
    found = any(row["id"] == key for row in original)
    if mode == "create" and found:
        raise HTTPException(409, "ID already exists")
    if mode in ("update", "delete") and not found:
        raise HTTPException(404, "Setting does not exist")
    if mode == "delete":
        data[group] = [row for row in original if row["id"] != key]
    elif mode == "create":
        data[group].append(item)
    else:
        data[group] = [item if row["id"] == key else row for row in original]
    if len(data[group]) > (24 if group == "zones" else 12):
        raise HTTPException(422, "Configuration item limit reached")
    return persist(request, data)


@app.get("/api/zones", response_model=list[Zone])
async def list_zones(request: Request):
    return current(request)["zones"]


@app.post("/api/zones", status_code=201, response_model=Configuration)
async def add_zone(body: Zone, request: Request):
    return edit_collection(request, "zones", body.id, body.model_dump(mode="json"), "create")


@app.put("/api/zones/{key}", response_model=Configuration)
async def edit_zone(key: str, body: Zone, request: Request):
    if body.id != key:
        raise HTTPException(422, "ID mismatch")
    return edit_collection(request, "zones", key, body.model_dump(mode="json"), "update")


@app.delete("/api/zones/{key}", response_model=Configuration)
async def remove_zone(key: str, request: Request):
    return edit_collection(request, "zones", key, None, "delete")


async def check_calibration(request, points):
    if not ENGINE.is_file():
        raise HTTPException(503, "Native calibration engine is unavailable")
    with tempfile.NamedTemporaryFile(dir=STATE, suffix=".json", mode="w") as handle:
        json.dump({"calibration": points}, handle)
        handle.flush()
        process = await asyncio.create_subprocess_exec(str(ENGINE), "--config", handle.name, "--validate-config",
                                                       stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        try:
            result, _ = await asyncio.wait_for(process.communicate(), 5)
        except asyncio.TimeoutError:
            process.kill()
            await process.wait()
            raise HTTPException(503, "Calibration process timed out")
    if process.returncode:
        raise HTTPException(422, "Calibration validation failed")
    return json.loads(result)


@app.get("/api/calibration", response_model=Calibration)
async def calibration(request: Request):
    return {"points": current(request)["calibration"]}


@app.post("/api/calibration/validate")
async def validate_calibration(body: Calibration, request: Request):
    return await check_calibration(request, body.model_dump(mode="json")["points"])


@app.post("/api/calibration", response_model=Configuration)
async def set_calibration(body: Calibration, request: Request):
    points = body.model_dump(mode="json")["points"]
    if points:
        result = await check_calibration(request, points)
        if not result["valid"]:
            raise HTTPException(422, result["reason"])
    return persist(request, {**current(request), "calibration": points})


@app.get("/api/speed/lines", response_model=list[Line])
async def speed_lines(request: Request):
    return current(request)["lines"]


@app.post("/api/speed/lines", status_code=201, response_model=Configuration)
async def create_line(body: Line, request: Request):
    return edit_collection(request, "lines", body.id, body.model_dump(mode="json"), "create")


@app.put("/api/speed/lines/{key}", response_model=Configuration)
async def edit_line(key: str, body: Line, request: Request):
    if key != body.id:
        raise HTTPException(422, "ID mismatch")
    return edit_collection(request, "lines", key, body.model_dump(mode="json"), "update")


@app.delete("/api/speed/lines/{key}", response_model=Configuration)
async def remove_line(key: str, request: Request):
    return edit_collection(request, "lines", key, None, "delete")


@app.get("/api/event-rules", response_model=dict[str, Rule])
async def rules(request: Request):
    return current(request)["rules"]


@app.put("/api/event-rules/{key}", response_model=Configuration)
async def update_rule(key: str, body: Rule, request: Request):
    if key not in EVENTS:
        raise HTTPException(404, "Unknown event rule")
    existing = current(request)
    existing["rules"][key] = body.model_dump(mode="json")
    return persist(request, existing)


@app.put("/api/collision", response_model=Configuration)
async def update_collision(body: Collision, request: Request):
    return persist(request, {**current(request), "collision": body.model_dump(mode="json")})


def query_events(request, event_type, severity, mode, q, from_date, to_date, limit):
    filters, values = ["session_id=?"], [sid(request)]
    for filter_value, column in ((event_type, "type"), (severity, "severity"), (mode, "mode")):
        if filter_value:
            filters.append(column + "=?")
            values.append(filter_value)
    for value, op in ((from_date, ">="), (to_date, "<=")):
        if value:
            if value.tzinfo is None:
                value = value.replace(tzinfo=timezone.utc)
            filters.append(f"wall_time {op} ?")
            values.append(value.astimezone(timezone.utc).isoformat(timespec="milliseconds"))
    if q:
        filters.append("(instr(lower(id),lower(?)) OR instr(lower(data),lower(?)))")
        values.extend((q, q))
    return [json.loads(row["data"]) for row in db(request).query(
        "SELECT data FROM event_records WHERE " + " AND ".join(filters) + " ORDER BY wall_time DESC, id DESC LIMIT ?",
        (*values, limit))]


@app.get("/api/events")
async def event_list(request: Request, event_type: Optional[str] = None, severity: Optional[str] = None,
                     mode: Optional[str] = None, q: Optional[str] = Query(default=None, max_length=100),
                     from_date: Optional[datetime] = None, to_date: Optional[datetime] = None,
                     limit: int = Query(default=150, ge=1, le=500)):
    return query_events(request, event_type, severity, mode, q, from_date, to_date, limit)


@app.get("/api/events/export")
async def export_events(request: Request, format: str = Query(default="csv", pattern="^(csv|json)$"),
                        event_type: Optional[str] = None, severity: Optional[str] = None, mode: Optional[str] = None,
                        q: Optional[str] = Query(default=None, max_length=100), from_date: Optional[datetime] = None,
                        to_date: Optional[datetime] = None):
    data = query_events(request, event_type, severity, mode, q, from_date, to_date, 2000)
    if format == "json":
        return JSONResponse(data, headers={"Content-Disposition": 'attachment; filename="sentriva-events.json"'})
    output = io.StringIO()
    fields = ("id", "recorded_at", "type", "severity", "mode", "camera_id", "track_ids", "zone_id", "duration",
              "signal_status", "model_version", "rule_version", "state", "reason", "start_time", "end_time")
    writer = csv.DictWriter(output, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for row in data:
        writer.writerow(row)
    return Response("\ufeff" + output.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="sentriva-events.csv"'})


@app.get("/api/events/{key}")
async def event_detail(key: str, request: Request):
    rows = db(request).query("SELECT data FROM event_records WHERE id=? AND session_id=?", (key, sid(request)))
    if not rows:
        raise HTTPException(404, "Event not found")
    return json.loads(rows[0]["data"])


@app.get("/api/events/{key}/snapshot")
async def event_snapshot(key: str, request: Request):
    rows = db(request).query("SELECT content,content_type FROM event_snapshots JOIN event_records ON "
                             "event_records.id=event_snapshots.event_id WHERE event_id=? AND session_id=?",
                             (key, sid(request)))
    if not rows:
        raise HTTPException(404, "Snapshot not found")
    return Response(rows[0]["content"], media_type=rows[0]["content_type"])


MODEL_ARTIFACTS = {
    "metrics.json": ("evaluation", "metrics", "application/json"),
    "benchmark_fp32.json": ("benchmarks", "benchmarkFp32", "application/json"),
    "benchmark_int8.json": ("benchmarks", "benchmarkInt8", "application/json"),
    "confusion_matrix.png": ("evaluation", "confusionMatrix", "image/png"),
    "precision_recall_curve.png": ("evaluation", "precisionRecall", "image/png"),
    "training_loss.png": ("evaluation", "trainingLoss", "image/png"),
    "validation_loss.png": ("evaluation", "validationLoss", "image/png"),
    "class_distribution.png": ("evaluation", "classDistribution", "image/png"),
    "detection_samples.jpg": ("evaluation", "detectionSamples", "image/jpeg"),
    "quantization_report.json": ("quantization", "quantizationReport", "application/json"),
}


def model_artifact(name):
    if name not in MODEL_ARTIFACTS or (PUBLIC and name == "detection_samples.jpg"):
        return None
    folder, label, media_type = MODEL_ARTIFACTS[name]
    path = (BENCHMARK_DIR if folder == "benchmarks" else ROOT / "reports" / folder) / name
    if name == "metrics.json" and (PUBLIC or not path.is_file()):
        path = path.with_name("release_metrics.json")
    return (path, label, media_type) if path.is_file() else None


@app.get("/api/model-reports/{name}")
async def report_artifact(name: str):
    artifact = model_artifact(name)
    if not artifact:
        raise HTTPException(404, "Model report not available")
    path, _, media_type = artifact
    return FileResponse(path, media_type=media_type)


@app.get("/api/models")
async def list_models(request: Request):
    reports = [{"label": values[1], "url": f"/api/model-reports/{name}"} for name in MODEL_ARTIFACTS
               if (values := model_artifact(name))]
    metrics = model_artifact("metrics.json")
    return {"active": chosen(request), "items": registry(request), "reports": reports,
            "evaluation": read_json(metrics[0]) if metrics else None,
            "quantization": read_json(ROOT / "reports/quantization/quantization_report.json")}


@app.get("/api/models/{key}")
async def model_info(key: str, request: Request):
    model = next((item for item in registry(request) if item["id"] == key), None)
    if not model:
        raise HTTPException(404, "Model not found")
    return model


@app.post("/api/models/activate")
async def activate_model(body: ModelSelection, request: Request):
    if not any(model["id"] == body.model_id and model["installed"] and
               (not PUBLIC or model["public_artifact_cleared"]) for model in registry(request)):
        raise HTTPException(404, "Model not installed")
    engine = runtime(request)
    previous = engine.status(sid(request))
    if previous.state in ("running", "paused") and previous.mode == LIVE and previous.model_id != body.model_id:
        source = previous.source_id
        frame = engine.frames.get(sid(request), {})
        at = 0 if source in {"webcam", "managed-rtsp"} else frame.get("timestamp", 0)
        await start(Start(source_id=source, model_id=body.model_id, seek=at), request)
    db(request).execute("UPDATE portal_sessions SET active_model=? WHERE id=?", (body.model_id, sid(request)))
    return {"active": body.model_id}


def benchmark_reports(request):
    reports = []
    registered = {model["id"] for model in registry(request)}
    for path in sorted(BENCHMARK_DIR.glob("benchmark_*.json")):
        report = read_json(path)
        if not report or report["model"] not in registered:
            continue
        reports.append(report)
        database = db(request)
        with database.connect() as sql:
            sql.execute("INSERT OR IGNORE INTO benchmark_runs(id,model_id,data) VALUES(?,?,?)",
                        (report["id"], report["model"], encode(report)))
            sql.executemany("INSERT OR IGNORE INTO benchmark_metrics VALUES(?,?,?)",
                            ((report["id"], k, v) for k, v in report.items() if isinstance(v, (int, float))))
    return reports


async def benchmark_job(application, options):
    proc = None
    try:
        proc = await asyncio.create_subprocess_exec(sys.executable, str(ROOT / "scripts/benchmark_models.py"),
                    "--samples", str(options.samples), "--threads", str(options.threads),
                    "--output-dir", str(BENCHMARK_DIR),
                    stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        await asyncio.wait_for(proc.wait(), 120)
        application.state.benchmark_status = {"state": "complete" if proc.returncode == 0 else "error"}
    except (OSError, asyncio.TimeoutError, asyncio.CancelledError):
        if proc and proc.returncode is None:
            proc.kill()
            await proc.wait()
        application.state.benchmark_status = {"state": "error"}


@app.post("/api/benchmarks/run", status_code=202)
async def run_benchmark(body: BenchmarkStart, request: Request):
    admin(request)
    if not (ROOT / "data/processed/test/manifest.json").is_file() or not models():
        raise HTTPException(409, "Benchmark dataset or model is missing")
    app_state = request.app.state
    if app_state.benchmark and not app_state.benchmark.done():
        raise HTTPException(409, "A benchmark is already running")
    app_state.benchmark_status = {"state": "running"}
    app_state.benchmark = asyncio.create_task(benchmark_job(request.app, body))
    return app_state.benchmark_status


@app.get("/api/benchmarks")
async def list_benchmarks(request: Request):
    return {"items": benchmark_reports(request), **request.app.state.benchmark_status}


@app.get("/api/benchmarks/{key}")
async def benchmark_detail(key: str, request: Request):
    benchmark_reports(request)
    result = db(request).query("SELECT data FROM benchmark_runs WHERE id=?", (key,))
    if not result:
        raise HTTPException(404, "Benchmark not found")
    return json.loads(result[0]["data"])


@app.get("/api/demo/scenarios")
async def scenarios(request: Request):
    return [json.loads(row["data"]) for row in db(request).query("SELECT data FROM demo_scenarios ORDER BY rowid")]


@app.post("/api/demo/start", response_model=InferenceStatus)
async def demo_start(body: DemoStart, request: Request):
    if not any(scenario["id"] == body.scenario_id for scenario in SCENARIOS):
        raise HTTPException(404, "Scenario not found")
    active = runtime(request).active
    if active and active.state in ("running", "paused") and active.session != sid(request):
        raise HTTPException(429, "Single inference channel is already in use")
    if body.apply_preset:
        persist(request, preset(body.scenario_id, db(request).config(sid(request))), apply=False)
    else:
        select_geometry(request, f"scenario-{body.scenario_id}")
    return await runtime(request).start(sid(request), SYNTHETIC, body.scenario_id, loop=body.loop)


@app.post("/api/demo/reset", response_model=InferenceStatus)
async def reset_demo(request: Request):
    return await runtime(request).reset_demo(sid(request))


async def socket_stream(socket, topic):
    origin = socket.headers.get("origin")
    configured = os.getenv("SENTRIVA_ORIGIN")
    if origin and ((configured and origin != configured) or
                   (not configured and urlsplit(origin).netloc != socket.headers.get("host"))):
        await socket.close(code=1008)
        return
    state = socket.app.state
    session = state.sessions.parse(socket.cookies.get(COOKIE))
    if not session:
        await socket.close(code=1008)
        return
    key = (session, topic)
    if state.sockets.get(key, 0) >= 2 or sum(state.sockets.values()) >= 72:
        await socket.close(code=1013)
        return
    state.sockets[key] = state.sockets.get(key, 0) + 1
    analyzer = state.runtime
    try:
        await socket.accept()
        last = None
        while True:
            if topic == "events":
                for update in analyzer.event_messages(session, last):
                    await asyncio.wait_for(socket.send_json(update), 4)
                    last = update["sequence"]
            elif topic == "inference":
                frame = analyzer.frames.get(session)
                status = analyzer.status(session).model_dump()
                token = (id(frame), status["state"], status["run_id"])
                if token != last:
                    await asyncio.wait_for(socket.send_json({"frame": frame, "status": status}), 4)
                    last = token
            else:
                token = int(time.monotonic())
                if token != last:
                    await asyncio.wait_for(socket.send_json(system(socket.app, session)), 4)
                    last = token
            try:
                received = await asyncio.wait_for(socket.receive(), .1 if topic != "system" else .8)
                if received["type"] == "websocket.disconnect":
                    break
            except asyncio.TimeoutError:
                pass
    except (WebSocketDisconnect, asyncio.TimeoutError, RuntimeError):
        pass
    finally:
        state.sockets[key] -= 1
        if not state.sockets[key]:
            del state.sockets[key]


@app.websocket("/ws/inference")
async def ws_inference(socket: WebSocket):
    await socket_stream(socket, "inference")


@app.websocket("/ws/events")
async def ws_events(socket: WebSocket):
    await socket_stream(socket, "events")


@app.websocket("/ws/system")
async def ws_system(socket: WebSocket):
    await socket_stream(socket, "system")


dist = ROOT / "frontend/dist"
if (dist / "index.html").is_file():
    app.mount("/", StaticFiles(directory=dist, html=True), name="portal")
