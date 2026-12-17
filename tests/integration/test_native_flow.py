"""Exercise the distributed boundary with real ONNX models and the C++ process."""
from collections import Counter
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache"
CACHE.mkdir(exist_ok=True)
TEST_DIRECTORY = tempfile.TemporaryDirectory(prefix="integration-", dir=CACHE)
os.environ["SENTRIVA_STATE"] = TEST_DIRECTORY.name

from backend.app.main import app
from backend.database.store import Store
from backend.schemas.config import Configuration
from backend.services.assets import ENGINE, SAMPLE, model_path, preset


@pytest.fixture
def client():
    with TestClient(app) as test:
        assert test.get("/api/health").json()["engine_available"]
        yield test


def native(config, *args):
    with tempfile.NamedTemporaryFile(dir=CACHE, mode="w", suffix=".json") as settings:
        json.dump(config, settings)
        settings.flush()
        result = subprocess.run([str(ENGINE), "--config", settings.name, "--no-jpeg", "--no-pace", *args],
                                text=True, check=True, capture_output=True, timeout=75)
    return [json.loads(line) for line in result.stdout.splitlines()]


@pytest.mark.parametrize(("scenario","expected"), [
    ("normal", None), ("collision","COLLISION_RISK"), ("pedestrian","PEDESTRIAN_ZONE_INTRUSION"),
    ("forklift","FORKLIFT_ZONE_INTRUSION"), ("loading","LOADING_ZONE_CONFLICT"),
    ("overspeed","FORKLIFT_OVERSPEED"), ("miniature","COLLISION_RISK")
])
def test_event_algorithms(scenario, expected):
    config = Configuration.model_validate(preset(scenario, Configuration())).model_dump(mode="json")
    frames = native(config, "--scenario", scenario)
    events = [event for frame in frames for event in frame["events"]]
    active = [event for event in events if event["state"] == "ACTIVE"]
    if expected is None:
        assert not active
        return
    selected = [event for event in active if event["type"] == expected]
    assert len(selected) == 1
    assert any(event["id"] == selected[0]["id"] and event["state"] == "CLEARED" for event in events)
    if scenario == "overspeed":
        assert selected[0]["details"]["kmh"] > selected[0]["details"]["limit"]
        assert selected[0]["details"]["verified"]


@pytest.mark.parametrize("model", ["fp32","int8"])
def test_real_video_and_tracking(model):
    frames = native(Configuration().model_dump(mode="json"), "--input", str(SAMPLE), "--model", str(model_path(model)))
    analyzed = [item for item in frames if item["kind"] == "frame"]
    counts = Counter(det["class_name"] for frame in analyzed for det in frame["detections"])
    assert counts["Person"] > 10 and counts["Forklift"] > 10
    assert any(len(track["trail"]) >= 4 for item in analyzed for track in item["tracks"])
    assert any(item["pairs"] for item in analyzed)
    assert all(item["timestamp_source"] == "VIDEO_PTS" for item in analyzed)
    assert frames[-1]["processed_frames"] == len(analyzed)


def test_real_live_events_reach_sqlite_and_snapshot(client):
    config = client.get("/api/configuration").json()
    config["zones"] = [{"id":"real-demo-zone", "name":"Validation ROI", "type":"PEDESTRIAN_ZONE",
                        "vertices":[[0,0],[1,0],[1,1],[0,1]]}]
    config["rules"]["PEDESTRIAN_ZONE_INTRUSION"]["enter"] = .15
    assert client.post("/api/configuration", json=config).status_code == 200
    assert client.post("/api/inference/start", json={"source_id":"logistics", "model_id":"fp32"}).status_code == 200
    with client.websocket_connect("/ws/inference") as socket:
        frame = None
        for _ in range(30):
            message = socket.receive_json()
            frame = message.get("frame")
            if frame and frame["tracks"] and frame["active_events"]:
                break
        assert frame and frame["active_events"] > 0
        assert frame["jpeg"] and frame["backend"] == "ONNX Runtime CPU"
    results = client.get("/api/events?event_type=PEDESTRIAN_ZONE_INTRUSION").json()
    assert results and results[0]["zone_id"] == "real-demo-zone"
    record = results[0]
    assert not record["test_data"] and record["mode"] == "LIVE INFERENCE"
    assert record["objects"] and record["model_version"].endswith("-fp32")
    snapshot = client.get(record["snapshot_path"])
    assert snapshot.status_code == 200 and snapshot.content.startswith(b"\xff\xd8")
    assert client.post("/api/inference/stop").status_code == 200
    result = client.get("/api/events/" + record["id"]).json()
    assert result["state"] == "CLEARED" and result["duration"] >= 0
    assert client.get("/api/events/export?format=csv").headers["content-type"].startswith("text/csv")


