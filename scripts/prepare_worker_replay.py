#!/usr/bin/env python3
"""Stage a redacted DVIDS derivative and selected native detections for Workers Assets."""
import json
import os
from pathlib import Path
import shutil
import subprocess

import cv2
from imageio_ffmpeg import get_ffmpeg_exe

from download_datasets import sha256
from download_demo import PAGE, SHA
from replay_redaction import render
from prepare_replay_analytics import export as export_analytics

ROOT = Path(__file__).resolve().parents[1]
VIDEO = ROOT / "demo/videos"
DESTINATION = ROOT / "deployment/cloudflare/site/replay"
ANNOTATIONS = ROOT / "deployment/cloudflare/logistics-redactions.json"
TRACK_KEYS = ("track_id", "class_id", "class_name", "bbox", "image_position", "trail", "confidence",
              "stability", "tracking_status")


def stage():
    source = VIDEO / "logistics.mp4"
    meta = json.loads((VIDEO / "logistics-replay.meta.json").read_text())
    if sha256(source) != SHA or meta["source_sha256"] != SHA or meta["source"] != PAGE or meta["model_id"] != "fp32":
        raise SystemExit("Published replay requires the approved DVIDS source and its native inference trace")
    frames = []
    with (VIDEO / "logistics-replay.jsonl").open() as trace:
        for line in trace:
            item = json.loads(line)
            if item["kind"] != "frame":
                continue
            frame = {name: item[name] for name in ("frame_index", "timestamp", "width", "height", "timestamp_source")}
            frame["tracks"] = [{name: track[name] for name in TRACK_KEYS} for track in item["tracks"]]
            frames.append(frame)
    if len(frames) != meta["frames"] or {track["class_id"] for frame in frames for track in frame["tracks"]} != {0, 1}:
        raise SystemExit("Replay trace is incomplete or does not contain both foreground classes")

    DESTINATION.mkdir(parents=True, exist_ok=True)
    clip = DESTINATION / "clip.webm"
    candidate = DESTINATION / "clip.tmp.webm"
    ffmpeg = get_ffmpeg_exe()
    try:
        reviewed = os.environ.get("SENTRIVA_REVIEWED_REPLAY")
        if reviewed:
            media = Path(reviewed)
            if sha256(media) != "eb7d9398469e053860d88a207265fcd0abb3473e8d9e6f6882221173587aa5f8":
                raise SystemExit("Reviewed replay digest differs from the deployed privacy-checked asset")
            shutil.copyfile(media, candidate)
            width, height, rate, count = 1920, 1080, "60000/1001", 1464
        else:
            width, height, rate, count = render(ffmpeg, source, candidate, ANNOTATIONS, SHA, frames)
        if candidate.stat().st_size > 25 * 1024 * 1024:
            raise SystemExit("Redacted WebM exceeds the Workers asset limit")
        candidate.replace(clip)
    finally:
        candidate.unlink(missing_ok=True)
    subprocess.run([ffmpeg, "-nostdin", "-loglevel", "error", "-y", "-i", str(clip), "-frames:v", "1",
                    str(DESTINATION / "poster.jpg")], check=True)
    sample_frames = [frame for frame in frames if frame["timestamp"] >= 1 and
                     {track["class_id"] for track in frame["tracks"]} == {0, 1}]
    if not sample_frames:
        raise SystemExit("No frame with both recorded classes is available for the detection sample")
    sample = max(sample_frames, key=lambda frame: min(track["confidence"] for track in frame["tracks"]))
    capture = cv2.VideoCapture(str(clip))
    capture.set(cv2.CAP_PROP_POS_MSEC, sample["timestamp"] * 1000)
    ok, image = capture.read()
    decoded_time = capture.get(cv2.CAP_PROP_POS_MSEC) / 1000
    capture.release()
    if not ok or image.shape[:2] != (1080, 1920) or abs(decoded_time - sample["timestamp"]) > .12:
        raise SystemExit("Could not decode an aligned, full-resolution privacy-processed detection sample")
    for track in sample["tracks"]:
        x, y, w, h = track["bbox"]
        x1, y1 = round(x * 1920), round(y * 1080)
        x2, y2 = round((x + w) * 1920), round((y + h) * 1080)
        color = (238, 219, 64) if track["class_id"] == 0 else (103, 194, 255)
        cv2.rectangle(image, (x1, y1), (x2, y2), color, 3)
        label = f'{track["class_name"]} #{track["track_id"]} {track["confidence"]:.1%}'
        cv2.rectangle(image, (x1, max(0, y1 - 34)), (x1 + 360, y1), color, -1)
        cv2.putText(image, label, (x1 + 8, max(24, y1 - 10)), cv2.FONT_HERSHEY_SIMPLEX, .75, (8, 16, 24), 2, cv2.LINE_AA)
    cv2.rectangle(image, (12, 1016), (1020, 1070), (8, 16, 24), -1)
    cv2.putText(image, f'FP32 recorded detection | {sample["timestamp"]:.3f} s | 1920 x 1080',
                (24, 1054), cv2.FONT_HERSHEY_SIMPLEX, .9, (238, 244, 248), 2, cv2.LINE_AA)
    if not cv2.imwrite(str(DESTINATION / "detection-sample.jpg"), image, [cv2.IMWRITE_JPEG_QUALITY, 93]):
        raise SystemExit("Could not write the detection sample")
    (DESTINATION / "tracks.json").write_text(json.dumps({"model": meta["version"], "frames": frames}, separators=(",", ":")))

    reports = ROOT / "reports"
    shutil.copyfile(reports / "evaluation/release_metrics.json", DESTINATION / "metrics.json")
    shutil.copyfile(reports / "quantization/quantization_report.json", DESTINATION / "quantization.json")
    for model in ("fp32", "int8"):
        shutil.copyfile(reports / f"benchmarks/release/benchmark_{model}.json", DESTINATION / f"benchmark-{model}.json")
    shutil.copyfile(ROOT / "deployment/cloudflare/replay-headers", DESTINATION.parent / "_headers")
    export_analytics(DESTINATION)
    print(f"Workers replay includes {len(frames)} inference frames and a {clip.stat().st_size:,}-byte redacted WebM "
          f"({width}x{height}, {count} frames at {rate} FPS)")


if __name__ == "__main__":
    stage()
