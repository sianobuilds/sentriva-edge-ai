import asyncio
import os
from pathlib import Path
import re
import shutil
import uuid

from fastapi import HTTPException

from backend.services.assets import STATE

MAX_BYTES = 64 * 1024 * 1024
MAX_DURATION = 120
TYPES = {"video/mp4", "video/quicktime", "application/octet-stream"}


async def receive(request, filename, session):
    name = Path(filename).name
    if name != filename or Path(name).suffix.lower() not in {".mp4", ".mov"}:
        raise HTTPException(415, "Only MP4 or MOV video is accepted")
    if request.headers.get("content-type", "").split(";")[0] not in TYPES:
        raise HTTPException(415, "Unsupported video content type")
    try:
        expected = int(request.headers.get("content-length", "0"))
    except ValueError:
        raise HTTPException(400, "Invalid upload size")
    if expected > MAX_BYTES:
        raise HTTPException(413, "Upload exceeds 64 MiB")
    directory = STATE / "uploads" / session
    directory.mkdir(parents=True, exist_ok=True)
    existing = list(directory.glob("*.mp4"))
    if len(existing) >= 4:
        raise HTTPException(429, "Upload quota for this session reached")
    key = "upload-" + uuid.uuid4().hex
    path = directory / (key + ".mp4")
    size = 0
    try:
        with path.open("xb") as file:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_BYTES:
                    raise HTTPException(413, "Upload exceeds 64 MiB")
                file.write(chunk)
        with path.open("rb") as file:
            header = file.read(32)
        if len(header) < 16 or header[4:8] != b"ftyp":
            raise HTTPException(415, "File is not an ISO-BMFF video")
        ffmpeg = os.getenv("SENTRIVA_FFMPEG") or shutil.which("ffmpeg")
        if not ffmpeg:
            try:
                from imageio_ffmpeg import get_ffmpeg_exe
                ffmpeg = get_ffmpeg_exe()
            except ImportError:
                raise HTTPException(503, "FFmpeg is unavailable")
        probe = await asyncio.create_subprocess_exec(
            ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "info", "-protocol_whitelist", "file,pipe",
            "-f", "mov", "-max_pixels", "8294400", "-i", str(path), "-map", "0:v:0", "-frames:v", "1",
            "-f", "null", "-", stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        try:
            _, output = await asyncio.wait_for(probe.communicate(), 12)
        except asyncio.TimeoutError:
            probe.kill()
            await probe.wait()
            raise HTTPException(422, "Video validation timed out")
        output = output.decode(errors="replace")
        length = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", output)
        if not length or probe.returncode or "Video:" not in output:
            raise HTTPException(422, "Video could not be decoded")
        hour, minute, seconds = map(float, length.groups())
        duration = hour * 3600 + minute * 60 + seconds
        if not 0 < duration <= MAX_DURATION:
            raise HTTPException(422, "Video duration must be between 0 and 120 seconds")
        return {"id": key, "name": name, "kind": "USER_UPLOAD", "available": True, "duration": duration,
                "url": f"/api/videos/{key}/content", "replay_available": False}
    except BaseException:
        path.unlink(missing_ok=True)
        raise
