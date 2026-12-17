#!/usr/bin/env python3
"""Verify source archive checksums, class coverage, labels and split isolation."""
import argparse
from collections import defaultdict
import json
from pathlib import Path

from download_datasets import ROOT, sha256

def verify(directory=None):
    raw = ROOT / "data/raw"
    archives = sorted(raw.glob("*/*/.verified.json"))
    if not archives:
        raise ValueError("No verified archives")
    for marker in archives:
        info = json.loads(marker.read_text())
        if sha256(marker.parent.parent / info["archive"]) != info["sha256"]:
            raise ValueError(f"Archive checksum mismatch: {info['archive']}")
    dataset = directory or ROOT / "data/processed"
    groups, fingerprints, count = set(), set(), 0
    bands = defaultdict(list)
    scene_files = 0
    if dataset != ROOT / "data/processed" or any(row.get("id") == "nvidia-smartspaces-2026" for row in
                                                json.loads((ROOT / "data/metadata/licenses.json").read_text())):
        scenes = json.loads((ROOT / "data/metadata/smartspaces_downloads.json").read_text())
        for scene in scenes:
            for item in scene["files"]:
                scene_files += 1
                if sha256(ROOT / item["path"]) != item["sha256"]:
                    raise ValueError(f'SmartSpaces source checksum mismatch: {item["path"]}')
    for split in ("train", "validation", "test"):
        rows = json.loads((dataset / split / "manifest.json").read_text())
        if not rows:
            raise ValueError(f"Empty split: {split}")
        labels = set()
        for row in rows:
            if not (ROOT / row["image"]).is_file() or row["sha256"] in fingerprints or row["group"] in groups:
                raise ValueError(f"Missing image or split leakage: {row['image']}")
            fingerprints.add(row["sha256"])
            phash = int(row["phash"], 16)
            for band in range(8):
                key = (band, (phash >> (band * 8)) & 255)
                for value, other_split in bands[key]:
                    if other_split != split and bin(value ^ phash).count("1") <= 7:
                        raise ValueError(f"Near-duplicate crosses splits: {row['image']}")
                bands[key].append((phash, split))
            for x1, y1, x2, y2, label in row["boxes"]:
                if not (0 <= x1 < x2 <= 1 and 0 <= y1 < y2 <= 1 and label in (0, 1)):
                    raise ValueError(f"Invalid label: {row['image']}")
                labels.add(label)
        if labels != {0, 1}:
            raise ValueError(f"Missing class in {split}")
        groups.update(row["group"] for row in rows)
        count += len(rows)
    print(f"Verified {len(archives)} archive and {scene_files} direct source checksums, and {count} images across three disjoint splits")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path)
    verify(parser.parse_args().directory)
