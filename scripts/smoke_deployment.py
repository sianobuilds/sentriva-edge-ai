#!/usr/bin/env python3
"""Exercise a deployed HTTP portal, C++ event generation, and stored snapshot."""
import argparse
import json
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def smoke(base, public_replay=False):
    cookie = None

    def request(path, data=None, byte_range=None):
        nonlocal cookie
        headers = {"Cookie": cookie} if cookie else {}
        if byte_range:
            headers["Range"] = byte_range
        body = None
        if data is not None:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
        with urlopen(Request(base + path, data=body, headers=headers), timeout=8) as response:
            if byte_range and response.status != 206:
                raise RuntimeError("Server did not honor the media byte range")
            if response.headers.get("Set-Cookie"):
                cookie = response.headers["Set-Cookie"].split(";", 1)[0]
            raw = response.read()
            if response.headers.get_content_type() == "application/json":
                return json.loads(raw)
            return raw

    for attempt in range(30):
        try:
            health = request("/api/health")
            break
        except URLError:
            if attempt == 29:
                raise
            time.sleep(1)
    assert health["engine_available"], health
    assert b"SENTRIVA" in request("/")
    if public_replay:
        assert health["replay_available"] and not health["model_available"], health
        report = request("/api/model-reports/metrics.json")
        assert report["images"] > 0 and all("cases" not in model for model in report["models"].values())
        assert request("/api/videos/logistics/replay-media", byte_range="bytes=0-15")[:4] == b"\x1a\x45\xdf\xa3"
        try:
            request("/api/inference/start", {"source_id": "logistics", "mode": "LIVE INFERENCE"})
        except HTTPError as error:
            if error.code != 403:
                raise
        else:
            raise RuntimeError("Public replay server allowed live inference")
        replay_mode = "RECORDED INFERENCE REPLAY"
        replay = request("/api/inference/start", {"source_id": "logistics", "mode": replay_mode})
        assert replay["mode"] == replay_mode and replay["state"] == "running", replay
        request("/api/inference/stop", {})
        print("SENTRIVA public replay, WebM byte range, and aggregate metrics verified")
    run = request("/api/demo/start", {"scenario_id": "overspeed"})
    try:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            matching = request("/api/events?event_type=FORKLIFT_OVERSPEED")
            event = next((item for item in matching if item["run_id"] == run["run_id"]), None)
            if event:
                assert event["test_data"] and event["details"]["kmh"] > event["details"]["limit"], event
                assert request(event["snapshot_path"]).startswith(b"\xff\xd8")
                print("SENTRIVA HTTP, C++ overspeed, SQLite event and JPEG snapshot verified")
                return
            time.sleep(.3)
        raise RuntimeError("No overspeed event was persisted for the smoke test")
    finally:
        request("/api/demo/reset", {})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--public-replay", action="store_true")
    args = parser.parse_args()
    smoke(args.url.rstrip("/"), args.public_replay)
