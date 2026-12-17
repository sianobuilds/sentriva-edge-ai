# Dataset card

## Model dataset 9e09e187934e4f37

| Source | Input | Images inspected | Accepted | Rights evidence |
|---|---|---:|---:|---|
| Mohamed Traore Forklift Dataset v1, mirrored by Kerem Berke | COCO JSON | 421 | 421 | CC BY 4.0 as declared in the original Roboflow export and pinned Hugging Face README. [Export](https://huggingface.co/datasets/keremberke/forklift-object-detection/blob/2c0f4e8e9085f3079b80137e780aab0e54936cfc/README.dataset.txt) |
| Ultralytics Construction-PPE Dataset, Ultralytics team, November 2026 | YOLO | 1,000 | 998 | CC BY 4.0. Mixed published human-collected and generated images, with publisher review. [Dataset](https://docs.ultralytics.com/datasets/detect/construction-ppe) |
| NVIDIA Physical AI Smart Spaces, MTMC Tracking 2026 | Annotated synthetic videos | 4,800 extracted frames | 4,800 | CC BY 4.0. Warehouse scenes grouped across all selected cameras. [Challenge](https://www.aicitychallenge.org/2026-track1/) · [Pinned dataset](https://huggingface.co/datasets/nvidia/PhysicalAI-SmartSpaces/tree/d38193be60906679124732a4be9a6516821e2bed) |

Changes include category filtering to Person and Forklift, normalized bounding boxes, pixel fingerprints, grouping, and regenerated 70/15/15 split manifests. NVIDIA RGB frames are extracted at intervals from selected cameras and converted to labeled JPEG. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

| Split | Images | Person images | Forklift images | Both | Person boxes | Forklift boxes |
|---|---:|---:|---:|---:|---:|---:|
| Train | 993 | 852 | 464 | 323 | 1,994 | 572 |
| Validation | 213 | 182 | 100 | 69 | 442 | 120 |
| Test | 213 | 183 | 99 | 69 | 422 | 114 |
| Total | 1,419 | 1,217 | 663 | 461 | 2,858 | 806 |

Four downloaded ZIP SHA-256 values and source URLs are pinned in `ai/configs/sources.json`. ZIP CRC, image decoding, normalized label validity, unique decoded-pixel hashes, and cross-split pHash differences were checked. Two source images had no target label. The sources do not give complete capture session identities for the still images. The grouping uses explicit aliases where available and a pHash distance threshold of seven. Latent scene overlap outside that criterion remains possible. Class completeness varies and the original images.cv provenance should be checked separately before republishing those original image files.

## Expanded dataset 722f3f79ca936afc

NVIDIA's material was downloaded anonymously at the pinned revision. Twenty-four camera recordings and six annotation files from scenes 008 through 013 were SHA-256 verified, with no depth data downloaded. Each camera contributes at most 200 distinct labeled time samples. The filtered archive mix contains 6,219 images, meeting the requested acquisition counts. The six warehouse groups stay intact across splits.

| Split | Images | Person images | Forklift images | Both |
|---|---:|---:|---:|---:|
| Train | 4,002 | 3,956 | 1,646 | 1,600 |
| Validation | 1,109 | 1,031 | 309 | 231 |
| Test | 1,108 | 1,030 | 308 | 230 |
| Total | 6,219 | 6,017 | 2,263 | 2,061 |

Scene grouping yields approximately 64.4/17.8/17.8 instead of the nominal 70/15/15 target. The selected NVIDIA source's Forklift observations are concentrated in two synthetic warehouse scenes. This expanded dataset and the 1,419-image baseline overlap. Expanded candidate evaluation excludes the original baseline’s training and validation images and their pHash neighbors. The two model evaluations still have different source compositions. Real CCTV and independent camera-specific evaluation remain necessary. The expanded manifests are under `data/expanded` and the download manifest is `data/metadata/smartspaces_downloads.json`.

## Other candidates and video

LOCO contains real logistics photos and forklift boxes, under CC0. It has no complete Person labels, so it was kept out of supervised training. Open Images has image-specific license verification requirements and COCO does not define a Forklift category. The reviewed Kaggle candidate did not add an independently verified source to this baseline. The Roboflow export pinned above was directly available without a key. [LOCO](https://github.com/tum-fml/loco) · [Open Images licensing](https://storage.googleapis.com/openimages/web/factsfigures_v7.html) · [COCO terms](https://cocodataset.org/#termsofuse)

The sample is **Logistics Forklift Operations**, Amanda Rae Moreno, USACE Logistics Activity, DVIDS 946396. The original MP4 is public domain as indicated by the publisher, subject to its public-use notice. The portal includes the publisher’s required endorsement notice and video credit. The original download is checked by SHA-256. The clip is unannotated for detection accuracy and is used as an independent runtime exercise. C++ creates synthetic exhibition scenarios separately. [Footage](https://www.dvidshub.net/video/946396/logistics-forklift-operations) · [DVIDS copyright and usage](https://www.dvidshub.net/about/copyright)
