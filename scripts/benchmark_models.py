#!/usr/bin/env python3
"""Time actual CPU ORT calls with decoded dataset images, each model in a fresh process."""
import argparse
import json
import os
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

from download_datasets import ROOT, write_json
sys.path.insert(0, str(ROOT))
import cv2
import numpy as np
import onnxruntime as ort
import psutil
from ai.inference import letterbox, session


def measure(model_id, samples, warmup, threads, folder):
    cv2.setNumThreads(1)
    registry = json.loads((ROOT / "models/registry/local.json").read_text())
    path = ROOT / registry[model_id]
    runtime = session(path, threads)
    spec = runtime.get_inputs()[0]
    rows = json.loads((ROOT / "data/processed/test/manifest.json").read_text())
    rows = rows[:samples]
    if not rows:
        raise RuntimeError("Empty test manifest")
    for i in range(warmup):
        image = cv2.imread(str(ROOT / rows[i % len(rows)]["image"]))
        array, _ = letterbox(image, spec.shape[2])
        runtime.run(None, {spec.name: array})
    delays, rss, resolutions = [], [], set()
    process = psutil.Process()
    for row in rows:
        image = cv2.imread(str(ROOT / row["image"]))
        resolutions.add(f"{image.shape[1]}x{image.shape[0]}")
        array, _ = letterbox(image, spec.shape[2])
        start = time.perf_counter_ns()
        runtime.run(None, {spec.name: array})
        delays.append((time.perf_counter_ns() - start) / 1e6)
        rss.append(process.memory_info().rss)
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    peak *= 1 if platform.system() == "Darwin" else 1024
    seconds = time.time()
    metrics = {"id": f"{model_id}-{time.time_ns()}", "model": model_id, "size_bytes": path.stat().st_size,
               "mean_ms": float(np.mean(delays)), "p50_ms": float(np.percentile(delays, 50)),
               "p95_ms": float(np.percentile(delays, 95)), "inference_fps": 1000 / float(np.mean(delays)),
               "peak_rss_bytes": peak, "samples": len(delays), "warmup": warmup, "input": spec.shape,
               "source_resolutions": sorted(resolutions), "os": platform.platform(), "arch": platform.machine(),
               "cpu_name": platform.processor(), "logical_cpus": os.cpu_count(), "threads": threads,
               "runtime": f"ONNX Runtime {ort.__version__} CPUExecutionProvider", "timestamp": seconds,
               "latency_ms": delays, "rss_bytes": rss, "dataset": registry["dataset"], "epoch": registry["epoch"],
               "scope": "Python reference, inference graph only; fresh process peak RSS"}
    write_json(folder / f"benchmark_{model_id}.json", metrics)
    write_json(folder / f'{metrics["id"]}.json', metrics)
    print(json.dumps({key: value for key, value in metrics.items() if key not in {"rss_bytes", "latency_ms", "source_resolutions"}}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=("fp32", "int8"))
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--warmup", type=int, default=12)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "reports/benchmarks")
    args = parser.parse_args()
    if not (1 <= args.samples <= 1000 and 0 <= args.warmup <= 1000 and 1 <= args.threads <= 8):
        parser.error("Invalid measurement bounds")
    if args.model:
        measure(args.model, args.samples, args.warmup, args.threads, args.output_dir)
    else:
        models = json.loads((ROOT / "models/registry/local.json").read_text())
        for model in ("fp32", "int8"):
            if model in models:
                subprocess.run([sys.executable, __file__, "--model", model, "--samples", str(args.samples),
                                "--warmup", str(args.warmup), "--threads", str(args.threads),
                                "--output-dir", str(args.output_dir)], check=True)
