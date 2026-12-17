#!/usr/bin/env python3
"""Stage a redacted DVIDS derivative and selected native detections for Workers Assets."""
import json
from pathlib import Path
import shutil
import subprocess

from imageio_ffmpeg import get_ffmpeg_exe

from download_datasets import sha256
from download_demo import PAGE, SHA

ROOT = Path(__file__).resolve().parents[1]
VIDEO = ROOT / "demo/videos"
DESTINATION = ROOT / "deployment/cloudflare/site/replay"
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
    subprocess.run([ffmpeg, "-nostdin", "-loglevel", "error", "-y", "-i", str(source), "-map", "0:v:0", "-an",
                    "-map_metadata", "-1", "-map_chapters", "-1", "-vf",
                    "scale=64:36:flags=area,scale=960:540:flags=neighbor,setsar=1",
                    "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "33", "-cpu-used", "5", "-row-mt", "1",
                    "-threads", "4", "-fps_mode", "passthrough", str(candidate)], check=True)
    if candidate.stat().st_size > 25 * 1024 * 1024:
        raise SystemExit("Redacted WebM exceeds the Workers asset limit")
    candidate.replace(clip)
    subprocess.run([ffmpeg, "-nostdin", "-loglevel", "error", "-y", "-i", str(clip), "-frames:v", "1",
                    str(DESTINATION / "poster.jpg")], check=True)
    (DESTINATION / "tracks.json").write_text(json.dumps({"model": meta["version"], "frames": frames}, separators=(",", ":")))

    reports = ROOT / "reports"
    shutil.copyfile(reports / "evaluation/release_metrics.json", DESTINATION / "metrics.json")
    for model in ("fp32", "int8"):
        shutil.copyfile(reports / f"benchmarks/release/benchmark_{model}.json", DESTINATION / f"benchmark-{model}.json")
    shutil.copyfile(ROOT / "deployment/cloudflare/replay-headers", DESTINATION.parent / "_headers")
    print(f"Workers replay includes {len(frames)} recorded frames and a {clip.stat().st_size:,}-byte redacted WebM")


if __name__ == "__main__":
    stage()
