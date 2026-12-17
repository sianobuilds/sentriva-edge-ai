# SENTRIVA Edge AI

Work inside this checkout. Preserve working behavior and the project name. Read PROJECT_SPEC.md, README.md and docs/PROGRESS.md before continuing. Record measured outcomes, remaining gaps and reproducible commands in docs/PROGRESS.md at each milestone. Run actual builds and tests after implementation.

The reference CPU build uses C++17 with OpenCV and ONNX Runtime. The web portal defaults to Japanese and consumes engine output. Keep live inference, recorded inference and deterministic synthetic tests distinct from input through storage and UI. Label samples, models, datasets and event provenance. Never fabricate detections, scores, test outcomes, hardware state or measured numbers. Keep vendor integration pending until the vendor SDK and hardware can be tested.

Confirm licenses and access before acquiring data or weights. Use explicit Person and Forklift annotations. Keep source footage and near-duplicates together during splitting. Exclude datasets with unclear terms, unreviewed pseudo labels from evaluation, and data, secrets and binaries from Git. Attribute third-party materials. Use free local resources unless the user approves a cost. Exported demonstration artifacts are subject to their source terms and do not carry a safety certification.

Verify the end-to-end path from real video and model to the C++ tracker and rules, SQLite and the portal. Independently exercise all five events, polygon changes, timing, event deduplication, configuration persistence, language switching, demo fullscreen and measured FP32/INT8. Report each unverified requirement explicitly. Keep credentials private, validate uploads and config, constrain concurrency, scope settings to a session and keep arbitrary RTSP URLs out of the public service.
