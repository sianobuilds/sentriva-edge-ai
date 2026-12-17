# Portal captures

Chromium captured these screens in Japanese at 1440 × 900. The live-monitoring frame comes from native FP32 inference on the credited DVIDS sample. The collision, event detail, and exhibition captures show the deterministic test mode. The PNGs are local deliverables and are excluded from Git because some frames show people.

The [public Workers replay](https://sentriva-edge-ai-replay.siano-builds.workers.dev) uses the separate redacted three-tab profile. These captures document the nine-tab local portal.

| Screen | File |
|---|---|
| ライブモニタリング | [01-live-monitoring.png](01-live-monitoring.png) |
| 衝突予測 | [02-collision-prediction.png](02-collision-prediction.png) |
| 検知エリア設定 | [03-zone-editor.png](03-zone-editor.png) |
| 速度計測・キャリブレーション | [04-speed-calibration.png](04-speed-calibration.png) |
| イベント設定 | [05-event-settings.png](05-event-settings.png) |
| イベント履歴 | [06-event-history.png](06-event-history.png) |
| AIモデル性能評価 | [07-model-evaluation.png](07-model-evaluation.png) |
| デバイス管理 | [08-device-management.png](08-device-management.png) |
| 展示会デモ | [09-exhibition-demo.png](09-exhibition-demo.png) |

```bash
npm --prefix frontend run build
SENTRIVA_CAPTURE=1 PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright" npm --prefix frontend run test:e2e
```