def test_event_stream_delivers_overlapping_zones_and_resyncs_after_reconnect(client):
    current = client.get("/api/configuration").json()
    current["source_scope"] = "scenario-pedestrian"
    current["zones"] = [
        {"id": name, "name": name, "type": "PEDESTRIAN_ZONE", "vertices": [[0,0],[1,0],[1,1],[0,1]]}
        for name in ("zone-one", "zone-two")
    ]
    current["rules"]["PEDESTRIAN_ZONE_INTRUSION"]["enter"] = 0
    assert client.post("/api/configuration", json=current).status_code == 200
    with client.websocket_connect("/ws/events") as socket:
        assert socket.receive_json() == {"sequence": 0, "events": []}
        assert client.post("/api/demo/start", json={"scenario_id":"pedestrian","apply_preset":False}).status_code == 200
        first, second = socket.receive_json(), socket.receive_json()
        assert [first["sequence"], second["sequence"]] == [1, 2]
        updates = [first["event"], second["event"]]
        assert {event["zone_id"] for event in updates} == {"zone-one", "zone-two"}
        assert {event["state"] for event in updates} == {"ACTIVE"}
        assert updates[0]["start_time"] == updates[1]["start_time"]
    assert client.post("/api/inference/stop").status_code == 200
    with client.websocket_connect("/ws/events") as socket:
        snapshot = socket.receive_json()
    assert snapshot["sequence"] == 4
    assert {event["id"] for event in snapshot["events"]} == {event["id"] for event in updates}
    assert {event["state"] for event in snapshot["events"]} == {"CLEARED"}
    assert snapshot["events"] == client.get("/api/events").json()


def test_restart_recovers_active_events_without_inventing_an_end_time(tmp_path):
    path = tmp_path / "events.sqlite3"
    store = Store(path)
    store.ensure_session("owner")
    store.ensure_session("other")
    store.start_run("run", "owner", "SYNTHETIC SCENARIO TEST", "pedestrian", None)
    event = {"id": "active-event", "type": "PEDESTRIAN_ZONE_INTRUSION", "severity": "WARNING",
             "state": "ACTIVE", "start_time": 1.2, "end_time": None, "duration": None,
             "retention_days": 1, "track_ids": [2]}
    store.event("owner", "run", "SYNTHETIC SCENARIO TEST", None, event, [], b"snapshot")
    store.event("owner", "run", "SYNTHETIC SCENARIO TEST", None, {**event, "id": "cleared-event"}, [], None)
    store.event("owner", "run", "SYNTHETIC SCENARIO TEST", None,
                {**event, "id": "cleared-event", "state": "CLEARED", "end_time": 2.0, "duration": .8}, [], None)

    restarted = Store(path)
    assert restarted.query("SELECT state FROM inference_sessions WHERE id='run'")[0]["state"] == "interrupted"
    recovered = {item["id"]: item for item in restarted.recent_events("owner")}
    assert recovered["active-event"]["state"] == "INTERRUPTED"
    assert recovered["active-event"]["reason"] == "PROCESS_INTERRUPTED"
    assert recovered["active-event"]["end_time"] is None and recovered["active-event"]["duration"] is None
    assert recovered["cleared-event"]["state"] == "CLEARED" and recovered["cleared-event"]["end_time"] == 2.0
    assert restarted.query("SELECT content FROM event_snapshots WHERE event_id='active-event'")[0]["content"] == b"snapshot"
    assert restarted.recent_events("other") == []
    assert Store(path).recent_events("owner") == restarted.recent_events("owner")


def test_configuration_hot_update_and_restart(client):
    client.get("/api/configuration")
    response = client.post("/api/demo/start", json={"scenario_id":"pedestrian"})
    assert response.status_code == 200
    selected = client.get("/api/zones").json()[0]
    selected["enabled"] = False
    configuration = client.put("/api/zones/demo-zone", json=selected).json()
    assert configuration["zones"][0]["enabled"] is False
    with client.websocket_connect("/ws/inference") as socket:
        for _ in range(25):
            current = socket.receive_json()
            frame = current.get("frame")
            if frame and frame["revision"] == configuration["revision"]:
                break
        assert frame["revision"] == configuration["revision"]
    restarted = client.post("/api/inference/restart")
    assert restarted.status_code == 200
    assert client.get("/api/zones").json()[0]["enabled"] is False
    assert client.post("/api/inference/stop").status_code == 200
    assert client.get("/api/events?event_type=PEDESTRIAN_ZONE_INTRUSION").json() == []
    rule = client.get("/api/event-rules").json()["PEDESTRIAN_ZONE_INTRUSION"]
    rule.update(enabled=False)
    assert client.put("/api/event-rules/PEDESTRIAN_ZONE_INTRUSION",json=rule).status_code == 200
    assert client.post("/api/demo/start",json={"scenario_id":"pedestrian"}).status_code == 200
    time.sleep(3.5)
    assert client.get("/api/events?event_type=PEDESTRIAN_ZONE_INTRUSION").json() == []


