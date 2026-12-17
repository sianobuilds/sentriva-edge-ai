# Model card

## SSDLite MobileNetV3 Large · dataset 9e09e187934e4f37 · epoch 10

The PoC uses a 320×320 detector with 2,220,380 parameters, Person and Forklift logits and an internal background class. YOLOX-Nano was reviewed. The alternate detector was chosen to use TorchVision's fixed 320×320 CPU path and to preserve the released Person classification weights while training a distinct Forklift head. No COCO vehicle class is mapped to Forklift. The registered foreground classes are Person and Forklift. [TorchVision implementation](https://github.com/pytorch/vision/blob/main/torchvision/models/detection/ssdlite.py) · [YOLOX-Nano source](https://github.com/Megvii-BaseDetection/YOLOX/blob/main/exps/default/yolox_nano.py)

TorchVision supplies the COCO checkpoint `ssdlite320_mobilenet_v3_large_coco-a79551df.pth`. `ai/configs/training.json` pins the file SHA-256. TorchVision's BSD-licensed source and pretrained artifact terms are tracked separately. This checkpoint and its derived weights are restricted to the local PoC configuration pending independent public artifact clearance. The public deployment profile mounts metadata and a generated inference replay. [TorchVision weight terms](https://docs.pytorch.org/vision/master/models.html#general-information-on-pre-trained-weights)

Intel macOS CPU trained on 320 distinct training images with 100 validation images, batch 8, 10 epochs, seed 3407, cosine schedule. CUDA and MPS were unavailable. Best recorded validation loss was 2.5376, epoch 10. Test metrics used all 213 held-out images. The 0.35 threshold and IoU 0.50 set the confusion and precision/recall operating point. AP accumulates detections to 100 per image, with 101 interpolation points and 10 IoU thresholds from .50 to .95.

| Metric | FP32 | INT8 QDQ |
|---|---:|---:|
| Model bytes | 8,963,250 | 2,979,273 |
| Test precision | 88.70% | 87.80% |
| Test recall | 62.11% | 63.11% |
| Test F1 | 71.91% | 71.98% |
| Test AP50 | 70.75% | 70.50% |
| Test mAP50–95 | 42.30% | 41.57% |
| Validation AP50 | 71.13% | 69.91% |
| Validation mAP50–95 | 40.36% | 39.71% |

The portfolio report lists Person and Forklift precision, recall, AP50 and AP50–95 separately for both models from a repeat run of the 213-image holdout evaluation. [Class-by-class evaluation](PORTFOLIO_TECHNICAL_REPORT.md#모델-평가)

Static signed 8-bit QDQ used 64 training images. Three convolution nodes whose bias could overflow INT32 were left float. CPU profiling observed 53 QLinearConv, 45 Conv and one QLinearSoftmax. The deployed graph uses mixed precision and the NPU conversion is pending. The checker validates both models and the FP32 graph passed PyTorch-to-ORT numerical agreement. See [quantization report](../reports/quantization/quantization_report.json).

The validation and test population combines source styles and some generated images. Detection quality in fixed high-angle warehouse cameras, low light, occlusion and distinct forklift types remains unvalidated. The 85–90% detection goal has no single defined metric and is not a demonstrated result. The PoC model is unsuitable for use as a certified safety device.

## Expanded candidate

A separate CPU run continued the detector for one epoch with 4,002 expanded training images and a frozen backbone. It produced an FP32 export. After excluding overlaps with the starting checkpoint’s training and validation sources, 839 holdout images yielded AP50 32.55% and mAP50–95 19.28%. This candidate is separate from the portal’s registered FP32/INT8 pair. Full 30–100 epoch training of the expanded dataset remains unrun.
