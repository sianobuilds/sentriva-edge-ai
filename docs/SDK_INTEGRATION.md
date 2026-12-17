# Manufacturer SDK integration

Current state is **Pending Vendor SDK / Device Not Connected** for video adapter, NPU adapter, model conversion, event signal adapter, application packaging and hardware deployment.

| Required from manufacturer | Integration work |
|---|---|
| SDK and device reference kit, ARM architecture/ABI, toolchain, sysroot, startup and lifecycle | Cross-compile the C++17 target, test load/unload and watchdog behavior and create the vendor app package. |
| Video capture API, resolution, colorspace, pixel format, strides, timestamp clock/unit and shared memory | Implement VendorVideoSource. Preserve capture PTS, decoder lifetime, plane stride and memory ownership. Validate last-frame policy. |
| Supported operators and shapes, NPU model converter and quantization/calibration format | Implement VendorNPUInferenceEngine. Check grouped convolutions, activation lowering, Softmax and QDQ handling. Convert both candidates and inspect accelerator versus CPU fallback. |
| Event Signal API, acknowledgement model and allowed trigger frequency | Implement VendorEventSink. Map ACTIVE/CLEARED, debounce and local/retry delivery states. |
| App storage space, model installation, config and logs, resource monitoring | Implement VendorConfigurationStore and VendorDeviceMonitor. Validate SDK log retention, concurrent buffers and persistent settings. |
| Web resource hosting, authentication and networking configuration | Decide whether to package minimal static settings or route the portal through a separate service. |

`MockVendorSDKAdapter` is a test double. The PC reference currently uses LocalEventSink. For deployment, test repeatable distance calibration, correct forklift ground point per viewpoint, PTS monotonicity, frame drop and buffering, objective detection on held-out camera recordings, track stability and event timing during occlusion, camera vibration and changing lighting. Measure native process peak RSS, peak total camera memory and full app package size. Test camera restart and power-loss recovery, signaling latency and vendor support for app web hosting. The target limits are approximately 270 MB available memory and a recommended 60 MB app footprint.
