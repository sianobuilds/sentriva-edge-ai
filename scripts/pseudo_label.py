#!/usr/bin/env python3
"""Generate review-only labels from a trained detector; never modify training manifests."""
import argparse
from pathlib import Path
import sys

from download_datasets import ROOT, sha256, write_json
sys.path.insert(0, str(ROOT))
import cv2
from ai.inference import CLASSES, detect, session

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image_dir", type=Path)
    parser.add_argument("--model", type=Path, default=ROOT / "models/fp32/sentriva-ssdlite.onnx")
    parser.add_argument("--confidence", type=float, default=.70)
    args = parser.parse_args()
    if not 0 < args.confidence <= 1:
        parser.error("Confidence must be in (0, 1]")
    runtime = session(args.model)
    results = []
    for path in sorted(args.image_dir.rglob("*")):
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
            continue
        image = cv2.imread(str(path))
        if image is None:
            continue
        boxes = detect(runtime, image, args.confidence)
        results.append({"image": str(path), "review_status": "NEEDS_REVIEW",
                        "boxes": [{"bbox_xyxy": box[:4], "confidence": box[4], "class_id": box[5],
                                   "class_name": CLASSES[box[5]]} for box in boxes]})
    write_json(ROOT / "data/annotations/pseudolabel_review_queue.json",
               {"model_sha256": sha256(args.model), "confidence": args.confidence, "images": results})
    print(f"Created {len(results)} image records for review")
