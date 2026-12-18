# Development progress

## Phase 1 · Baseline and environment

The selected checkout at the start contained only an unborn Git repository on `main`, with zero commits or remotes. No existing files or UI could be verified or preserved. All implementation is in this checkout.

The host is Intel x86-64 macOS, 8 physical cores, 16 logical CPUs, 32 GB RAM, Intel UHD 630 and AMD Radeon Pro 5500M, with approximately 68 GiB free at start. System profiler reported hardware details despite sandboxed sysctl restrictions. System Python is 3.9.6 and Node is 24.21.0. Docker and Homebrew were absent from PATH. The reference build targets the CPU.

## Phase 2 · Sources and implementation in progress

Primary dataset candidates selected from author distribution and the original dataset export. Download and verification logs will be stored under `data/metadata/`. No model accuracy or camera support has been verified at this checkpoint.

## Phases 2–3 · Native inference and analytics

Downloaded, checksum-verified and processed 1,419 labeled images in the baseline. Trained a 2-class SSDLite MobileNetV3 Large detector on the local Intel CPU for 10 epochs. Exported and numerically checked ONNX FP32 and generated a static QDQ INT8 model with CPU profiling. Four archive checksums, group/pHash leakage checks and source terms are in the dataset manifest and card.

Native C++17 compilation and CTest passed. FFmpeg replaced the failing macOS AVFoundation MP4 path. Real DVIDS footage produced 244 analyzed frames with VIDEO_PTS and both classes on each model. Tracking, homography, relative CPA/TTC, polygons, measured line crossings, a state machine and local events connect in the native pipeline.

## Phases 4–5 · Portal, measured results and persistence

Nine portal tabs connected to REST/WebSocket, Japanese default and English/Korean selectable. The dashboard shows native JPEG/overlays or original-video replay, rule updates, source-isolated geometry, measured benchmarks and persisted SQLite events/snapshots. The compact interface uses upper navigation and a video-first working area.

Verified real inference → native tracking → real SQLite event and snapshot, synthetic replay of all five event types, local upload, model switch, application config reload, cross-session isolation and Python/C++ detection agreement. The native model metrics and Python benchmark reports are actual local CPU outputs. QDQ is mixed precision and was slower on this x86-64 host.

## Phases 6–8 · SDK, test and deployment

The native vendor test adapter is a mock. Docker and Compose plus a persistent TLS proxy configuration are ready for an authorized Linux host. This Mac has no container daemon. No host, domain, service credentials, paid resource or vendor camera was created or used.

Core benchmark checkpoint is the 10-epoch baseline. The expanded SmartSpaces 2026 acquisition and preprocessing finished. Six synthetic warehouse sessions and 24 camera recordings supplied 4,800 extracted frames. The combined dataset contains 6,219 images. A separate CPU continuation completed one full epoch over the expanded training split. The portal baseline and its held-out metrics remain preserved. Current detailed checks and unverified behaviors are recorded in [TEST_REPORT.md](TEST_REPORT.md). The runnable baseline artifacts are generated files in this checkout and omitted from Git as required.

Final Chromium suite passed 8/8, including saved homography, collision coordinates, browser replay through the WebM derivative and a new CPU benchmark triggered by the portal. Verified local startup at port 8765. No public server was provisioned.

The expanded FP32 candidate finished a CPU epoch over 4,002 training images. Previously seen baseline train/validation images were excluded from the final expanded evaluation. The candidate reached AP50 32.55% and mAP50–95 19.28% on 839 images and remains separate from the registered baseline. Native RTSP/TCP verified both classes at 960×540 and 15 FPS in a local loopback test. The original 59.94 FPS RTSP case incurred upstream drops.

## Continuation · Event delivery and interrupted sessions

Process inspection found no active training job. The baseline epoch-10 checkpoint and expanded epoch-1 checkpoint loaded with optimizer state. The active FP32/QDQ INT8 models, the expanded export, checkpoints, and existing benchmark and evaluation reports matched their initial SHA-256 hashes after development and tests. The existing SQLite database was backed up locally before startup recovery.

