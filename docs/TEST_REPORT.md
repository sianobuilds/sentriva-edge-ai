# Test report

## Environment and commands

Intel x86-64 macOS, 8 physical and 16 logical CPU cores, 32 GB system RAM. OpenCV 4.10.0, FFmpeg 7.1.3, ONNX Runtime CPU 1.18.1, PyTorch 2.2.2, Python 3.9.6 and Node 24. CUDA/MPS reported unavailable.

| Check | Observed result |
|---|---|
| `cmake --build build --parallel 8` and `ctest --test-dir build --output-on-failure` | Native build successful. CTest 1/1 covering IoU, track continuity and expiry, homography, CPA/TTC, overlapping zones, line speed and event timing. |
| `python -m pytest -q tests/integration` | 17 passed. Seven scenario conditions, FP32 and INT8 native video, event and snapshot persistence, configuration hot reload and restart, validation and cookie isolation, replay, profile separation, upload and model switch, Python/C++ image parity, overlapping event delivery, reconnection, and interrupted event recovery. |
| `npm --prefix frontend run build` | TypeScript and Vite succeeded. Built portal served by local Uvicorn on port 8765. |
| Playwright Chromium | 11/11 passed in 40.9 seconds. Real FP32 and INT8 tracking, Japanese settings, event details, mode filter and CSV/JSON export, fullscreen, loop/reset, saved calibration, Korean and English navigation, replay sync and seek, device diagnostics and restart, and a fresh CPU benchmark were checked. The suite uses an isolated database and benchmark directory. |
| `python scripts/run_ai_pipeline.py --resume --quick --epochs 10` | Real checkpoint resume, FP32 export, confirmed QDQ, validation/test, CPU benchmark and a 244-frame native inference replay all succeeded. |

## Model comparison on 213 held-out labeled images

| Metric | FP32 | INT8 QDQ |
|---|---:|---:|
| Size | 8.96 MB | 2.98 MB |
| Test AP50 | 70.75% | 70.50% |
| Test mAP50–95 | 42.30% | 41.57% |
| Graph mean, P50, P95 | 30.54, 26.15, 52.60 ms | 125.92, 119.12, 212.33 ms |
| Graph inference FPS | 32.74 | 7.94 |
| Python reference peak RSS | 396.66 MB | 434.93 MB |
| Native process peak sampled RSS | 192.87 MB | 211.68 MB |
| Native source decoding + analysis FPS, unpaced | 14.79 | 11.15 |
| Native detections on DVIDS clip, Person / Forklift | 139 / 204 | 133 / 203 |

The release browser's benchmark action measured FP32 at 11.11 ms mean and INT8 QDQ at 26.43 ms mean, with 64 samples, 12 warm-ups, two threads and 320 × 320 inputs. The table retains the original benchmark run. Different host load can change inference latency. Both runs measured higher INT8 latency on this Intel CPU. [Release FP32](../reports/benchmarks/release/benchmark_fp32.json), [Release INT8](../reports/benchmarks/release/benchmark_int8.json)

The table uses the retained latest graph reports at the start of the continuation. Graph benchmarks sample 64 actual test images per format, after 12 warm-up runs, with two ORT CPU threads. An earlier run measured 9.32 ms FP32 and 22.65 ms INT8 mean latency, illustrating the variation across runs on this host. The native run used the original 1920 × 1080 source at 59.94 FPS, selected 244 frames by video PTS and counted 1,220 frames skipped by the 10 FPS sample policy. The two detection counts are per-frame outputs. The independently captured sample has no frame-level detection ground truth and these counts do not express clip accuracy.

The local executable and its full installed dylib set plus both models occupy 60.07 MB on this Mac, excluding symbol files and the web stack. The same set with only INT8 is 51.11 MB. These are PC reference measurements. Camera package size and memory remain pending vendor hardware. [Graph FP32](../reports/benchmarks/benchmark_fp32.json), [graph INT8](../reports/benchmarks/benchmark_int8.json), [native](../reports/benchmarks/native_cpu.json), [evaluation](../reports/evaluation/metrics.json).

## Expanded-data trial and RTSP transport

The separate expanded experiment completed a 301.75-second CPU epoch over 4,002 images, warming from the 10-epoch checkpoint with the backbone frozen. After excluding 269 test images matching the earlier training or validation manifests, the exported FP32 candidate evaluated 839 images. AP50 was 32.55% and mAP50–95 was 19.28%. This holdout is dominated by synthetic Person footage with 41 Forklift boxes. The test conditions differ from the portal baseline. [Expanded evaluation](../reports/evaluation/expanded/metrics.json)

The native RTSP/TCP loopback test processed 35 frames of the real sample at 960×540 and 15 FPS, with 33 Person and 35 Forklift detections and VIDEO_PTS. The 1920×1080 original at 59.94 FPS produced both classes and upstream drops and decoder warnings. [RTSP result](../reports/benchmarks/rtsp_loopback.json)

## Items requiring further verification

- Physical webcam and authenticated manufacturer RTSP source clocks need camera access. Native RTSP/TCP transport passed locally. Camera credentials and actual video hardware were unavailable.
- Fixed high-angle real camera footage with measured ground control points, surveyed forklift lane distances and independently annotated near-miss events remains unavailable. The montage sample establishes feature integration. All five hazard conditions have explicit C++ synthetic tests.
- No real miniature recordings or dedicated miniature model. The exhibition option uses the deterministic miniature test scenario.
- Linux Docker/ARM binary execution, NPU model conversion and operator fallbacks, camera memory and packaging, authenticated device connectivity and signal hardware remain pending. The Workers static replay was separately verified over external HTTPS; it does not expose the local backend/WebSocket service.

## Public browser analytics replay · 2026-12-18

The existing Cloudflare Workers Free URL now serves all nine Japanese-first pages. Chromium local preview passed 5/5 tests. Chromium against the deployed HTTPS URL passed 5/5 tests. It exercised all tabs and language changes, playback and overlay-to-trace geometry, polygon editing, session-persistent rules, speed-line events, filtering and export. Nine external-page screenshots are in `../screenshots/public-replay/`.

The browser engine consumed identical C++ tracked input: six existing 61-frame C++ fixtures and the 244-frame INT8 inference trace on the real clip. All per-frame pair classifications and distances, homography status, speed readings, active event counts, event start/confirmation/release times and object IDs matched the C++ reference within 1e-5 where applicable. The fixture outputs covered the normal case and the five event types; loading conflict produced two distinct records. Dynamic collision threshold and speed-limit changes were also verified. Browser-created events carry browser provenance and remain in the visitor's local storage. Fixture source mode is explicitly identified.

The uploaded video hash remains the reviewed 19,469,766-byte, silent 1920×1080 privacy derivative. The real trace has 244 frames with timestamps tied to video PTS; recorded detections and model reports are not regenerated or mutated. Worker version `682cc9a3-9fc7-4cff-bb0a-55dfba128751` serves the final build at the existing public URL. The Worker does not run the C++ engine, Python API, SQLite or live inference. ARM, vendor SDK and NPU remain untested.
