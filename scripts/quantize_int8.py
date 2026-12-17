#!/usr/bin/env python3
"""Calibrate an ONNX static QDQ graph with training-only images and verify CPU execution."""
import argparse
from collections import Counter
import json
import sys
import warnings

from download_datasets import ROOT, write_json
sys.path.insert(0, str(ROOT))
import cv2
import numpy as np
import onnx
from onnxruntime.quantization import CalibrationDataReader, QuantFormat, QuantType, quantize_static
from onnxruntime.quantization.shape_inference import quant_pre_process

from ai.inference import letterbox, session

FP32 = ROOT / "models/fp32/sentriva-ssdlite.onnx"
INT8 = ROOT / "models/int8/sentriva-ssdlite-qdq.onnx"
REGISTRY = ROOT / "models/registry/local.json"


class Reader(CalibrationDataReader):
    def __init__(self, rows, size, name):
        self.rows, self.size, self.name = rows, size, name
        self.rewind()

    def rewind(self):
        self.index = 0

    def get_next(self):
        if self.index >= len(self.rows):
            return None
        row = self.rows[self.index]
        self.index += 1
        image = cv2.imread(str(ROOT / row["image"]))
        return {self.name: letterbox(image, self.size)[0]}


def quantize(samples):
    cv2.setNumThreads(1)
    source = session(FP32)
    input_info = source.get_inputs()[0]
    rows = json.loads((ROOT / "data/calibration/manifest.json").read_text())[:samples]
    if not rows:
        raise ValueError("No calibration images")
    reader = Reader(rows, input_info.shape[2], input_info.name)
    INT8.parent.mkdir(parents=True, exist_ok=True)
    cache = ROOT / ".cache"
    cache.mkdir(exist_ok=True)
    prepared = cache / "inferred.onnx"
    quant_pre_process(str(FP32), str(prepared), skip_symbolic_shape=True)
    out = INT8.with_suffix(".tmp.onnx")
    def convert(excluded):
        reader.rewind()
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always", RuntimeWarning)
            quantize_static(str(prepared), str(out), reader, quant_format=QuantFormat.QDQ,
                            activation_type=QuantType.QInt8, weight_type=QuantType.QInt8, per_channel=True,
                            op_types_to_quantize=["Conv", "Softmax"], nodes_to_exclude=excluded)
        return onnx.load(out), [str(item.message) for item in caught if issubclass(item.category, RuntimeWarning)]

    graph, numeric_warnings = convert([])
    excluded = []
    if numeric_warnings:
        # ORT 1.18 can cast an out-of-range bias to INT32_MIN. Keep the affected
        # convolution float rather than shipping a saturated calibration result.
        saturated = {item.name for item in graph.graph.initializer if item.data_type == onnx.TensorProto.INT32
                     and np.any(onnx.numpy_helper.to_array(item) == np.iinfo(np.int32).min)}
        bias_outputs = {node.output[0] for node in graph.graph.node if node.op_type == "DequantizeLinear"
                        and node.input[0] in saturated}
        excluded = [node.name for node in graph.graph.node if node.op_type == "Conv"
                    and len(node.input) >= 3 and node.input[2] in bias_outputs]
        if not excluded:
            raise RuntimeError(f"Unresolved QDQ numerical warning: {numeric_warnings}")
        graph, remaining_warnings = convert(excluded)
        if remaining_warnings:
            raise RuntimeError(f"Unresolved QDQ numerical warning: {remaining_warnings}")
    onnx.checker.check_model(graph, full_check=True)
    runtime = session(out, profile_prefix=cache / "qdq-profile")
    reader.rewind()
    probe = reader.get_next()
    a = source.run(None, probe)[0]
    b = runtime.run(None, probe)[0]
    if b.shape != a.shape or not np.isfinite(b).all():
        raise ValueError("Invalid QDQ output")
    profile_file = runtime.end_profiling()
    profile = json.loads(open(profile_file).read())
    kernels = Counter(item.get("args", {}).get("op_name", "?") for item in profile
                      if item.get("cat") == "Node" and item.get("name", "").endswith("_kernel_time"))
    if not kernels["QLinearConv"]:
        raise RuntimeError("CPU runtime did not execute QLinearConv operators")
    out.replace(INT8)
    report = {"status": "VALID", "format": "QDQ", "activation_type": "QInt8", "weight_type": "QInt8",
              "size_fp32_bytes": FP32.stat().st_size, "size_int8_bytes": INT8.stat().st_size,
              "calibration_samples": len(rows), "calibration_split": "train", "graph_ops": dict(Counter(n.op_type for n in graph.graph.node)),
              "cpu_executed_ops": dict(kernels), "probe_mean_score_delta": float(np.abs(a[:, 4:] - b[:, 4:]).mean()),
              "vendor_npu": "PENDING_VENDOR_SDK", "bias_overflow_conv_fallback": excluded}
    write_json(ROOT / "reports/quantization/quantization_report.json", report)
    registry = json.loads(REGISTRY.read_text())
    registry["int8"] = str(INT8.relative_to(ROOT))
    write_json(REGISTRY, registry)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", type=int, default=64)
    quantize(parser.parse_args().samples)
