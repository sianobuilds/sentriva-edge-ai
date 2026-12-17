#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
export PYTHONPYCACHEPREFIX="$root/.cache/pycache"
mkdir -p .cache/include/nlohmann .cache/onnx
test -d .venv || python3 -m venv .venv
.venv/bin/python -m pip --disable-pip-version-check --cache-dir "$root/.cache/pip" install \
    -r ai/requirements.txt -r backend/requirements.txt cmake==3.31.6 ninja==1.11.1.3 httpx==0.28.1 pytest==8.3.4
case "$(uname -m)" in
    x86_64) ort_arch=x86_64 ;;
    arm64) ort_arch=arm64 ;;
    *) printf '%s\n' "Unsupported macOS architecture" >&2; exit 1 ;;
esac
if ! test -f .cache/onnx/include/onnxruntime_cxx_api.h; then
    ort_file="onnxruntime-osx-$ort_arch-1.18.1.tgz"
    curl -fL --retry 3 "https://github.com/microsoft/onnxruntime/releases/download/v1.18.1/$ort_file" -o ".cache/$ort_file"
    tar xzf ".cache/$ort_file" -C .cache/onnx --strip-components 1
fi
if ! test -f .cache/include/nlohmann/json.hpp; then
    curl -fL --retry 3 https://raw.githubusercontent.com/nlohmann/json/v3.11.3/single_include/nlohmann/json.hpp \
        -o .cache/include/nlohmann/json.hpp
fi
if ! test -f .cache/native/lib/cmake/opencv4/OpenCVConfig.cmake; then
    mkdir -p .cache/opencv-src
    curl -fL --retry 3 https://codeload.github.com/opencv/opencv/tar.gz/refs/tags/4.10.0 -o .cache/opencv-4.10.0.tar.gz
    printf '%s\n' 'b2171af5be6b26f7a06b1229948bbb2bdaa74fcf5cd097e0af6378fce50a6eb9  .cache/opencv-4.10.0.tar.gz' | shasum -a 256 -c
    tar xzf .cache/opencv-4.10.0.tar.gz -C .cache/opencv-src --strip-components 1
    .venv/bin/cmake -S .cache/opencv-src -B .cache/opencv-build -G Ninja \
        -DCMAKE_MAKE_PROGRAM="$root/.venv/bin/ninja" -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_INSTALL_PREFIX="$root/.cache/native" -DBUILD_LIST=core,imgproc,imgcodecs,videoio,calib3d,video \
        -DBUILD_TESTS=OFF -DBUILD_PERF_TESTS=OFF -DBUILD_EXAMPLES=OFF -DBUILD_JAVA=OFF -DWITH_IPP=OFF \
        -DWITH_ITT=OFF -DWITH_OPENCL=OFF -DWITH_PROTOBUF=OFF -DWITH_ADE=OFF -DWITH_TIFF=OFF -DWITH_WEBP=OFF \
        -DWITH_OPENJPEG=OFF -DWITH_OPENEXR=OFF -DWITH_JASPER=OFF -DWITH_AVFOUNDATION=ON
    .venv/bin/cmake --build .cache/opencv-build --parallel "${SENTRIVA_BUILD_JOBS:-8}"
    .venv/bin/cmake --install .cache/opencv-build
fi
if ! test -f .cache/ffmpeg/include/libavformat/avformat.h; then
    mkdir -p .cache/ffmpeg-src
    curl -fL --retry 3 https://ffmpeg.org/releases/ffmpeg-7.1.3.tar.xz -o .cache/ffmpeg.tar.xz
    printf '%s\n' 'f0bf043299db9e3caacb435a712fc541fbb07df613c4b893e8b77e67baf3adbe  .cache/ffmpeg.tar.xz' | shasum -a 256 -c
    tar xJf .cache/ffmpeg.tar.xz -C .cache/ffmpeg-src --strip-components 1
    (
      cd .cache/ffmpeg-src
      ./configure --prefix="$root/.cache/ffmpeg" --disable-programs --disable-doc --disable-debug --disable-autodetect \
          --disable-x86asm --disable-avdevice --disable-avfilter --disable-swresample --enable-shared --disable-static \
          --disable-everything --enable-avcodec --enable-avformat --enable-avutil --enable-swscale --enable-network \
          --enable-decoder=h264,hevc,mjpeg,mpeg4 --enable-parser=h264,hevc,mjpeg,mpeg4video \
          --enable-demuxer=mov,rtsp,rtp,sdp,mpegts --enable-protocol=file,tcp,udp,rtp
      make -j"${SENTRIVA_BUILD_JOBS:-8}"
      make install
    )
fi
.venv/bin/cmake -S . -B build -G Ninja -DCMAKE_MAKE_PROGRAM="$root/.venv/bin/ninja" -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_PREFIX_PATH="$root/.cache/native" -DONNXRUNTIME_ROOT="$root/.cache/onnx" \
    -DSENTRIVA_INCLUDE_ROOT="$root/.cache/include" -DSENTRIVA_FFMPEG_ROOT="$root/.cache/ffmpeg"
.venv/bin/cmake --build build --parallel "${SENTRIVA_BUILD_JOBS:-8}"
npm --prefix frontend ci --cache "$root/.cache/npm" --no-audit --no-fund
npm --prefix frontend run build
