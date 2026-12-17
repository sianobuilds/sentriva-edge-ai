#!/usr/bin/env python3
"""Measure AP/PR and confusion on a fixed labeled split at IoU .50:.95."""
import argparse
from collections import defaultdict
import json
import os
import sys

from download_datasets import ROOT, write_json
sys.path.insert(0, str(ROOT))
os.environ.setdefault("MPLCONFIGDIR", str(ROOT / ".cache/matplotlib"))
import cv2
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from ai.inference import CLASSES, detect, ious, session

OUT = ROOT / "reports/evaluation"


def number(value):
    return float(value)


def measure(rows, predictions, label, threshold, score_threshold=.35):
    truth = {i: np.array([box[:4] for box in row["boxes"] if box[-1] == label]).reshape(-1, 4)
             for i, row in enumerate(rows)}
    total = sum(len(v) for v in truth.values())
    pairs = [(p[4], i, p[:4]) for i, result in enumerate(predictions) for p in result if p[-1] == label]
    pairs.sort(key=lambda p: -p[0])
    matched = set()
    hits, scores = [], []
    for score, image, box in pairs:
        overlaps = ious(np.array(box), truth[image])
        hit = False
        for j in np.argsort(-overlaps):
            if overlaps[j] < threshold:
                break
            if (image, int(j)) not in matched:
                matched.add((image, int(j)))
                hit = True
                break
        hits.append(hit)
        scores.append(score)
    tp = np.cumsum(hits)
    precision = tp / np.arange(1, len(pairs) + 1)
    recall = tp / max(total, 1)
    ap = np.mean([max(precision[recall >= step], default=0) for step in np.linspace(0, 1, 101)])
    accepted = sum(score >= score_threshold for score in scores)
    return {"ap": number(ap), "support": total,
            "precision": number(precision[accepted - 1]) if accepted else 0.,
            "recall": number(recall[accepted - 1]) if accepted else 0.,
            "curve": [{"recall": number(r), "precision": number(p)} for r, p in
                      zip(recall[::max(1, len(recall) // 120)], precision[::max(1, len(precision) // 120)])]}


def confusion(rows, predictions):
    matrix = np.zeros((3, 3), dtype=int)
    examples = []
    for row, result in zip(rows, predictions):
        truth = row["boxes"]
        boxes = np.array([box[:4] for box in truth]).reshape(-1, 4)
        used = set()
        for p in result:
            if p[4] < .35:
                continue
            overlaps = ious(np.array(p[:4]), boxes)
            match = next((k for k in np.argsort(-overlaps) if overlaps[k] >= .5 and k not in used), None)
            if match is None:
                matrix[2, p[-1]] += 1
                if len(examples) < 30:
                    examples.append({"kind": "FP", "image": row["image"], "box": p})
            else:
                used.add(match)
                matrix[truth[match][-1], p[-1]] += 1
        for j, box in enumerate(truth):
            if j not in used:
                matrix[box[-1], 2] += 1
                if len(examples) < 30:
                    examples.append({"kind": "FN", "image": row["image"], "box": box})
    return matrix, examples


def figures(results, traces, output, dataset_dir, training_report):
    output.mkdir(parents=True, exist_ok=True)
    fp = results.get("fp32", next(iter(results.values())))
    matrix = fp["confusion_matrix"]
    fig, ax = plt.subplots(layout="constrained", figsize=(5, 4))
    ax.imshow(matrix, cmap="Blues")
    for i, row in enumerate(matrix):
        for j, n in enumerate(row):
            ax.text(j, i, str(n), ha="center", va="center")
    ax.set(xticks=range(3), yticks=range(3), xticklabels=[*CLASSES, "Background"], yticklabels=[*CLASSES, "Background"],
           xlabel="Predicted", ylabel="Actual", title="Confusion at score 0.35 / IoU 0.50")
    fig.savefig(output / "confusion_matrix.png", dpi=130)
    plt.close(fig)
    fig, ax = plt.subplots(layout="constrained", figsize=(6, 4))
    for model, item in results.items():
        for label, data in item["classes"].items():
            ax.plot([point["recall"] for point in data["curve"]], [point["precision"] for point in data["curve"]],
                    label=f"{model.upper()} {label}")
    ax.set(xlabel="Recall", ylabel="Precision", xlim=(0, 1), ylim=(0, 1.02))
    ax.legend()
    fig.savefig(output / "precision_recall_curve.png", dpi=130)
    plt.close(fig)
    dataset = json.loads((dataset_dir / "dataset.json").read_text())
    fig, ax = plt.subplots(layout="constrained", figsize=(5.5, 4))
    for offset, name in enumerate(CLASSES):
        ax.bar(np.arange(3) + (offset - .5) * .3,
               [dataset["splits"][s]["class_images"].get(str(offset), 0) for s in ("train", "validation", "test")],
               width=.3, label=name)
    ax.set(xticks=range(3), xticklabels=["Train", "Validation", "Test"], ylabel="Images containing class")
    ax.legend()
    fig.savefig(output / "class_distribution.png", dpi=130)
    plt.close(fig)
    if training_report and training_report.is_file():
        epochs = json.loads(training_report.read_text())["epochs"]
        for kind in ("training", "validation"):
            key = "train_loss" if kind == "training" else "validation_loss"
            fig, ax = plt.subplots(layout="constrained", figsize=(5.5, 4))
            ax.plot([row["epoch"] for row in epochs], [row[key] for row in epochs], marker="o")
            ax.set(xlabel="Epoch", ylabel=f"{kind.title()} loss")
            fig.savefig(output / f"{kind}_loss.png", dpi=130)
            plt.close(fig)
    rows, predictions = traces.get("fp32", next(iter(traces.values())))
    fig, axes = plt.subplots(2, 3, layout="constrained", figsize=(10, 6))
    ranking = sorted(zip(rows, predictions), key=lambda p: (-len({x[-1] for x in p[1] if x[4] >= .35}), -len(p[1])))
    for ax, (row, detections) in zip(axes.flat, ranking[:6]):
        image = cv2.cvtColor(cv2.imread(str(ROOT / row["image"])), cv2.COLOR_BGR2RGB)
        h, w = image.shape[:2]
        ax.imshow(image)
        for x1, y1, x2, y2, score, label in detections:
            if score >= .35:
                color = "#41cddd" if label == 0 else "#ffbd66"
                ax.add_patch(plt.Rectangle((x1 * w, y1 * h), (x2 - x1) * w, (y2 - y1) * h,
                                           fill=False, color=color, linewidth=1))
                ax.text(x1 * w, y1 * h, f"{CLASSES[label]} {score:.2f}", color=color, fontsize=6)
        ax.set_axis_off()
    fig.savefig(output / "detection_samples.jpg", dpi=135)
    plt.close(fig)


def evaluate(split, limit=None, dataset_dir=ROOT / "data/processed",
             registry_file=ROOT / "models/registry/local.json", output=OUT, training_report=None,
             excluded_manifests=()):
    cv2.setNumThreads(1)
    rows = json.loads((dataset_dir / split / "manifest.json").read_text())
    prefilter = len(rows)
    if excluded_manifests:
        used_hashes, used_bands = set(), defaultdict(set)
        for manifest in excluded_manifests:
            for used in json.loads(manifest.read_text()):
                used_hashes.add(used["sha256"])
                fingerprint = int(used["phash"], 16)
                for band in range(8):
                    used_bands[band, (fingerprint >> (8 * band)) & 255].add(fingerprint)

        def unseen(row):
            fingerprint = int(row["phash"], 16)
            return row["sha256"] not in used_hashes and all(
                bin(other ^ fingerprint).count("1") > 7 for band in range(8)
                for other in used_bands[band, (fingerprint >> (8 * band)) & 255])

        rows = [row for row in rows if unseen(row)]
    excluded = prefilter - len(rows)
    if limit:
        rows = rows[:limit]
    if not rows:
        raise ValueError("Evaluation split has no held-out rows after filtering")
    registry = json.loads(registry_file.read_text())
    results, traces = {}, {}
    for name in ("fp32", "int8"):
        if name not in registry:
            continue
        model = session(ROOT / registry[name])
        predictions = [detect(model, cv2.imread(str(ROOT / row["image"])), .01, 100) for row in rows]
        classes = {}
        for label, class_name in enumerate(CLASSES):
            metrics = [measure(rows, predictions, label, threshold) for threshold in np.linspace(.50, .95, 10)]
            result = metrics[0]
            precision, recall = result["precision"], result["recall"]
            classes[class_name] = {**result, "ap50": result["ap"],
                                   "map50_95": number(np.mean([value["ap"] for value in metrics])),
                                   "f1": 2 * precision * recall / max(1e-12, precision + recall)}
        matrix, examples = confusion(rows, predictions)
        aggregate = {key: number(np.mean([value[key] for value in classes.values()]))
                     for key in ("precision", "recall", "f1", "ap50", "map50_95")}
        results[name] = {**aggregate, "classes": classes, "confusion_matrix": matrix.tolist(),
                         "confusion_labels": [*CLASSES, "Background"], "cases": examples}
        traces[name] = (rows, predictions)
        print(f"{split} {name} ({len(rows)} images): {aggregate}", flush=True)
    delta = (results["int8"]["map50_95"] - results["fp32"]["map50_95"]) if "int8" in results else None
    report = {"dataset": registry["dataset"], "epoch": registry["epoch"], "split": split, "images": len(rows),
              "confidence": .35, "nms_iou": .45, "ap_max_detections": 100, "models": results, "accuracy_delta": delta,
              "removed_prior_train_or_validation_images": excluded}
    write_json(output / ("metrics.json" if split == "test" else f"{split}_metrics.json"), report)
    if split == "test":
        if training_report is None and dataset_dir == ROOT / "data/processed":
            training_report = ROOT / "reports/training/training.json"
        figures(results, traces, output, dataset_dir, training_report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=("validation", "test"), default="test")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--dataset-dir", type=type(ROOT), default=ROOT / "data/processed")
    parser.add_argument("--registry", type=type(ROOT), default=ROOT / "models/registry/local.json")
    parser.add_argument("--output-dir", type=type(ROOT), default=OUT)
    parser.add_argument("--training-report", type=type(ROOT))
    parser.add_argument("--exclude-manifest", action="append", type=type(ROOT), default=[])
    args = parser.parse_args()
    evaluate(args.split, args.limit, args.dataset_dir, args.registry, args.output_dir, args.training_report,
             args.exclude_manifest)
