#!/usr/bin/env python3
"""Transfer-learn the reviewed two-class dataset on local CPU, MPS or CUDA."""
import argparse
import json
import os
import platform
import random
import shutil
import sys
import time

from download_datasets import ROOT, download, write_json

sys.path.insert(0, str(ROOT))
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
import psutil
import albumentations as A
import cv2
import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset

from ai.training.model import SIZE, letterbox, make_model

CFG = json.loads((ROOT / "ai/configs/training.json").read_text())


class Images(Dataset):
    def __init__(self, rows, augment=False):
        self.rows = rows
        self.augment = A.Compose([
            A.HorizontalFlip(p=.5), A.RandomBrightnessContrast(p=.45),
            A.OneOf([A.MotionBlur(blur_limit=5), A.GaussNoise(), A.ImageCompression()], p=.35),
            A.Affine(scale=(.85, 1.08), translate_percent=(-.05, .05), rotate=(-5, 5), p=.2),
            A.Perspective(scale=(.015, .035), p=.1),
            A.CoarseDropout(num_holes_range=(1, 3), hole_height_range=(16, 38),
                            hole_width_range=(16, 38), p=.13),
        ], bbox_params=A.BboxParams(format="pascal_voc", label_fields=["labels"],
                                     min_visibility=.25), seed=CFG["seed"]) if augment else None

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, index):
        row = self.rows[index]
        image = cv2.imread(str(ROOT / row["image"]))
        tensor, (sx, sy, px, py) = letterbox(image)
        h, w = image.shape[:2]
        boxes = [[x1 * w * sx + px, y1 * h * sy + py, x2 * w * sx + px, y2 * h * sy + py]
                 for x1, y1, x2, y2, label in row["boxes"]]
        labels = [box[-1] + 1 for box in row["boxes"]]
        if self.augment:
            result = self.augment(image=np.rint(tensor.transpose(1, 2, 0) * 255).astype(np.uint8),
                                  bboxes=np.clip(boxes, 0, SIZE).tolist(), labels=labels)
            tensor = np.ascontiguousarray(result["image"].transpose(2, 0, 1), dtype=np.float32) / np.float32(255)
            boxes, labels = result["bboxes"], result["labels"]
        return torch.from_numpy(tensor), {"boxes": torch.tensor(boxes, dtype=torch.float32).reshape(-1, 4),
                                          "labels": torch.tensor([int(label) for label in labels], dtype=torch.int64)}


def collate(items):
    return tuple(zip(*items))


def manifest(directory, name):
    return json.loads((directory / name / "manifest.json").read_text())


