#!/usr/bin/env python3
"""Export tracked inputs and native references used to test the browser analytics port."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

from download_datasets import sha256
from download_demo import SHA

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache/analytics-replay"
ENGINE = ROOT / "build/sentriva-engine"
VIDEO = ROOT / "demo/videos/logistics.mp4"
MODEL = ROOT / "models/int8/sentriva-ssdlite-qdq.onnx"
TRACK_KEYS = ("track_id", "class_id", "class_name", "bbox", "image_position", "image_velocity", "trail",
              "confidence", "stability", "tracking_status")
FRAME_KEYS = ("frame_index", "timestamp", "width", "height", "timestamp_source")


def write(path, payload):
    path.write_text(json.dumps(payload, separators=(",", ":")) + "\n")


def read_rows(path):
    with path.open() as content:
        return [json.loads(line) for line in content]


def input_frames(rows):
    frames = [{**{key: row[key] for key in FRAME_KEYS},
               "tracks": [{key: track[key] for key in TRACK_KEYS} for track in row["tracks"]]}
              for row in rows if row["kind"] == "frame"]
    if not frames:
        raise ValueError("Native output contains no tracked input frames")
    return frames


def run(config, *args):
    key = hashlib.sha256((json.dumps(config, sort_keys=True) + sha256(ENGINE) + " ".join(args)
                          + (sha256(MODEL) + SHA if "--model" in args else "")).encode()).hexdigest()
    target = CACHE / f"{key}.jsonl"
    if not target.exists():
        settings = target.with_suffix(".config.json")
        candidate = target.with_suffix(".tmp")
        write(settings, config)
        with candidate.open("w") as output:
            subprocess.run([str(ENGINE), "--config", str(settings), "--no-jpeg", "--no-pace", *args],
                           stdout=output, check=True)
        candidate.replace(target)
    return read_rows(target)


def export(destination):
    if sha256(VIDEO) != SHA:
        raise ValueError("Tracked inputs require the approved DVIDS source")
    sys.path.insert(0, str(ROOT))
    from backend.schemas.config import Configuration
    from backend.services.assets import preset

    CACHE.mkdir(parents=True, exist_ok=True)
    registry = json.loads((ROOT / "models/registry/local.json").read_text())
    real_rows = {"fp32": read_rows(ROOT / "demo/videos/logistics-replay.jsonl"),
                 "int8": run({}, "--input", str(VIDEO), "--model", str(MODEL))}
    duration = 24.4244
    sources = []
    for model, rows in real_rows.items():
        version = f'ssdlite-{registry["dataset"]}-e{registry["epoch"]}-{model}'
        frames = input_frames(rows)
        if len(frames) != 244 or any(
                abs(frame["timestamp"] - frame["frame_index"] * 1001 / 60000) > .0001 or
                (frame["width"], frame["height"]) != (1920, 1080) for frame in frames):
            raise ValueError(f"{model} frame timeline differs from the approved replay video")
        sources.append({"id": model, "model": version, "duration": duration, "synthetic": False, "file": f"tracks-{model}.json"})
        if destination:
            write(destination / f"tracks-{model}.json", {"frames": frames,
                  "nativeEvents": [event for row in rows for event in row.get("events", [])]})

    cases = []
    for name in ("normal", "collision", "pedestrian", "forklift", "loading", "overspeed"):
        config = preset(name, Configuration())
        rows = run(config, "--scenario", name)
        frames = input_frames(rows)
        events = [event for row in rows for event in row.get("events", [])]
        source = {"id": name, "duration": frames[-1]["timestamp"], "synthetic": True, "config": config,
                  "file": f"scenario-{name}.json"}
        sources.append(source)
        if destination:
            write(destination / source["file"], {"frames": frames, "nativeEvents": events})
        cases.append({"source": name, "config": config, "frames": frames,
                      "synthetic": True,
                      "native": [{k: row[k] for k in ("pairs", "speed", "active_events", "calibration")}
                                 for row in rows if row["kind"] == "frame"], "events": events})
    int8_rows = real_rows["int8"]
    frames = input_frames(int8_rows)
    native_config = json.loads(json.dumps(Configuration().model_dump(mode="json")))
    cases.append({"source": "int8-recorded-video", "config": native_config, "frames": frames,
                  "synthetic": False,
                  "native": [{k: row[k] for k in ("pairs", "speed", "active_events", "calibration")}
                             for row in int8_rows if row["kind"] == "frame"],
                  "events": [event for row in int8_rows for event in row.get("events", [])]})
    write(CACHE / "native-reference.json", cases)
    if destination:
        manifests = ROOT / "data/processed"
        splits = {}
        for split in ("train", "validation", "test"):
            rows = json.loads((manifests / split / "manifest.json").read_text())
            splits[split] = {"images": len(rows), "Person": sum(box[-1] == 0 for row in rows for box in row["boxes"]),
                             "Forklift": sum(box[-1] == 1 for row in rows for box in row["boxes"])}
        training = json.loads((ROOT / "reports/training/training.json").read_text())
        quantization = json.loads((ROOT / "reports/quantization/quantization_report.json").read_text())
        write(destination / "analytics.json", {"sources": sources, "splits": splits,
              "training": {key: training[key] for key in ("device", "epochs", "training_images", "validation_images", "batch", "seed")},
              "registry": {key: registry[key] for key in ("architecture", "input", "parameters", "classes", "dataset", "epoch", "training_status")},
              "quantization": quantization})


if __name__ == "__main__":
    export(Path(sys.argv[1]) if len(sys.argv) > 1 else None)
