# Portal captures

Chromium captured these screens in Japanese at 1440 × 900. The live-monitoring frame comes from native FP32 inference on the credited DVIDS sample. The collision, event detail, and exhibition captures show the deterministic test mode. The PNGs are local deliverables and are excluded from Git because some frames show people.

The [public Workers replay](https://sentriva-edge-ai-replay.siano-builds.workers.dev) now provides all nine screens. The local captures above document the native API portal. The public Chromium captures below document the browser analytics replay. Its video comes from the reviewed 1080p privacy derivative.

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

## Public browser replay

Captured from the local Workers preview at 1440 × 900 using the Playwright suite. Real video/model outputs remain immutable recorded inputs. Six fixture scenarios are marked synthetic and drive browser-side rules.

| Screen | File |
|---|---|
| ライブモニタリング | [01-monitor.png](public-replay/01-monitor.png) |
| 衝突予測 | [02-collision.png](public-replay/02-collision.png) |
| 検知エリア設定 | [03-zones.png](public-replay/03-zones.png) |
| 速度計測・キャリブレーション | [04-speed.png](public-replay/04-speed.png) |
| イベント設定 | [05-rules.png](public-replay/05-rules.png) |
| イベント履歴 | [06-history.png](public-replay/06-history.png) |
| AIモデル性能評価 | [07-models.png](public-replay/07-models.png) |
| デバイス管理 | [08-device.png](public-replay/08-device.png) |
| 展示会デモ | [09-demo.png](public-replay/09-demo.png) |

## Public browser replay · V2

The V2 captures are from the production replay build at 1440 × 900. The exhibition view uses the existing deterministic C++ fixture tracks and browser analysis results; it does not represent live camera inference. The recorded video and detection screens continue to use the same reviewed 1080p privacy derivative.

| Screen | File |
|---|---|
| ライブモニタリング | [01-monitor.png](v2/01-monitor.png) |
| 衝突予測 | [02-collision.png](v2/02-collision.png) |
| 検知エリア設定 | [03-zones.png](v2/03-zones.png) |
| 速度計測・キャリブレーション | [04-speed.png](v2/04-speed.png) |
| イベント設定 | [05-rules.png](v2/05-rules.png) |
| イベント履歴 | [06-history.png](v2/06-history.png) |
| AIモデル性能評価 | [07-models.png](v2/07-models.png) |
| デバイス管理 | [08-device.png](v2/08-device.png) |
| 展示会デモ · 3D倉庫 | [09-demo.png](v2/09-demo.png) |

```bash
npm --prefix frontend run build
SENTRIVA_CAPTURE=1 PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright" npm --prefix frontend run test:e2e
```