def representative(rows, limit):
    items = list(rows)
    random.Random(CFG["seed"]).shuffle(items)
    if limit >= len(items):
        return items
    forklift = [row for row in items if any(box[-1] == 1 for box in row["boxes"])]
    chosen = forklift[: limit // 2]
    seen = {row["sha256"] for row in chosen}
    return chosen + [row for row in items if row["sha256"] not in seen][:limit - len(chosen)]


def train(args):
    seed = CFG["seed"]
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    cv2.setNumThreads(1)
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    mps, cuda = torch.backends.mps.is_available(), torch.cuda.is_available()
    device = torch.device(args.device or ("cuda" if cuda else "mps" if mps else "cpu"))
    batch = args.batch or (8 if device.type == "cpu" else 16)
    version = json.loads((args.dataset_dir / "dataset.json").read_text())["version"]
    train_rows, val_rows = manifest(args.dataset_dir, "train"), manifest(args.dataset_dir, "validation")
    if args.quick:
        train_rows = representative(train_rows, 320)
        val_rows = representative(val_rows, 100)
    if args.limit:
        train_rows = representative(train_rows, args.limit)
    if len(train_rows) < 2:
        raise ValueError("Training requires at least two samples")
    batch = min(batch, len(train_rows))
    epochs = args.epochs or CFG["quick_epochs" if args.quick else "epochs"]
    if not 1 <= epochs <= CFG["maximum_epochs"]:
        raise ValueError("Epoch count outside supported range")
    checkpoint = args.checkpoint_dir
    checkpoint.mkdir(parents=True, exist_ok=True)
    pretrain = ROOT / "models/pretrained" / CFG["pretrained_url"].rsplit("/", 1)[-1]
    if not args.resume and not args.initialize:
        download(CFG["pretrained_url"], pretrain, CFG["pretrained_sha256"])
    model = make_model(None if args.resume or args.initialize else pretrain)
    if args.initialize:
        initial = torch.load(args.initialize, map_location="cpu", weights_only=True)
        model.load_state_dict(initial["model"])
    if args.freeze_backbone:
        model.backbone.requires_grad_(False)
    model.to(device)
    # Keep pretrained normalization statistics stable on small camera datasets.
    optimizer = torch.optim.AdamW((p for p in model.parameters() if p.requires_grad),
                                  lr=args.learning_rate or CFG["learning_rate"], weight_decay=.0001)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs, eta_min=.00005)
    history, start, best, stale = [], 0, float("inf"), 0
    if args.resume:
        saved = torch.load(checkpoint / "last.pth", map_location=device, weights_only=True)
        if (saved["dataset"] != version or saved["quick"] != args.quick or saved["samples"] != len(train_rows)
                or saved.get("frozen_backbone", False) != args.freeze_backbone):
            raise ValueError("Checkpoint dataset or training subset changed")
        model.load_state_dict(saved["model"])
        optimizer.load_state_dict(saved["optimizer"])
        scheduler.load_state_dict(saved["scheduler"])
        history, start, best, stale = saved["history"], saved["epoch"], saved["best"], saved["stale"]
    loaders = [DataLoader(Images(rows, training), batch_size=batch, shuffle=False, collate_fn=collate)
               for rows, training in ((train_rows, True), (val_rows, False))]
    for previous_epoch in range(start):
        random.Random(seed + previous_epoch).shuffle(loaders[0].dataset.rows)
    for epoch in range(start, epochs):
        stamp = time.monotonic()
        random.Random(seed + epoch).shuffle(loaders[0].dataset.rows)
        losses = []
        for loader, update in zip(loaders, (True, False)):
            model.train()
            for module in model.modules():
                if isinstance(module, torch.nn.BatchNorm2d):
                    module.eval()
            total = 0.0
            with torch.set_grad_enabled(update):
                for images, labels in loader:
                    images = [image.to(device) for image in images]
                    labels = [{key: value.to(device) for key, value in item.items()} for item in labels]
                    loss = sum(model(images, labels).values())
                    if update:
                        optimizer.zero_grad(set_to_none=True)
                        loss.backward()
                        torch.nn.utils.clip_grad_norm_(model.parameters(), 10)
                        optimizer.step()
                    total += loss.item() * len(images)
            losses.append(total / len(loader.dataset))
        lr = optimizer.param_groups[0]["lr"]
        scheduler.step()
        record = {"epoch": epoch + 1, "train_loss": losses[0], "validation_loss": losses[1],
                  "seconds": time.monotonic() - stamp, "learning_rate": lr}
        history.append(record)
        improved = losses[1] < best
        best, stale = (losses[1], 0) if improved else (best, stale + 1)
        state = {"epoch": epoch + 1, "model": model.state_dict(), "optimizer": optimizer.state_dict(),
                 "scheduler": scheduler.state_dict(), "dataset": version, "best": best, "stale": stale,
                 "history": history, "quick": args.quick, "samples": len(train_rows),
                 "frozen_backbone": args.freeze_backbone,
                 "parameters": sum(param.numel() for param in model.parameters())}
        torch.save(state, checkpoint / "last.tmp")
        (checkpoint / "last.tmp").replace(checkpoint / "last.pth")
        if improved:
            torch.save(state, checkpoint / "best.tmp")
            (checkpoint / "best.tmp").replace(checkpoint / "best.pth")
        write_json(args.report, {"dataset": version, "device": str(device),
                   "platform": platform.platform(), "epochs": history, "training_images": len(train_rows),
                   "validation_images": len(val_rows), "batch": batch, "seed": seed, "cuda": cuda, "mps": mps,
                   "quick": args.quick, "requested_epochs": epochs, "frozen_backbone": args.freeze_backbone,
                   "initialized_from": str(args.initialize) if args.initialize else None,
                   "logical_cpus": os.cpu_count(), "architecture": platform.machine(),
                   "ram_bytes": psutil.virtual_memory().total, "available_disk_bytes": shutil.disk_usage(ROOT).free})
        print(json.dumps(record), flush=True)
        if stale >= CFG["patience"]:
            break


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--epochs", type=int)
    parser.add_argument("--batch", type=int)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--device", choices=("cpu", "mps", "cuda"))
    parser.add_argument("--dataset-dir", type=type(ROOT), default=ROOT / "data/processed")
    parser.add_argument("--checkpoint-dir", type=type(ROOT), default=ROOT / "models/checkpoints")
    parser.add_argument("--report", type=type(ROOT), default=ROOT / "reports/training/training.json")
    parser.add_argument("--initialize", type=type(ROOT))
    parser.add_argument("--freeze-backbone", action="store_true")
    parser.add_argument("--learning-rate", type=float)
    options = parser.parse_args()
    if options.resume and options.initialize:
        parser.error("--resume and --initialize are mutually exclusive")
    train(options)