The event WebSocket now sends ordered transitions for simultaneous alerts and resynchronizes recent records from SQLite on reconnect. A backend restart marks stale active events as interrupted without inventing an end time. The Japanese portal, English and Korean translations, and CSV export expose the lifecycle state. An integration run reproduced a native configuration race during startup. Reading the file modification marker before reading the configuration eliminated that failure in the rebuilt integration suite.

The local portal on port 8765 reported both the native engine and models available. Playwright runs on port 8766 with a separate SQLite database and benchmark output directory. The final rebuilt stack passed CTest 1/1, backend integration 17/17, the frontend production build, and Chromium 9/9. The Chromium suite includes simultaneous alerts, reload, live event detail updates, and the benchmark action.

Reproduction commands are `.venv/bin/cmake --build build --parallel 4`, `.venv/bin/ctest --test-dir build --output-on-failure`, `.venv/bin/python -m pytest -q tests/integration`, `npm --prefix frontend run build` and `PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright" npm --prefix frontend run test:e2e`.

Full expanded training, physical camera and NPU qualification, Linux container and ARM execution, and public-host verification remain pending.

## Release verification · 2026-12-17

Verified the existing checkpoint, ONNX exports, original benchmark files and model evaluation against their recorded SHA-256 hashes after the release run. The Japanese portal was exercised in Chromium and all nine captures were saved to `screenshots/`. Fixed active-source seeking, stale prior-run speed and exhibition results, and the model control's accessible name. Reset now stops the current synthetic run, releases its channel and clears its preview while retaining SQLite history.

Native CTest passed 1/1. The post-change integration run passed 17/17 in 49.07 seconds. TypeScript and Vite built successfully. Chromium passed 11/11 in 40.9 seconds, including real FP32 and INT8 detections, device restart and diagnostics, and two overspeed laps with a saved JPEG. The local demo is served at `http://127.0.0.1:8767`. Separate public-mode loopback tests verified WebM byte ranges, native tracks over the replay via WebSocket in Chromium, aggregate-only model reports, live-mode restriction, and the native overspeed-to-SQLite-to-JPEG path.

The isolated benchmark started from the portal measured 11.11 ms FP32 mean and 26.43 ms INT8 QDQ mean for 64 samples, 12 warm-ups, and two threads. The baseline benchmark remains available alongside the held-out AP50 of 70.75%/70.50% and mAP50–95 of 42.30%/41.57%, respectively. The new run JSON files are in `reports/benchmarks/release/`.

`python3 scripts/prepare_public_bundle.py` produced the 10-file, 244-frame replay bundle with its checksum manifest. `WRANGLER_SEND_METRICS=false npm --prefix deployment/cloudflare run validate` bundled the Durable Object Worker without a published deployment. `bash scripts/build_linux.sh linux/amd64` reached Docker Buildx and stopped because Docker is absent. Added a Linux workflow and an executable HTTP smoke procedure to test the container on a Docker host. Paid Cloudflare activation, hosting credentials, external verification and camera/ARM qualification remain open. See [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) and [DEPLOYMENT.md](DEPLOYMENT.md) for reproduction and remaining coverage.

## Portfolio release · 2026-12-17

Re-ran the baseline FP32 and INT8 ONNX test inference on all 213 holdout images. The two `models` objects in the regenerated and original metric reports matched. Checked the original checkpoint, model, benchmark and evaluation hashes after the rerun. No training was performed. Verified all nine existing Chromium PNGs and organized their links in the screenshot index. The updated production portal build and CTest 1/1 passed. The existing nine-tab portal passed all 11 Chromium tests in 40.8 seconds.

The separate Workers Free profile serves a silent, full-frame mosaicked WebM and 244 previously recorded FP32 detection frames with tracks. It publishes aggregate test and benchmarking results and supplies client-local overlay and polygon preferences. The normal Vite build still serves the existing nine-page application. The free Worker does not require Docker, remote inference or an active connection to this Mac. [Portfolio report](PORTFOLIO_TECHNICAL_REPORT.md), [Workers profile and media provenance](WORKER_REPLAY.md)

