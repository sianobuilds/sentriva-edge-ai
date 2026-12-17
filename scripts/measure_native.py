#!/usr/bin/env python3
"""Measure the camera-target reference process, separate from the Python benchmark."""
from collections import Counter
import json
import os
import platform
import shutil
import statistics
import subprocess
import tempfile
import time

import psutil

from download_datasets import ROOT, write_json


def run(model_id, path):
    decoder = os.environ.get("SENTRIVA_ENGINE", str(ROOT / "build/sentriva-engine"))
    config_dir = ROOT / ".cache"
    config_dir.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=config_dir, suffix=".json") as config, \
         tempfile.TemporaryFile(mode="w+", dir=config_dir) as output:
        config.write("{}")
        config.flush()
        start = time.monotonic()
        child = subprocess.Popen([decoder, "--config", config.name, "--input", str(ROOT / "demo/videos/logistics.mp4"),
                                  "--model", str(path), "--no-jpeg", "--no-pace"], stdout=output)
        process = psutil.Process(child.pid)
        rss = []
        try:
            while child.poll() is None:
                try:
                    rss.append(process.memory_info().rss)
                except psutil.NoSuchProcess:
                    break
                time.sleep(.025)
        finally:
            if child.poll() is None:
                child.terminate()
            code = child.wait()
        elapsed = time.monotonic() - start
        output.seek(0)
        records = [json.loads(row) for row in output]
    if code or not records or records[-1]["kind"] != "end" or not rss:
        raise RuntimeError("Native measurement failed")
    frames = [item for item in records if item["kind"] == "frame"]
    scores = [frame["inference_ms"] for frame in frames]
    identities = {key: sorted({track["track_id"] for frame in frames for track in frame["tracks"]
                               if track["class_name"] == key}) for key in ("Person", "Forklift")}
    counts = Counter(item["class_name"] for frame in frames for item in frame["detections"])
    return {"model": model_id, "peak_sampled_rss_bytes": max(rss),
            "sampled_interval_seconds": .025, "elapsed_seconds": elapsed,
            "frames": len(frames), "wall_processing_fps": len(frames) / elapsed,
            "end_to_end_detection_mean_ms": statistics.mean(scores), "frame_detections": dict(counts),
            "tracks": {key: len(ids) for key, ids in identities.items()}, "fps": frames[0]["video_fps"],
            "source_resolution": [frames[0]["width"], frames[0]["height"]], "last": records[-1]["timestamp"],
            "skipped": records[-1]["dropped_frames"], "timestamp_source": frames[0]["timestamp_source"],
            "thread_count": 2, "output_scope": "Native FFmpeg decode + ORT + tracker and rules; JPEG disabled"}


if __name__ == "__main__":
    registry = json.loads((ROOT / "models/registry/local.json").read_text())
    runs = [run(key, ROOT / registry[key]) for key in ("fp32", "int8")]
    runtime_libs = [ROOT / folder for folder in (".cache/native/lib", ".cache/onnx/lib", ".cache/ffmpeg/lib")]
    binaries = {item.resolve() for folder in runtime_libs for item in folder.glob("*.dylib") if item.is_file()}
    candidates = [ROOT / "build/sentriva-engine", *(ROOT / registry[key] for key in ("fp32", "int8")), *binaries]
    report = {"os": platform.platform(), "machine": platform.machine(), "runs": runs,
              "reference_shared_libraries_and_both_models_bytes": sum(path.stat().st_size for path in candidates),
              "storage_scope": "All locally installed OpenCV, FFmpeg and ORT dylibs, executable and both models; excludes debug symbols and web stack",
              "disk_free_bytes": shutil.disk_usage(ROOT).free}
    write_json(ROOT / "reports/benchmarks/native_cpu.json", report)
    print(json.dumps(report, indent=2))
