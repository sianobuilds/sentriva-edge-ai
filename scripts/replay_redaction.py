"""Render the source-pinned privacy annotations without resizing or retiming frames."""
from bisect import bisect_right
from contextlib import contextmanager
from fractions import Fraction
import json
import math
import subprocess

import cv2


@contextmanager
def capture(path):
    video = cv2.VideoCapture(str(path))
    try:
        if not video.isOpened():
            raise RuntimeError(f"Cannot open video {path.name}")
        yield video
    finally:
        video.release()


def raster(video):
    return tuple(int(video.get(prop)) for prop in (cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT))


def rectangles(annotations, timestamp, size):
    width, height = size
    ref_width, ref_height = annotations["reference_size"]
    for region in annotations["regions"]:
        points = region["keyframes"]
        times = [point[0] for point in points]
        if not times[0] <= timestamp <= times[-1]:
            continue
        right = min(bisect_right(times, timestamp), len(times) - 1)
        start, end = points[right - 1], points[right]
        portion = (timestamp - start[0]) / (end[0] - start[0])
        x = start[1] + portion * (end[1] - start[1])
        y = start[2] + portion * (end[2] - start[2])
        rx, ry = region["radii"]
        left = max(0, math.floor((x - rx) * width / ref_width))
        top = max(0, math.floor((y - ry) * height / ref_height))
        right = min(width, math.ceil((x + rx) * width / ref_width))
        bottom = min(height, math.ceil((y + ry) * height / ref_height))
        if left < right and top < bottom:
            yield left, top, right, bottom


def obscure(frame, regions):
    for left, top, right, bottom in regions:
        patch = frame[top:bottom, left:right]
        # Downsample the patch before smoothing so individual facial features and lettering are discarded.
        coarse = cv2.resize(patch, (2, 3), interpolation=cv2.INTER_AREA)
        patch[:] = cv2.resize(coarse, (right - left, bottom - top), interpolation=cv2.INTER_CUBIC)


def check_timestamp(video, index, frame_rate, tolerance):
    timestamp = video.get(cv2.CAP_PROP_POS_MSEC) / 1000
    if not math.isclose(timestamp, index / frame_rate, abs_tol=tolerance):
        raise RuntimeError(f"Unexpected video PTS at frame {index}: {timestamp:.6f}s")
    return timestamp


def render(ffmpeg, source, output, annotation_file, source_sha256, trace):
    annotations = json.loads(annotation_file.read_text())
    if annotations["source_sha256"] != source_sha256:
        raise RuntimeError("Privacy annotations do not match this source")
    frame_rate = Fraction(*annotations["frame_rate"])
    frame_count = annotations["frame_count"]
    with capture(source) as video:
        size = raster(video)
        if not annotations["regions"] or not math.isclose(video.get(cv2.CAP_PROP_FPS), frame_rate):
            raise RuntimeError("Source does not match the reviewed privacy timeline")
        for frame in trace:
            if ((frame["width"], frame["height"]) != size or not 0 <= frame["frame_index"] < frame_count or
                    not math.isclose(frame["timestamp"], frame["frame_index"] / frame_rate, abs_tol=.0001)):
                raise RuntimeError("Replay trace does not match the source raster and frame timeline")
        width, height = size
        command = [ffmpeg, "-nostdin", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24",
                   "-s:v", f"{width}x{height}", "-framerate", str(frame_rate), "-i", "pipe:0", "-an",
                   "-map_metadata", "-1", "-map_chapters", "-1", "-pix_fmt", "yuv420p", "-c:v", "libvpx-vp9",
                   "-b:v", "6000k", "-maxrate", "7200k", "-bufsize", "14400k", "-crf", "26", "-cpu-used", "5",
                   "-row-mt", "1", "-threads", "4", "-fps_mode", "passthrough", str(output)]
        count = 0
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            while True:
                ok, frame = video.read()
                if not ok:
                    break
                timestamp = check_timestamp(video, count, frame_rate, .0001)
                obscure(frame, rectangles(annotations, timestamp, size))
                encoder.stdin.write(memoryview(frame).cast("B"))
                count += 1
            encoder.stdin.close()
            if encoder.wait() != 0:
                raise RuntimeError("FFmpeg failed to encode the selective redactions")
        if count != frame_count:
            raise RuntimeError(f"Expected {frame_count} source frames, read {count}")

    # WebM rounds these source timestamps to milliseconds.
    with capture(output) as video:
        if raster(video) != size:
            raise RuntimeError("Redacted video raster differs from the original")
        count = 0
        while video.grab():
            check_timestamp(video, count, frame_rate, .0006)
            count += 1
        if count != frame_count:
            raise RuntimeError(f"Expected {frame_count} output frames, decoded {count}")
    return width, height, frame_rate, frame_count
