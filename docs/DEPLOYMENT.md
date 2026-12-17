# Deployment

## Local CPU reference

```bash
bash scripts/run_local.sh
```

The default address is `http://127.0.0.1:8765`. The script uses the existing checked build or prepares it inside the checkout. Scratch data, local entities and signed-cookie keys use `runtime/`. Set `SENTRIVA_PORT` to use a different port. The portal and REST/WebSockets are same-origin when served by FastAPI. The frontend Vite development proxy targets `SENTRIVA_API` or its default `http://127.0.0.1:8000`.

## Linux service

`docker compose up --build` builds the React assets and C++ analysis engine in Linux stages and runs CTest during the build. It binds the resulting service to localhost. Mount the generated local `models/`, `reports/`, `demo/videos/` and optional `data/` directories. The state volume persists SQLite, configuration profiles and the session-signing key. Keep the service at one worker and one instance for channel ownership.

```bash
bash scripts/build_linux.sh linux/amd64 local sentriva-edge-ai:local
bash scripts/smoke_linux.sh sentriva-edge-ai:local
```

The build script accepts `linux/arm64` for the local target and selects the appropriate ONNX Runtime distribution. `.github/workflows/linux.yml` configures an amd64 build and native overspeed smoke test on GitHub Actions. This Mac has no Docker CLI or daemon. Linux execution and both image architectures remain to be tested. The deployed public replay uses the separate [Workers Free profile](WORKER_REPLAY.md).

## Public Linux with persistent storage

`scripts/prepare_public_bundle.py` stages the reviewed DVIDS source, a browser video, a native 244-frame replay and aggregate CPU/evaluation results. The staging directory carries a checksum manifest, weighs about 43 MiB on this checkout and excludes training images, weights and per-image evaluation cases. See the credit and usage notice on the portal. [DVIDS source](https://www.dvidshub.net/video/946396/logistics-forklift-operations)

Use `deployment/docker-compose.public.yml` on an authorized Docker host with inbound 80/443 and a DNS hostname. Provide `SENTRIVA_DOMAIN`, `SENTRIVA_SESSION_SECRET` and optional `SENTRIVA_ADMIN_TOKEN` as deployment secrets. Caddy terminates TLS. The named `state` volume persists events, configuration, and snapshots across container replacement on that host.

```bash
python3 scripts/prepare_public_bundle.py
docker compose --env-file .env -f deployment/docker-compose.public.yml up -d --build
python3 scripts/smoke_deployment.py https://YOUR_HOST --public-replay
```

The HTTP smoke test checks the public replay mode, media range requests, aggregate reports, live restrictions, a C++ synthetic overspeed event, SQLite retrieval and a JPEG snapshot. From an external network also inspect refreshing the portal mid-run, the three WebSockets, playback and state after restarting the deployment.

## Cloudflare replay preview

`deployment/cloudflare` uses a Worker and one named Durable Object to route same-origin HTTP and WebSocket requests to a Linux/amd64 container. The Worker validates the canonical origin and checks the container's replay and native-engine readiness. The container uses the upstream Durable Object scheduling API, has no outbound Internet access, and requests sleep after two minutes of inactivity. An open WebSocket can keep the Durable Object active. The app uses its local SQLite filesystem. Cloudflare container sleep or replacement can discard that filesystem, so retain events and settings on the persistent Linux profile for demos that require history across restarts. [Cloudflare architecture](https://developers.cloudflare.com/containers/concepts/architecture/), [container FAQ](https://developers.cloudflare.com/containers/faq/), [WebSocket lifecycle](https://developers.cloudflare.com/containers/examples/websocket/)

Cloudflare Containers requires Workers Paid, currently US$5/month with 25 GiB-hours memory, 375 vCPU-minutes and 200 GB-hours disk included. The CPU limit and provisioned memory/disk depend on the instance. `basic` allows 0.25 vCPU, 1 GiB RAM and 4 GB disk. The prepared `standard-2` allows 1 vCPU, 6 GiB RAM and 12 GB disk. At 720 active hours per month the plan plus memory and disk would be approximately US$11.93 for `basic` and US$45.78 for `standard-2`, before CPU use, network, and other platform charges. Actual CPU inference performance and the minimum usable instance have not been measured on Cloudflare. [Cloudflare Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/)

Local configuration validation requires no Cloudflare login or deployment.

```bash
npm --prefix deployment/cloudflare ci --no-audit --no-fund
WRANGLER_LOG_PATH="$PWD/.cache/wrangler-release.log" WRANGLER_SEND_METRICS=false npm --prefix deployment/cloudflare run validate
```

After approval and Cloudflare account access, build the release image and run its smoke test. Push to the account's Cloudflare managed registry, resolve its digest and replace the all-zero dry-run account and digest in `wrangler.jsonc`. Supply `SENTRIVA_ORIGIN` as the exact canonical HTTPS origin and `SENTRIVA_SESSION_SECRET` as a Worker secret of at least 32 characters. Deploy from `deployment/cloudflare` using `npx wrangler deploy` with the authorized account, then run the external validation above. [Managed image registry](https://developers.cloudflare.com/containers/guides/image-management/), [Worker secret management](https://developers.cloudflare.com/workers/configuration/secrets/)

```bash
bash scripts/build_linux.sh linux/amd64 cloudflare sentriva-replay:release
bash scripts/smoke_linux.sh sentriva-replay:release --public-replay
```

## Operations

- `GET /api/health` reports native runtime, usable model artifacts, and replay availability independently.
- `GET /api/system/diagnostics` provides session redacted diagnostic entries.
- RTSP is preconfigured in local admin mode using `SENTRIVA_RTSP_URL` and the exact literal address `SENTRIVA_RTSP_HOST`. The web API never accepts an arbitrary URL. The minimal macOS FFmpeg build supports RTSP/TCP and does not include a TLS transport provider.
- Uploaded MP4/MOV is size/duration limited, decoded for validation and expires after one day. Public writes and new sessions are rate limited. Configure the origin to match the dashboard hostname exactly.
- Back up the persistent volume and source-qualified deployment artifacts. Dataset images and training caches are excluded from the public image and mounts.
