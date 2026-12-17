#!/usr/bin/env python3
"""Acquire a bounded annotated RGB subset of CC BY NVIDIA SmartSpaces 2026."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import json

import cv2

from download_datasets import ROOT, download, sha256, write_json

CFG = json.loads((ROOT / "ai/configs/smartspaces.json").read_text())
BASE = ROOT / "data/raw" / CFG["id"]
PREFIX = CFG["source"] + "/resolve/" + CFG["revision"] + "/MTMC_Tracking_2026/train"
CLASSES = {"Person": 0, "Forklift": 1}


def record_file(path, url):
    return {"path": str(path.relative_to(ROOT)), "url": url, "bytes": path.stat().st_size, "sha256": sha256(path)}


def candidate_frames(data):
    cameras = defaultdict(list)
    for key, targets in data.items():
        index = int(key)
        if index % CFG["frame_stride"]:
            continue
        relevant = defaultdict(list)
        for target in targets:
            label = CLASSES.get(target.get("object type", target.get("object_type")))
            if label is None:
                continue
            boxes = target.get("2d bounding box visible", target.get("2d_bounding_box_visible", {}))
            for camera, bounds in boxes.items():
                if not isinstance(bounds, list) or len(bounds) != 4:
                    continue
                x1, y1, x2, y2 = bounds
                if x2 - x1 >= 8 and y2 - y1 >= 8:
                    relevant[camera].append([label, x1, y1, x2, y2])
        for camera, boxes in relevant.items():
            cameras[camera].append((index, boxes))
    return cameras


def select_camera_samples(rows, limit):
    def both(boxes):
        return {x[0] for x in boxes} == {0, 1}

    preferred = [row for row in rows if both(row[1])]
    other = [row for row in rows if not both(row[1])]

    def evenly(items, n):
        return [items[i * len(items) // n] for i in range(n)] if n and items else []

    positive = min(len(preferred), (limit * 3) // 4)
    negative = min(len(other), limit - positive)
    positive = min(len(preferred), limit - negative)
    return sorted(evenly(preferred, positive) + evenly(other, negative))


def extract_camera(output, camera, video, rows):
    capture = cv2.VideoCapture(str(video), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 2])
    if not capture.isOpened():
        raise RuntimeError(f"Cannot decode {camera}")
    images, annotations = [], []
    try:
        for frame_index, targets in rows:
            if not capture.set(cv2.CAP_PROP_POS_FRAMES, frame_index):
                raise RuntimeError(f"Cannot seek {camera} frame {frame_index}")
            success, image = capture.read()
            if not success or round(capture.get(cv2.CAP_PROP_POS_FRAMES)) != frame_index + 1:
                raise RuntimeError(f"Unexpected frame for {camera} at {frame_index}")
            h, w = image.shape[:2]
            width = min(960, w)
            height = max(1, round(h * width / w))
            name = f"{camera}_frame_{frame_index:06d}.jpg"
            resized = cv2.resize(image, (width, height), interpolation=cv2.INTER_AREA)
            if not cv2.imwrite(str(output / name), resized, [cv2.IMWRITE_JPEG_QUALITY, 86]):
                raise RuntimeError(f"Cannot write extracted frame {name}")
            image_id = len(images) + 1
            images.append({"id": image_id, "file_name": name, "width": width, "height": height})
            for label, x1, y1, x2, y2 in targets:
                annotations.append({"image_id": image_id, "category_id": label,
                                    "bbox":[x1 * width / w, y1 * height / h,
                                            (x2 - x1) * width / w, (y2 - y1) * height / h]})
    finally:
        capture.release()
    return images, annotations


def acquire_scene(scene):
    folder = BASE / scene
    folder.mkdir(parents=True, exist_ok=True)
    marker = folder / ".source.json"
    if marker.exists():
        saved = json.loads(marker.read_text())
        if (saved["revision"] == CFG["revision"] and saved["sampling"] ==
                [CFG["camera_limit_per_scene"], CFG["frame_stride"], CFG["frame_limit_per_camera"]]):
            return saved
    key = f"{PREFIX}/{scene}"
    ground = folder / "ground_truth.json"
    ground_url = f"{key}/ground_truth.json"
    download(ground_url, ground)
    cameras = candidate_frames(json.loads(ground.read_text()))
    files = [record_file(ground, ground_url)]

    def score(rows):
        distribution = Counter(tuple(sorted({entry[0] for entry in boxes})) for _, boxes in rows)
        return 3 * distribution[0, 1] + distribution[1] + .2 * distribution[0]

    selected = sorted(cameras, key=lambda camera: score(cameras[camera]), reverse=True)[:CFG["camera_limit_per_scene"]]
    for camera in selected:
        video = folder / (camera + ".mp4")
        url = f"{key}/videos/{camera}.mp4"
        download(url, video)
        files.append(record_file(video, url))
        rows = select_camera_samples(cameras[camera], CFG["frame_limit_per_camera"])
        out = folder / camera
        out.mkdir(exist_ok=True)
        images, boxes = extract_camera(out, camera, video, rows)
        for image in images:
            # All cameras and frames from a warehouse are kept in a single split.
            image["capture_session"] = scene
        write_json(out / "instances.coco.json", {"images": images, "annotations": boxes,
                   "categories": [{"id": label, "name": name} for name, label in CLASSES.items()]})
        print(f"{scene}/{camera}: {len(images)} frames and {len(boxes)} target boxes", flush=True)
    value = {"scene": scene, "revision": CFG["revision"], "files": files, "cameras": selected,
             "sampling": [CFG["camera_limit_per_scene"], CFG["frame_stride"], CFG["frame_limit_per_camera"]]}
    write_json(marker, value)
    return value


def acquire(scenes):
    cv2.setNumThreads(1)
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(acquire_scene, scenes))
    found = [json.loads(marker.read_text()) for marker in sorted(BASE.glob("*/.source.json"))]
    write_json(ROOT / "data/metadata/smartspaces_downloads.json", found)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scene", action="append", choices=CFG["scenes"])
    args = parser.parse_args()
    acquire(args.scene or CFG["scenes"])
