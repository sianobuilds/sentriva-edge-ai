"""Two foreground classes plus the SSD background logit."""
import cv2
import numpy as np
import torch
from torch import nn
from torchvision.models.detection import ssdlite320_mobilenet_v3_large
from torchvision.models.detection.image_list import ImageList

SIZE = 320
CLASSES = ("Person", "Forklift")


def letterbox(image, size=SIZE):
    h, w = image.shape[:2]
    ratio = min(size / w, size / h)
    width, height = max(1, round(w * ratio)), max(1, round(h * ratio))
    left, top = (size - width) // 2, (size - height) // 2
    canvas = np.full((size, size, 3), 114, np.uint8)
    canvas[top:top + height, left:left + width] = cv2.resize(cv2.cvtColor(image, cv2.COLOR_BGR2RGB),
                                                            (width, height))
    tensor = np.ascontiguousarray(canvas.transpose(2, 0, 1), dtype=np.float32) / np.float32(255)
    return tensor, (width / w, height / h, left, top)


def make_model(pretrained=None):
    model = ssdlite320_mobilenet_v3_large(weights=None, weights_backbone=None, num_classes=3)
    if pretrained:
        old = torch.load(pretrained, map_location="cpu", weights_only=True)
        values = model.state_dict()
        for key, value in values.items():
            if old[key].shape == value.shape:
                values[key] = old[key]
                continue
            # Preserve the pretrained background and Person classifiers per anchor.
            # Forklift starts with its own randomly initialized classifier.
            original = old[key].reshape(-1, 91, *value.shape[1:])
            new = value.reshape(-1, 3, *value.shape[1:])
            new[:, :2] = original[:, :2]
            if key.endswith(".bias"):
                new[:, 2] = original[:, 0] - 2.0
        model.load_state_dict(values)
    return model


class ExportDetector(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.detector = model.eval()
        shape = (SIZE, SIZE)
        example = torch.zeros(1, 3, *shape)
        with torch.no_grad():
            features = list(model.backbone(example).values())
            anchors = model.anchor_generator(ImageList(example, [shape]), features)[0]
        self.register_buffer("anchors", anchors)

    def forward(self, images):
        features = list(self.detector.backbone(images * 2.0 - 1.0).values())
        outputs = self.detector.head(features)
        boxes = self.detector.box_coder.decode_single(outputs["bbox_regression"][0], self.anchors)
        scores = outputs["cls_logits"][0].softmax(-1)[:, 1:]
        return torch.cat((boxes.reshape(-1, 4), scores), dim=1)
