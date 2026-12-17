# Demo verification against PROJECT_SPEC.md

Release verification on 2026-12-17 used Intel macOS, the existing 10-epoch two-class model and the existing labeled test set. The baseline and expanded checkpoints, model exports, original evaluation and baseline benchmark files retained their recorded SHA-256 digests. This release run performed inference and benchmarking without further training.

| Specification | Observed verification |
|---|---|
| §15 ライブモニタリング | Chromium played the DVIDS sample. The inference WebSocket supplied valid boxes and positive track IDs for Person and Forklift on both FP32 and INT8. The overlay toggle, pause/resume, precision change and stop worked. WebM replay used original media time in a separate browser test. Local upload and native RTSP loopback have independent coverage. |
| §16 衝突予測 | The portal displayed a tracked Person/Forklift pair and the TTC field during the C++ collision scenario. The actual clip supplied tracked pairs. Native algorithm tests exercise CPA, earliest envelope intersection, separation, and insufficient tracking state. No collision ground truth was established for the DVIDS sample. |
| §17 検知エリア設定 | Chromium created and renamed a polygon and recovered its normalized vertices after reload. Integration tests verified hot reconfiguration and simultaneous overlapping alerts. A real forklift entering a configured zone created a SQLite event and a JPEG capture with live provenance. |
| §18 速度計測・キャリブレーション | Chromium edited A/B measurement lines and the speed limit and verified, stored and reloaded four world points. The native overspeed scenario exceeded its preset limit. HTTP/Chromium verified the stored JPEG. An on-site surveyed distance and camera timestamp comparison remain pending. |
| §19 イベント設定 | Chromium changed and saved the collision confirmation interval and read it back via the API. Scenario tests cover confirmation, release, and deduplication. |
| §20 イベント履歴 | Chromium opened the event detail, observed the event close, filtered by mode, and exported CSV and JSON. Integration tests cover SQLite lifecycle, overlaps, scope isolation, reconnection, and recovery of interrupted events. |
| §21 AIモデル性能評価 | Chromium read the measured model comparison and triggered a new two-model CPU benchmark. The original held-out report has 213 labeled images and includes class metrics and curves. |
| §22 デバイス管理 | Chromium viewed actual runtime and device status, exported and imported configuration, changed the model, restarted an analysis run and refreshed diagnostics. Japanese, Korean and English navigation and persistence were checked. |
| §23 展示会デモ | Chromium entered browser fullscreen, rendered C++ collision output, triggered an overspeed event twice with loop enabled, and reset without losing history. The seven presets include a synthetic miniature case. |
| §§24–29 Modes, SDK, and verification | The API, portal and events identify live inference, recorded inference and deterministic synthetic test mode. CTest passed 1/1, integration passed 17/17, the TypeScript/Vite build succeeded, and Chromium passed 11/11. An independent public-mode Chromium check on loopback rendered stored native tracks over the replay video. The vendor adapter remains a mock. |
| §§30, 34 Deployment and model pipeline | Added a repeatable Linux container build and HTTP smoke test, a GitHub Actions workflow, and public replay bundle generation. Wrangler bundled the Durable Object Worker in a dry run. Actual Linux image builds, ARM execution and external network checks await a container host. The existing AI artifacts are preserved. |

The browser captures are indexed in [screenshots/README.md](../screenshots/README.md). Measured quality and throughput are in [TEST_REPORT.md](TEST_REPORT.md). See [DEPLOYMENT.md](DEPLOYMENT.md) for public profiles and [SDK_INTEGRATION.md](SDK_INTEGRATION.md) for manufacturer handoff.

## Remaining validation and scope

- Physical webcam, manufacturer RTSP timestamps, actual miniature footage, surveyed speed, and real-scene collision ground truth remain unverified. The browser suite uses Chromium on macOS. Separate manual coverage of every filter and overlay permutation, other browsers, and live camera UI controls remains open.
- The Intel reference detector evaluates an SSDLite MobileNetV3 Large model at 320 × 320. The project has no new 416/640 resolution comparison, 30–100 epoch training result or factory acceptance data. The existing expanded-data trial has a separate one-epoch candidate. [MODEL_CARD.md](MODEL_CARD.md) and [DATASET_CARD.md](DATASET_CARD.md) describe both sets and their limitations.
- Public release includes source-attributed recorded detections, aggregate metrics and synthetic analysis. Redistribution clearance for the derived ONNX weights remains pending. The Cloudflare preview uses ephemeral state. A persistent Linux volume is the prepared option for retaining events and settings across service or host restarts.
- Linux/amd64 and Linux/arm64 builds, container timing, and the external network test remain open. This checkout has no Docker runtime or authorized provider endpoint. The SDK, NPU converter, and physical camera tests require vendor materials and hardware.
- SENTRIVA is a PoC. On-site hardware, calibrated geometry, real timestamp integrity and safety performance require independent validation before operational use.

## Public analytics replay · 2026-12-18

The earlier §30 status above describes the Linux container track. The existing Free static Worker has since been deployed and verified separately over public HTTPS. Its 9-tab browser reference uses immutable existing FP32/INT8 inference records and six native C++ synthetic fixtures. Browser recalculation was matched with the native C++ results on those same frame inputs. The public screenshots and updated deployment scope are in [screenshots/README.md](../screenshots/README.md) and [WORKER_REPLAY.md](WORKER_REPLAY.md). Local CTest passed 1/1, integration 17/17, browser parity covered 7 input sequences, and local and external Chromium each passed 5/5. The Worker version is `682cc9a3-9fc7-4cff-bb0a-55dfba128751`.

The static replay still does not execute the Linux container or expose SQLite/WebSockets. No live inference, physical camera, ARM, vendor SDK, or NPU result is claimed. Those items and Linux container execution remain pending.
