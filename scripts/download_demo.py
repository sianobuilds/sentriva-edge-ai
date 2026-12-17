#!/usr/bin/env python3
"""Acquire the reviewed DVIDS sample and create a poster and native inference replay."""
import argparse
import os
import subprocess
import tempfile

from download_datasets import ROOT, download, write_json
import json

VIDEO = ROOT / "demo/videos/logistics.mp4"
URL = "https://d34w7g4gy10iej.cloudfront.net/video/2412/DOD_110727079/DOD_110727079.mp4"
SHA = "9563a61c8b9bbf07177babfded87a52c714199fe4df99b6394892259dc6f4aa6"
PAGE = "https://www.dvidshub.net/video/946396/logistics-forklift-operations"


def acquire(replay=False):
    from imageio_ffmpeg import get_ffmpeg_exe
    download(URL, VIDEO, SHA)
    subprocess.run([get_ffmpeg_exe(), "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-ss", "2",
                    "-i", str(VIDEO), "-frames:v", "1", "-vf", "scale=1280:-2",
                    str(VIDEO.with_name("logistics-poster.jpg"))], check=True)
    browser_video = VIDEO.with_suffix(".webm")
    if not browser_video.is_file():
        candidate = browser_video.with_suffix(".tmp.webm")
        subprocess.run([get_ffmpeg_exe(), "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
                        "-i", str(VIDEO), "-map", "0:v:0", "-an", "-vf", "scale=1280:-2",
                        "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "31", "-cpu-used", "5",
                        "-deadline", "good", "-row-mt", "1", "-threads", "4", "-fps_mode", "passthrough",
                        str(candidate)], check=True)
        candidate.replace(browser_video)
    if not replay:
        return
    registry = json.loads((ROOT / "models/registry/local.json").read_text())
    engine = os.getenv("SENTRIVA_ENGINE", str(ROOT / "build/sentriva-engine"))
    target = VIDEO.with_name("logistics-replay.jsonl")
    temporary = target.with_suffix(".tmp")
    with tempfile.NamedTemporaryFile(mode="w", dir=VIDEO.parent, suffix=".json") as config, temporary.open("w") as trace:
        config.write("{}")
        config.flush()
        subprocess.run([engine, "--config", config.name, "--input", str(VIDEO), "--model",
                        str(ROOT / registry["fp32"]), "--no-jpeg", "--no-pace"], stdout=trace, check=True)
    with temporary.open() as trace:
        data = [json.loads(line) for line in trace]
    frames = [line for line in data if line["kind"] == "frame"]
    if not frames or not any(frame["detections"] for frame in frames):
        raise RuntimeError("No real inference output was recorded")
    temporary.replace(target)
    write_json(VIDEO.with_name("logistics-replay.meta.json"),
               {"version": f'ssdlite-{registry["dataset"]}-e{registry["epoch"]}-fp32',
                "model_id": "fp32", "mode": "RECORDED INFERENCE REPLAY", "source": PAGE,
                "source_sha256": SHA, "frames": len(frames), "last_media_timestamp": frames[-1]["timestamp"]})
    print(f"Recorded {len(frames)} actual CPU inference frames from {VIDEO.name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replay", action="store_true")
    acquire(parser.parse_args().replay)
