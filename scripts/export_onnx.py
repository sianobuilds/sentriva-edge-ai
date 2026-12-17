#!/usr/bin/env python3
"""Export and validate a fixed-size SSD detector without runtime NMS operators."""
import argparse
import sys

from download_datasets import ROOT, write_json
sys.path.insert(0, str(ROOT))
import numpy as np
import onnx
import onnxruntime as ort
import torch
from ai.training.model import ExportDetector, SIZE, make_model

FP32 = ROOT / "models/fp32/sentriva-ssdlite.onnx"
INT8 = ROOT / "models/int8/sentriva-ssdlite-qdq.onnx"
REGISTRY = ROOT / "models/registry/local.json"


def export(checkpoint, output, registry_path=REGISTRY):
    torch.set_num_threads(2)
    saved = torch.load(checkpoint, map_location="cpu", weights_only=True)
    model = make_model()
    model.load_state_dict(saved["model"])
    detector = ExportDetector(model).eval()
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = output.with_suffix(".tmp.onnx")
    sample = torch.rand(1, 3, SIZE, SIZE)
    torch.onnx.export(detector, sample, str(temp), input_names=["images"], output_names=["proposals"],
                      opset_version=17, do_constant_folding=True)
    graph = onnx.load(temp)
    metadata = {"architecture": "SSDLite MobileNetV3 Large", "classes": "Person,Forklift",
                "input_layout": "RGB NCHW 0..1, letterbox RGB 114", "output_layout": "x1,y1,x2,y2,person,forklift",
                "dataset": saved["dataset"], "checkpoint_epoch": str(saved["epoch"])}
    for key, value in metadata.items():
        graph.metadata_props.add(key=key, value=value)
    onnx.checker.check_model(graph, full_check=True)
    onnx.save(graph, temp)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(temp), options, providers=["CPUExecutionProvider"])
    output_ort = session.run(None, {"images": sample.numpy()})[0]
    with torch.no_grad():
        output_torch = detector(sample).numpy()
    np.testing.assert_allclose(output_ort[:, :4], output_torch[:, :4], rtol=1e-4, atol=2e-3)
    np.testing.assert_allclose(output_ort[:, 4:], output_torch[:, 4:], rtol=1e-4, atol=2e-5)
    temp.replace(output)
    write_json(registry_path, {"architecture": metadata["architecture"], "classes": ["Person", "Forklift"],
               "input": [SIZE, SIZE], "parameters": saved["parameters"], "dataset": saved["dataset"],
               "epoch": saved["epoch"], "training_status": "QUICK_TRAINED" if saved["quick"] else "TRAINED",
               "public_artifact_cleared": False, "fp32": str(output.relative_to(ROOT)),
               "checkpoint": str(checkpoint.relative_to(ROOT))})
    print(f"{output.relative_to(ROOT)}: {output.stat().st_size:,} bytes, PyTorch/ORT parity verified")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=type(ROOT), default=ROOT / "models/checkpoints/best.pth")
    parser.add_argument("--output", type=type(ROOT), default=FP32)
    parser.add_argument("--registry", type=type(ROOT), default=REGISTRY)
    args = parser.parse_args()
    export(args.checkpoint.resolve(), args.output.resolve(), args.registry.resolve())
