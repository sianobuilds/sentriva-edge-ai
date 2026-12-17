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