Deployed Worker version `7957a85c-b48d-4109-aa63-2082a1a077ce`. Wrangler's local public profile passed 2/2 Chromium checks. A separate logged-out browser run against the published HTTPS URL passed 2/2 in 12.5 seconds. Verified 244 trace frames with Person and Forklift, video playback, seek past 20 seconds, overlay controls, model results, Japanese/English/Korean navigation, and saved configuration after a reload. A browser-local media URL made seeking independent of HTTP Range support. A fixed entry path and `Cache-Control: no-store` on HTML resolved asset version mismatches observed during the first rollout. [Public demo](https://sentriva-edge-ai-replay.siano-builds.workers.dev)

Configured `origin` for the supplied GitHub address. The authenticated repository lookup returned 404. The personal account credential includes repository and workflow scopes. Repository creation and push await the requested approval.

Reproduction commands are `.venv/bin/python scripts/evaluate_model.py --split test --output-dir .cache/portfolio-evaluation`, `bash scripts/build_worker_replay.sh`, and the public Playwright command in [WORKER_REPLAY.md](WORKER_REPLAY.md).

## Public replay quality update · 2026-12-17

Reviewed the DVIDS asset's Public Domain label, commercial use notice, and privacy and non-endorsement conditions. Replaced full-frame pixelation with source-pinned keyframes that obscure the two workers' faces and identifying helmet details. Restored the source's 1920×1080 raster and 60000/1001 frame rate. The new silent WebM is 19,469,766 bytes. Its 1,464 frames preserve the timeline at WebM's millisecond precision. The maximum annotated area is 5.1% of a frame. Six sampled frames measured 36.52–39.13 dB luma PSNR outside the masked areas. All published fields in the 244 inference frames matched the existing C++ trace, and checkpoint and model hashes verified. No inference rerun or training was needed for this display-only derivative.

The replay and normal Vite builds, native CTest 1/1, and Wrangler local Chromium 2/2 passed. Added a browser check for the decoded 1080p raster and a seek test that compares drawn boxes, tracking IDs, and confidence labels against the recorded frame. Reproduce with `bash scripts/build_worker_replay.sh` and the public Playwright command in [WORKER_REPLAY.md](WORKER_REPLAY.md).

