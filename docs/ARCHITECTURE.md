# Architecture

```mermaid
flowchart LR
    S["MP4 · webcam · managed RTSP · image"] --> D["C++ capture · FFmpeg/OpenCV"]
    D --> O["ONNX Runtime CPU · letterbox · NMS"]
    X["Deterministic native test trajectories"] --> T["Kalman · IoU/distance association"]
    O --> T --> G["Ground projection · relative fallback"]
    G --> R["CPA/TTC · polygon · A/B crossing"]
    R --> E["Event state machine · LocalEventSink"]
    E --> F["Native NDJSON · frame JPEG · timestamps"]
    F --> A["FastAPI process supervisor"]
    A --> DB["SQLite configuration, events, snapshots, metrics"]
    A --> W["React portal · REST and WebSockets"]
    W --> DB --> C["Atomic session-scoped configuration"]
    C --> R
    P["Stored native trace and source video"] --> W
```

## Native interface

`edge-engine/include/sentriva.hpp` contains interfaces for video, inference, tracking, calibration, collision, zones, speed, event output, settings and device monitoring. Core tests link OpenCV and the analytics library. Production-style reference CLI links the FFmpeg libraries and ONNX Runtime. FFmpeg provides presentation timestamps for decoded files and supported RTSP streams. The local webcam path uses OpenCV VideoCapture and arrival time for ordering. Camera speed needs trustworthy capture timestamps.

The synchronous native path processes one frame at a time and reports application queue depth zero. Timestamp sampling caps analysis to 10 FPS by default and reports sampled-out frames. The FFmpeg decoder and OS may buffer internally. The WebSocket gives clients the latest complete frame. Slow clients time out and published JPEGs have a maximum image edge of 960 pixels. It takes a separate vendor timing study to establish bounded end-to-end latency on ARM.

The tracking and geometry layers use source-normalized coordinates. Homography accepts four or more correspondences, checks conditioning and rank-related geometry, and limits projection to the reference convex hull. Pixel-space predictions use relative normalized units. With calibrated tracks, the engine estimates ground velocity from measured frame times and a smoothed displacement. CPA is the closest approach inside the horizon. TTC solves the time at which relative motion enters the configured circular envelope. Speed uses an interpolated crossing timestamp on each discrete line segment, a consistent forklift ID and user-entered path distance.

## Persistence and modes

The browser receives a signed, HttpOnly session cookie. SQLite stores revisions and per-source geometry. Switching from a synthetic scenario to real footage restores that footage's geometry profile and avoids transferring synthetic calibration to measured coordinates. One service worker owns the global analysis channel. The backend writes configurations via atomic rename, the C++ process reloads changes while processing, and the frame identifies the applied revision.

The native event state machine deduplicates alerts using type, geometry and track IDs. Its transitions persist as one SQLite record per event, with an optional JPEG and exact activation tracks. Event wall time is the service's persistence time. Inference and speed continue to use media PTS. The recorded replay uses the source timeline and a browser-compatible WebM transcode of the same frames and does not duplicate live event records.

The event WebSocket sends a snapshot of the latest 30 persisted records on connection and then sends updates in sequence. A bounded 128-update queue per session retains transitions between polls. If a connection falls behind the queue, it receives a fresh SQLite snapshot. After an unclean restart, open events from interrupted runs are marked interrupted with their end time and duration left unknown.

Source and geometry controls are versioned. In-device use can replace OpenCV video, ONNX, file config and local sink with manufacturer adapters. The Python portal and training stack live outside the camera target.
