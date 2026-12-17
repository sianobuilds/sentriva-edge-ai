FROM node:22.16.0-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ .
RUN npm run build

FROM debian:bookworm-slim AS native
ARG TARGETARCH
ARG ONNXRUNTIME_VERSION=1.18.1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl cmake ninja-build g++ \
    libopencv-dev libavformat-dev libavcodec-dev libavutil-dev libswscale-dev nlohmann-json3-dev \
    && rm -rf /var/lib/apt/lists/*
RUN set -eu; case "$TARGETARCH" in amd64) arch=x64 ;; arm64) arch=aarch64 ;; *) exit 1 ;; esac; \
    mkdir -p /opt/onnx; \
    curl -fsSL --retry 3 "https://github.com/microsoft/onnxruntime/releases/download/v${ONNXRUNTIME_VERSION}/onnxruntime-linux-${arch}-${ONNXRUNTIME_VERSION}.tgz" | \
    tar xz -C /opt/onnx --strip-components=1
WORKDIR /src
COPY CMakeLists.txt .
COPY edge-engine/ edge-engine/
RUN cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DONNXRUNTIME_ROOT=/opt/onnx && \
    cmake --build build --parallel 4 && ctest --test-dir build --output-on-failure

FROM python:3.11.12-slim-bookworm AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libopencv-core406 \
    libopencv-imgproc406 libopencv-imgcodecs406 libopencv-video406 libopencv-videoio406 libopencv-calib3d406 \
    libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt numpy==1.26.4 \
    onnxruntime==1.18.1 opencv-python-headless==4.10.0.84
COPY --from=native /opt/onnx/lib/ /opt/onnx/lib/
COPY --from=native /src/build/sentriva-engine /usr/local/bin/sentriva-engine
COPY --from=web /web/dist /app/frontend/dist
COPY backend/ /app/backend/
COPY ai/__init__.py ai/inference.py /app/ai/
COPY scripts/benchmark_models.py scripts/download_datasets.py /app/scripts/
COPY demo/scenarios/ /app/demo/scenarios/
RUN mkdir -p /var/lib/sentriva /app/demo/videos /app/models /app/reports /app/data \
    && chown -R 10001:10001 /var/lib/sentriva
ENV LD_LIBRARY_PATH=/opt/onnx/lib \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    SENTRIVA_STATE=/var/lib/sentriva \
    SENTRIVA_ENGINE=/usr/local/bin/sentriva-engine
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).close()"
CMD ["python", "-m", "uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000", "--ws", "websockets", "--workers", "1", "--no-access-log"]

FROM runtime AS cloudflare
COPY deployment/demo-bundle/ /app/
ENV SENTRIVA_PUBLIC=1

FROM runtime AS local