Redeployed the existing Worker as version `5dd60869-1ae1-45ad-8693-b0faaa8e3d1a`. Both external Chromium tests passed in 18.0 seconds. Inspected public playback at 2.045 and 20.545 seconds, and verified that the WebM downloaded over HTTPS matched the locally reviewed asset byte for byte. [Public demo](https://sentriva-edge-ai-replay.siano-builds.workers.dev)

## Public analytics expansion · 2026-12-18

Preserved the existing FP32/INT8 ONNX models, existing data, C++ engine, FP32 source trace and selectively redacted 1920×1080 video. No training or model replacement was performed. The public bundle now includes separate immutable FP32 and INT8 result traces plus six named native synthetic fixtures. It serves all nine Japanese-first tabs and uses browser-local settings, analytics and event history; the public origin never calls the local backend. Added selectable inference source, playback/time controls, tracked-object list, collision pairs and reasons, polygon presets/editor, timestamp-driven speed measurement, five configurable event rules, browser/recorded provenance filters, JSON/CSV, actual report charts, a 1080p detection sample from the approved derivative, and target-vs-measured device status.

Implemented a TypeScript browser reference for the same CPA/TTC, homography, polygons, speed-line interpolation and event lifecycle as C++. `bash scripts/test_browser_analytics.sh` matched 61 frames for each of six C++ fixtures and 244 frames from native INT8 inference, including event ID tracks and timings, speed readings and pair metrics within 1e-5. The sample fixture results were Normal 0 events, Collision 1, Pedestrian intrusion 1, Forklift intrusion 1, Loading conflict 2 and Overspeed 1. C++ test outputs are reused as the simulation inputs; no random synthetic track generation was added.

Verification after implementation: native CTest 1/1; backend integration 17/17; browser analytics/native parity 7 input sequences; local Workers Chromium 5/5; deployed external HTTPS Chromium 5/5. Playwright captured nine public screens at `screenshots/public-replay/`. The public Worker remains on Free static assets and hosts the reviewed 19,469,766-byte silent WebM. External browser verification exercised navigation, Korean/English/Japanese translation, the decoded 1920×1080 raster, recorded box/ID/confidence alignment, polygon editing, speed threshold, event filtering and settings reload.

The final public deployment is Worker version `682cc9a3-9fc7-4cff-bb0a-55dfba128751`: [SENTRIVA public demo](https://sentriva-edge-ai-replay.siano-builds.workers.dev). Its browser rules operate on recorded detections and C++ fixtures. It does not provide live camera inference, SQLite, REST/WebSocket server, ARM or NPU. The local Linux/ARM camera profile, physical calibration/route survey and vendor SDK integration remain unverified. `npm` reports the replay bundle is 728.78 kB minified (217.70 kB gzip), below the individual Workers asset limit but above Vite's default chunk warning threshold.

Reproduction: `bash scripts/test_browser_analytics.sh`; `npm --prefix frontend run build`; `PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright" npm --prefix frontend exec -- playwright test --config frontend/playwright.replay.config.ts`; set `SENTRIVA_REPLAY_URL=https://sentriva-edge-ai-replay.siano-builds.workers.dev` for the public run; then `.venv/bin/ctest --test-dir build --output-on-failure` and `.venv/bin/python -m pytest -q tests/integration`. See [Worker replay details](WORKER_REPLAY.md), [technical report](PORTFOLIO_TECHNICAL_REPORT.md), and [nine captures](../screenshots/README.md).

Published the implementation and nine screenshots to the configured GitHub repository. Commit `b5f71bd` was pushed to `origin/main` after HTTPS deployment and test verification.

## Public replay V2 UI/UX and 3D test scene · 2026-12-18

Preserved the existing models, datasets, native traces, C++ engine and five browser-rule implementations. Added a Three.js 0.187.0 (MIT) warehouse scene loaded as a separate on-demand bundle. Warehouse assets are constructed locally (aisle floor and lines, rack frames/pallet loads, forklift vehicle, worker, fixed CCTV unit); no third-party media is introduced. The selected scenario's C++ track positions, IDs, trails, pair predictions, event time, zones and measurement lines drive the render. Camera selectors switch isometric, top, CCTV and tracked-object views. Coordinates remain relative to the normalized test scene, not surveyed metres. Synthetic scenario state remains explicitly marked.

Reworked monitoring into a single 2D video workspace with one transport, source/model and timestamp metadata, compact people/forklift/event counts, object confidence and pair risk, event list, overlay toggles and a single event timeline. The exhibition page selects the normal C++ fixture when first opened, exposes each of six fixtures once, and shows compact per-rule state and track telemetry. Japanese, Korean and English labels were added for new controls and state labels. `screenshots/v2/` contains fresh 1440 × 900 captures for all nine pages.

Verification: production Vite build succeeded. Worker replay build succeeded using the pinned, already-reviewed 1920 × 1080 redaction derivative; no video reprocessing or model training was done. `scripts/test_browser_analytics.sh` still reports exact browser/native matches for six 61-frame C++ fixtures and the 244-frame INT8 record. Public Playwright V2 passed 2/2: all nine Japanese pages and three languages rendered/captured without page errors; the 3D canvas and camera controls worked; selecting the collision fixture and seeking to its recorded time produced the computed warning overlay and ACTIVE rule state. The existing all-page and polygon tests passed. The speed replay regression still fails because its test tries to seek the ReplayStage while the video element remains disabled/not ready; investigate this legacy test setup before claiming full-suite PASS. Monitor and exhibition captures fit the 1440 × 900 viewport. The V2 bundle was deployed to the existing Worker URL as version `57b8dad7-65ba-4b2b-86be-e107fe9e5eee`; external HTTPS tests verified all nine screens and 3D collision interaction.

Reproduce with `npm --prefix frontend run build`, `SENTRIVA_REVIEWED_REPLAY="$PWD/.cache/replay-privacy/public.webm" bash scripts/build_worker_replay.sh`, and `SENTRIVA_REPLAY_URL=http://127.0.0.1:8888 frontend/node_modules/.bin/playwright test --config=frontend/playwright.replay.config.ts frontend/replay-tests/v2-visual.spec.ts` while serving `deployment/cloudflare/site` on port 8888. See [V2 capture index](../screenshots/README.md#public-browser-replay--v2) and [Worker replay scope](WORKER_REPLAY.md).
