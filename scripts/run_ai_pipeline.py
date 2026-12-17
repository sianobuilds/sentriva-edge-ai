#!/usr/bin/env python3
"""Acquire, train, export, measure and record a native-engine demo."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

from download_datasets import ROOT


def run(script, *args):
    print(f"Running {script} {' '.join(args)}", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / script), *args], cwd=ROOT, check=True,
                   env={**os.environ, "NO_ALBUMENTATIONS_UPDATE": "1", "PYTORCH_ENABLE_MPS_FALLBACK": "1"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--quick", action="store_true")
    modes.add_argument("--full", action="store_true")
    modes.add_argument("--benchmark-only", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--epochs", type=int)
    args = parser.parse_args()
    if args.benchmark_only:
        run("benchmark_models.py")
        if (ROOT / "data/processed/test/manifest.json").is_file():
            run("evaluate_model.py")
        raise SystemExit()
    last_report = ROOT / "reports/training/training.json"
    metadata = json.loads(last_report.read_text()) if args.resume and last_report.is_file() else {}
    full = args.full or (args.resume and not args.quick and metadata.get("quick") is False)
    dataset_root = ROOT / "data/processed"
    existing = json.loads((dataset_root / "dataset.json").read_text()) if (dataset_root / "dataset.json").is_file() else {}
    sources = {name for split in existing.get("splits", {}).values() for name in split["source_images"]}
    complete = bool(existing) and full == ("nvidia-smartspaces-2026" in sources)
    if not args.resume or not complete:
        run("download_datasets.py")
        if full:
            run("download_smartspaces.py")
        selection = () if full else ("--source", "traore-forklift-v1", "--source", "construction-ppe-2026")
        run("prepare_dataset.py", *selection)
        run("verify_datasets.py")
    checkpoint = ROOT / "models/checkpoints/last.pth"
    train = [] if full else ["--quick"]
    if args.resume and checkpoint.is_file() and complete:
        train.append("--resume")
    if args.epochs is not None:
        train.extend(["--epochs", str(args.epochs)])
    run("train_model.py", *train)
    run("export_onnx.py")
    run("quantize_int8.py")
    run("evaluate_model.py", "--split", "validation")
    run("evaluate_model.py", "--split", "test")
    run("benchmark_models.py")
    binary = Path(os.environ.get("SENTRIVA_ENGINE", ROOT / "build/sentriva-engine"))
    run("download_demo.py", *(("--replay",) if binary.is_file() else ()))
    if not binary.is_file():
        raise SystemExit("Training and benchmarking succeeded; native replay verification requires a built engine")
