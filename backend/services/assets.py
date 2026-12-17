import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STATE = Path(os.environ.get("SENTRIVA_STATE", ROOT / "runtime")).resolve()
BENCHMARK_DIR = Path(os.environ.get("SENTRIVA_BENCHMARK_DIR", ROOT / "reports/benchmarks")).resolve()
ENGINE = Path(os.environ.get("SENTRIVA_ENGINE", ROOT / "build/sentriva-engine")).resolve()
PUBLIC = os.getenv("SENTRIVA_PUBLIC") == "1"
SAMPLE = ROOT / "demo/videos/logistics.mp4"
SOURCE_LINK = "https://www.dvidshub.net/video/946396/logistics-forklift-operations"
SOURCE_NOTICE = "The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement."
SCENARIOS = json.loads((ROOT / "demo/scenarios/scenarios.json").read_text())


def read_json(path, fallback=None):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return fallback


def models(include_uninstalled=False):
    registry = read_json(ROOT / "models/registry/local.json", {})
    out = []
    for name in ("fp32", "int8"):
        if name not in registry:
            continue
        path = ROOT / registry[name]
        installed = path.is_file()
        if not installed and not include_uninstalled:
            continue
        recorded = read_json(BENCHMARK_DIR / f"benchmark_{name}.json", {})
        size = path.stat().st_size if installed else recorded.get("size_bytes")
        out.append({"id": name, "architecture": registry["architecture"], "input": registry["input"],
                    "parameters": registry["parameters"], "class_count": len(registry["classes"]),
                    "classes": registry["classes"], "format": "ONNX", "quantization": "INT8 QDQ" if name == "int8" else "FP32",
                    "size_bytes": size, "installed": installed, "dataset": registry["dataset"], "epoch": registry["epoch"],
                    "training_status": registry["training_status"],
                    "version": f'ssdlite-{registry["dataset"]}-e{registry["epoch"]}-{name}',
                    "public_artifact_cleared": registry["public_artifact_cleared"]})
    return out


def model_path(model_id):
    registry = read_json(ROOT / "models/registry/local.json", {})
    return ROOT / registry[model_id]


def sample_video():
    return {"id": "logistics", "name": "USACE Logistics Forklift Operations", "kind": "RECORDED_VIDEO",
            "available": SAMPLE.is_file(), "live_available": not PUBLIC or any(item["public_artifact_cleared"] for item in models()), "url": "/api/videos/logistics/content", "duration": 24.4244,
            "replay_url": "/api/videos/logistics/replay-media" if SAMPLE.with_suffix(".webm").is_file() else None,
            "source": SOURCE_LINK, "usage_notice": SOURCE_NOTICE, "credit": "Amanda Rae Moreno / USACE Logistics Activity / DVIDS",
            "license": "U.S. public domain. DVIDS public use notice applies.",
            "replay_available": (ROOT / "demo/videos/logistics-replay.jsonl").is_file()}


def preset(scenario, config):
    profiles = {
        "pedestrian": ("PEDESTRIAN_ZONE", "#24B8D3", [[.38,.25],[.72,.25],[.72,.43],[.38,.43]]),
        "forklift": ("FORKLIFT_ZONE", "#E9A83C", [[.36,.55],[.8,.55],[.8,.75],[.36,.75]]),
        "loading": ("LOADING_ZONE", "#AF96F4", [[.39,.45],[.72,.45],[.72,.71],[.39,.71]]),
    }
    data = config.model_dump(mode="json")
    data.update(source_scope=f"scenario-{scenario}", calibration=[{"image": p, "world": [p[0] * 12, p[1] * 7]} for p in
                             [[0,0],[1,0],[1,1],[0,1]]], zones=[], lines=[], forklift_anchor=[.5,1.])
    if scenario in profiles:
        kind, color, vertices = profiles[scenario]
        data["zones"] = [{"id": "demo-zone", "name": kind, "type": kind, "color": color,
                          "vertices": vertices, "enabled": True}]
    if scenario == "overspeed":
        data["lines"] = [{"id": "demo-lines", "name": "Demo A/B", "a": [[.32,.57],[.32,.85]],
                         "b": [[.57,.57],[.57,.85]], "distance": 3, "limit": 4, "verified": True}]
    return data
