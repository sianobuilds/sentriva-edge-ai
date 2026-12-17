#!/usr/bin/env python3
"""Stage approved replay assets and aggregate measurements for the public image."""
import json
from pathlib import Path
import shutil

from download_datasets import sha256
from download_demo import PAGE, SHA

ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / "deployment/demo-bundle"
VIDEO = Path("demo/videos")
EVALUATION = Path("reports/evaluation")
REPORT = EVALUATION / "release_metrics.json"
FILES = [*(VIDEO / f"logistics{suffix}" for suffix in (
    ".mp4", ".webm", "-poster.jpg", "-replay.jsonl", "-replay.meta.json")),
    Path("models/registry/local.json"), REPORT,
    Path("reports/benchmarks/benchmark_fp32.json"), Path("reports/benchmarks/benchmark_int8.json"),
    Path("reports/quantization/quantization_report.json")]


def prepare():
    source_report = ROOT / EVALUATION / "metrics.json"
    if source_report.is_file():
        report = json.loads(source_report.read_text())
        for model in report["models"].values():
            model.pop("cases", None)
        (ROOT / REPORT).write_text(json.dumps(report, indent=2) + "\n")

    paths = {file: ROOT / file for file in FILES}
    for path in paths.values():
        if not path.is_file():
            raise SystemExit(f"Required release asset missing: {path.relative_to(ROOT)}")
    meta = json.loads(paths[VIDEO / "logistics-replay.meta.json"].read_text())
    if (meta.get("source") != PAGE or meta.get("source_sha256") != SHA or
            meta.get("mode") != "RECORDED INFERENCE REPLAY" or sha256(paths[VIDEO / "logistics.mp4"]) != SHA):
        raise SystemExit("Replay provenance or source checksum does not match the approved DVIDS sample")
    with paths[VIDEO / "logistics-replay.jsonl"].open() as trace:
        frames = sum(json.loads(row).get("kind") == "frame" for row in trace)
    if frames == 0 or frames != meta["frames"]:
        raise SystemExit("Replay frame count differs from its manifest")
    existing = {path.relative_to(DESTINATION) for path in DESTINATION.rglob("*") if not path.is_dir() or path.is_symlink()}
    if any((DESTINATION / file).is_symlink() for file in existing) or existing - set(FILES) - {Path("release-sha256.txt")}:
        raise SystemExit("Release staging contains files outside the allowlist or symbolic links")
    if DESTINATION.is_symlink():
        raise SystemExit("Release staging must be a regular directory")
    for relative, source in paths.items():
        target = DESTINATION / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    (DESTINATION / "release-sha256.txt").write_text("".join(
        f"{sha256(DESTINATION / file)}  {file.as_posix()}\n" for file in sorted(FILES)))
    print(f"Staged {len(FILES)} assets with {frames} recorded inference frames in deployment/demo-bundle")


if __name__ == "__main__":
    prepare()