def test_validation_isolation_and_replay(client):
    client.get("/api/configuration")
    valid = {"id":"only-here","name":"Zone","type":"LOADING_ZONE","vertices":[[0,0],[1,0],[1,1],[0,1]]}
    invalid = {**valid, "vertices":[[0,0],[1,1],[1,0],[0,1]]}
    assert client.post("/api/zones", json=invalid).status_code == 422
    assert client.post("/api/zones", json=valid).status_code == 201
    assert client.post("/api/videos/upload?filename=../clip.mp4", content=b"fake",
                       headers={"content-type":"video/mp4"}).status_code == 415
    assert client.post("/api/videos/upload?filename=fake.mp4", content=b"not an mp4",
                       headers={"content-type":"video/mp4"}).status_code == 415
    assert client.post("/api/inference/start", json={"source_id":"rtsp://127.0.0.1"}).status_code == 422
    previous = client.cookies.get("sentriva_session")
    client.cookies.clear()
    assert client.get("/api/zones").json() == []
    client.cookies.clear()
    client.cookies.set("sentriva_session", previous, domain="testserver.local", path="/")
    assert client.get("/api/zones").json()[0]["id"] == "only-here"
    response = client.post("/api/inference/start", json={"mode":"RECORDED INFERENCE REPLAY","source_id":"logistics","seek":5})
    assert response.status_code == 200
    derivative = client.get("/api/videos/logistics/replay-media", headers={"range": "bytes=0-15"})
    assert derivative.status_code == 206 and derivative.headers["content-type"].startswith("video/webm")
    with client.websocket_connect("/ws/inference") as socket:
        item = socket.receive_json()
        if not item["frame"]:
            item = socket.receive_json()
        assert item["frame"]["mode"] == "RECORDED INFERENCE REPLAY"
        assert item["frame"]["timestamp"] >= 5
        assert "jpeg" not in item["frame"]


def test_synthetic_calibration_does_not_leak_to_real_video(client):
    client.get("/api/configuration")
    assert client.post("/api/demo/start",json={"scenario_id":"loading"}).status_code == 200
    assert client.get("/api/configuration").json()["source_scope"] == "scenario-loading"
    assert len(client.get("/api/calibration").json()["points"]) == 4
    assert client.post("/api/inference/start",json={"source_id":"logistics","model_id":"fp32"}).status_code == 200
    assert client.get("/api/configuration").json()["source_scope"] == "logistics"
    assert client.get("/api/calibration").json()["points"] == []
    assert client.post("/api/inference/stop").status_code == 200
    assert client.post("/api/demo/start",json={"scenario_id":"loading","apply_preset":False}).status_code == 200
    assert len(client.get("/api/calibration").json()["points"]) == 4


def test_local_upload_and_fp32_to_int8_activation(client):
    client.get("/api/configuration")
    upload = client.post("/api/videos/upload?filename=sample.mp4", content=SAMPLE.read_bytes(),
                         headers={"content-type":"video/mp4"})
    assert upload.status_code == 201, upload.text
    source = upload.json()
    assert 24 < source["duration"] < 25
    video = client.get(source["url"], headers={"range":"bytes=0-15"})
    assert video.status_code == 206 and video.content[4:8] == b"ftyp"
    started = client.post("/api/inference/start",json={"source_id":source["id"],"model_id":"fp32"})
    assert started.status_code == 200
    switch = client.post("/api/models/activate",json={"model_id":"int8"})
    assert switch.status_code == 200
    with client.websocket_connect("/ws/inference") as stream:
        for _ in range(20):
            item = stream.receive_json()
            frame = item["frame"]
            if frame and frame["model_id"] == "int8":
                break
        assert item["status"]["model_id"] == "int8"
        assert frame and frame["backend"] == "ONNX Runtime CPU"
        assert frame["model_version"].endswith("-int8")


def test_python_native_same_image_detection():
    import cv2
    from ai.inference import detect, session

    capture = cv2.VideoCapture(str(SAMPLE))
    try:
        assert capture.set(cv2.CAP_PROP_POS_MSEC, 2000)
        success, image = capture.read()
        assert success
    finally:
        capture.release()
    with tempfile.NamedTemporaryFile(dir=CACHE, suffix=".jpg") as fixture:
        assert cv2.imwrite(fixture.name, image)
        for model in ("fp32","int8"):
            path = model_path(model)
            output = native(Configuration().model_dump(mode="json"), "--input", fixture.name, "--model", str(path))[0]
            actual = [(item["class_id"], item["confidence"], item["bbox"]) for item in output["detections"]]
            expected = [(label, score, [x1,y1,x2-x1,y2-y1]) for x1,y1,x2,y2,score,label in
                        detect(session(path),cv2.imread(fixture.name))]
            assert actual and len(actual) == len(expected)
            for (actual_label, actual_score, actual_box), (label, score, box) in zip(actual,expected):
                assert actual_label == label
                assert actual_score == pytest.approx(score, abs=0.009)
                assert actual_box == pytest.approx(box, abs=.006)
