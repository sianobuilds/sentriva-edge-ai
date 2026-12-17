"""NumPy/ONNX Runtime reference for the C++ detector I/O contract."""
import cv2
import numpy as np
import onnxruntime as ort


CLASSES = ("Person", "Forklift")


def session(path, threads=2, profile_prefix=None):
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    if profile_prefix:
        options.enable_profiling = True
        options.profile_file_prefix = str(profile_prefix)
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def letterbox(image, size):
    h, w = image.shape[:2]
    ratio = min(size / w, size / h)
    width, height = max(1, round(w * ratio)), max(1, round(h * ratio))
    left, top = (size - width) // 2, (size - height) // 2
    canvas = np.full((size, size, 3), 114, np.uint8)
    canvas[top:top + height, left:left + width] = cv2.resize(cv2.cvtColor(image, cv2.COLOR_BGR2RGB), (width, height))
    return np.ascontiguousarray(canvas.transpose(2, 0, 1)[None], dtype=np.float32) / np.float32(255), (width, height, left, top)


def ious(box, boxes):
    intersect = (np.minimum(box[2:], boxes[:, 2:]) - np.maximum(box[:2], boxes[:, :2])).clip(0).prod(axis=1)
    union = (box[2:] - box[:2]).prod() + (boxes[:, 2:] - boxes[:, :2]).prod(axis=1) - intersect
    return intersect / np.maximum(union, 1e-12)


def detect(engine, image, threshold=.35, limit=40):
    input_info = engine.get_inputs()[0]
    blob, (width, height, left, top) = letterbox(image, input_info.shape[2])
    proposals = engine.run(None, {input_info.name: blob})[0]
    boxes = np.clip((proposals[:, :4] - [left, top, left, top]) / [width, height, width, height], 0, 1)
    out = []
    for label in (0, 1):
        scores = proposals[:, 4 + label]
        indexes = np.flatnonzero((scores >= threshold) & (boxes[:, 2] > boxes[:, 0]) & (boxes[:, 3] > boxes[:, 1]))
        indexes = indexes[np.argsort(-scores[indexes], kind="stable")]
        while len(indexes) and len(out) < limit * (label + 1):
            i = indexes[0]
            out.append([*boxes[i].tolist(), float(scores[i]), label])
            indexes = indexes[1:][ious(boxes[i], boxes[indexes[1:]]) <= .45]
    return sorted(out, key=lambda x: -x[4])[:limit]
