#!/usr/bin/env python3
"""Normalize reviewed labels, deduplicate images and create group-aware split manifests."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import random
import re
import xml.etree.ElementTree as ET

import cv2
import numpy as np

from download_datasets import ROOT, SOURCES, write_json


def class_id(name):
    return {"person": 0, "forklift": 1}.get(str(name).casefold().strip())


def coco_files(base):
    for annotations in sorted(base.rglob("*coco.json")):
        data = json.loads(annotations.read_text())
        classes = {item["id"]: class_id(item["name"]) for item in data["categories"]}
        boxes = defaultdict(list)
        for annotation in data["annotations"]:
            label = classes.get(annotation["category_id"])
            if label is not None and not annotation.get("iscrowd"):
                x, y, w, h = annotation["bbox"]
                boxes[annotation["image_id"]].append([x, y, x + w, y + h, label])
        for image in data["images"]:
            group = image.get("video_id", image.get("capture_session"))
            yield annotations.parent / image["file_name"], boxes[image["id"]], group, False


def yolo_files(base, classes):
    for path in sorted(base.rglob("*")):
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"} or "images" not in path.parts:
            continue
        parts = list(path.parts)
        parts[parts.index("images")] = "labels"
        labels = Path(*parts).with_suffix(".txt")
        if not labels.exists():
            continue
        boxes = []
        for row in labels.read_text().splitlines():
            fields = row.split()
            if not fields or fields[0] not in classes:
                continue
            if len(fields) != 5:
                raise ValueError(f"Invalid YOLO row in {labels}")
            x, y, w, h = map(float, fields[1:])
            boxes.append([x - w / 2, y - h / 2, x + w / 2, y + h / 2, classes[fields[0]]])
        yield path, boxes, None, True


def voc_files(base):
    for path in sorted(base.rglob("*.xml")):
        tree = ET.parse(path).getroot()
        name = tree.findtext("filename")
        if not name:
            continue
        images = (path.parent / name, path.parent.parent / "JPEGImages" / name)
        image = next((item for item in images if item.is_file()), images[0])
        boxes = []
        for obj in tree.findall("object"):
            label = class_id(obj.findtext("name"))
            if label is not None:
                coords = [float(obj.findtext(f"bndbox/{key}")) for key in ("xmin", "ymin", "xmax", "ymax")]
                boxes.append([coords[0] - 1, coords[1] - 1, coords[2], coords[3], label])
        yield image, boxes, tree.findtext("video_id"), False


def perceptual_signature(image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(gray, (32, 32), interpolation=cv2.INTER_AREA).astype(np.float32)
    low = cv2.dct(small)[:8, :8]
    return int.from_bytes(np.packbits(low > np.median(low)).tobytes(), "big")


def groups_for(rows):
    parent = list(range(len(rows)))
    explicit = {}
    pixels = defaultdict(list)

    def root(index):
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    for index, row in enumerate(rows):
        tag = row.pop("capture_group")
        if tag:
            parent[root(index)] = root(explicit.setdefault(tag, index))
        fingerprint = row["phash"]
        for band in range(8):
            key = (band, (fingerprint >> (band * 8)) & 255)
            for other in pixels[key]:
                if bin(fingerprint ^ rows[other]["phash"]).count("1") <= 7:
                    parent[root(index)] = root(other)
            pixels[key].append(index)
    groups = defaultdict(list)
    for index, row in enumerate(rows):
        row["phash"] = f'{row["phash"]:016x}'
        group = root(index)
        row["group"] = rows[group]["sha256"][:16]
        groups[group].append(row)
    return list(groups.values())


def split_groups(groups, seed):
    # Optimize split sizes and positive-image distributions without splitting capture groups.
    def counts(rows):
        labels = [set(box[-1] for box in row["boxes"]) for row in rows]
        return np.array([len(rows), sum(0 in x for x in labels), sum(1 in x for x in labels),
                         sum(x == {0, 1} for x in labels)], dtype=float)

    totals = counts([row for group in groups for row in group])
    targets = np.maximum(1, np.array([.70, .15, .15])[:, None] * totals[None, :])
    current = np.zeros_like(targets)
    results = [[], [], []]
    random.Random(seed).shuffle(groups)
    for group in sorted(groups, key=len, reverse=True):
        delta = counts(group)
        costs = (((current + delta - targets)**2 - (current - targets)**2) / targets).sum(axis=1)
        split = int(costs.argmin())
        current[split] += delta
        results[split].extend(group)
    return dict(zip(("train", "validation", "test"), results))


def prepare(selected=None, output=None):
    cv2.setNumThreads(1)
    sources = json.loads(SOURCES.read_text())
    seen = set()
    rows, licenses = [], []
    rejected = Counter()
    for source in sources:
        if selected and source["id"] not in selected:
            continue
        base = ROOT / "data/raw" / source["id"]
        if not any(list(base.glob(pattern)) for pattern in ("*/.verified.json", "*/.source.json")):
            continue
        reader = {"coco": coco_files, "yolo": lambda p: yolo_files(p, source["class_map"]), "voc": voc_files}[source["format"]]
        before = len(rows)
        original_images = original_boxes = 0
        for image_path, boxes, group, normalized in reader(base):
            original_images += 1
            original_boxes += len(boxes)
            image = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
            if image is None:
                rejected["bad_image"] += 1
                continue
            h, w = image.shape[:2]
            digest = hashlib.sha256(np.array([h, w], dtype=np.uint32).tobytes() + image.tobytes()).hexdigest()
            valid_boxes = []
            for x1, y1, x2, y2, label in boxes:
                scale_x, scale_y = (1, 1) if normalized else (w, h)
                coords = np.array([x1 / scale_x, y1 / scale_y, x2 / scale_x, y2 / scale_y])
                if np.isfinite(coords).all():
                    x1, y1, x2, y2 = np.clip(coords, 0, 1)
                    if x2 > x1 and y2 > y1:
                        valid_boxes.append([float(x1), float(y1), float(x2), float(y2), label])
                        continue
                rejected["bad_box"] += 1
            if not valid_boxes:
                rejected["no_target_boxes"] += 1
                continue
            if digest in seen:
                rejected["duplicate_pixels"] += 1
                continue
            seen.add(digest)
            # Export tools may provide a video identifier in the filename.
            stem = image_path.stem.split(".rf.")[0]
            match = re.match(r"(.+?)[_-](?:frame|img)[_-]?\d+", stem, re.IGNORECASE)
            capture = group if group is not None else match[1] if match else None
            rows.append({"image": str(image_path.relative_to(ROOT)), "width": w, "height": h,
                         "boxes": valid_boxes, "source": source["id"], "sha256": digest,
                         "capture_group": f'{source["id"]}:{capture}' if capture is not None else None,
                         "phash": perceptual_signature(image), "label_status": "publisher"})
        licenses.append({**source, "inspected_images": original_images, "inspected_target_boxes": original_boxes,
                         "accepted_images": len(rows) - before})
    if not rows:
        raise SystemExit("No labeled images from verified archives")
    count_capture = sum(row["capture_group"] is not None for row in rows)
    splits = split_groups(groups_for(rows), 3407)
    output = output or ROOT / "data/processed"
    stats = {}
    for name, records in splits.items():
        output.joinpath(name).mkdir(parents=True, exist_ok=True)
        write_json(output / name / "manifest.json", records)
        stats[name] = {"images": len(records), "groups": len({row["group"] for row in records}),
                       "source_images": dict(Counter(row["source"] for row in records)),
                       "class_boxes": dict(Counter(box[-1] for row in records for box in row["boxes"])),
                       "class_images": {i: sum(any(box[-1] == i for box in row["boxes"]) for row in records)
                                        for i in (0, 1)},
                       "both": sum({box[-1] for box in row["boxes"]} == {0, 1} for row in records),
                       "resolutions": dict(Counter(f'{row["width"]}x{row["height"]}' for row in records)),
                       "relative_box_areas": dict(Counter(
                           "small" if (x2 - x1) * (y2 - y1) < .02 else
                           "medium" if (x2 - x1) * (y2 - y1) < .15 else "large"
                           for row in records for x1, y1, x2, y2, _ in row["boxes"]))}
    version = hashlib.sha256("".join(row["sha256"] for name in splits for row in splits[name]).encode()).hexdigest()[:16]
    write_json(output / "dataset.json", {"version": version, "classes": ["Person", "Forklift"],
               "splits": stats, "rejected": dict(rejected), "known_capture_images": count_capture,
               "leakage_check": "exact decoded pixel dedup + explicit group + pHash distance <= 7"})
    if output == ROOT / "data/processed":
        write_json(ROOT / "data/metadata/licenses.json", licenses)
        write_json(ROOT / "data/calibration/manifest.json", splits["train"][:96])
    else:
        write_json(output / "licenses.json", licenses)
        write_json(output / "calibration.json", splits["train"][:96])
    print(json.dumps({"version": version, "splits": {k: {s: v[s] for s in ("images", "class_images", "class_boxes", "both")}
                                                      for k, v in stats.items()}, "rejected": rejected}, indent=2))


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--source", action="append")
    args.add_argument("--output", type=Path)
    opts = args.parse_args()
    prepare(opts.source, opts.output)
