#!/usr/bin/env python3
"""Acquire the reviewed, anonymous dataset archives listed in the source manifest."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import shutil
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "ai/configs/sources.json"


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")
    temp.replace(path)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def download(url, path, expected=None):
    if urlsplit(url).scheme != "https":
        raise ValueError("Dataset URLs must use HTTPS")
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and (expected is None or sha256(path) == expected):
        return
    partial = path.with_suffix(path.suffix + ".part")
    for attempt in range(4):
        offset = partial.stat().st_size if partial.exists() else 0
        headers = {"User-Agent": "SENTRIVA-dataset-fetch/1"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        try:
            with urlopen(Request(url, headers=headers), timeout=45) as response:
                if urlsplit(response.geturl()).scheme != "https":
                    raise ValueError("Dataset download redirected outside HTTPS")
                append = response.status == 206
                if append and not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                    raise OSError("Invalid resume range")
                length = int(response.headers.get("Content-Length", "0"))
                if length > shutil.disk_usage(path.parent).free - 2 * 1024**3:
                    raise OSError("Insufficient disk space")
                received = 0
                with partial.open("ab" if append else "wb") as output:
                    for block in iter(lambda: response.read(1024 * 1024), b""):
                        output.write(block)
                        received += len(block)
                        if received // 25_000_000 != (received - len(block)) // 25_000_000:
                            print(f"{path.name}: {received / 1e6:.0f}/{length / 1e6:.0f} MB this request", flush=True)
                if length and received != length:
                    raise OSError(f"Incomplete response for {path.name}")
            if expected and sha256(partial) != expected:
                partial.unlink()
                raise OSError("SHA-256 mismatch")
            partial.replace(path)
            return
        except OSError as exc:
            if getattr(exc, "code", None) == 416 and partial.exists():
                partial.unlink()
            if attempt == 3:
                raise
            print(f"{path.name}: retry {attempt + 1} ({exc})", flush=True)
            time.sleep(2**attempt)


def acquire(job):
    source, name, url = job
    base = ROOT / "data/raw" / source["id"]
    path = base / name
    download(url, path, source.get("archive_sha256", {}).get(name))
    dest = base / path.stem
    marker = dest / ".verified.json"
    checksum = sha256(path)
    if marker.exists() and json.loads(marker.read_text())["sha256"] == checksum:
        return json.loads(marker.read_text())
    with ZipFile(path) as archive:
        total = sum(item.file_size for item in archive.infolist())
        if total > min(shutil.disk_usage(base).free - 2 * 1024**3, 8 * 1024**3):
            raise ValueError("Archive exceeds extraction budget")
        if any(Path(item.filename).is_absolute() or ".." in Path(item.filename).parts
               or (item.external_attr >> 16) & 0o170000 == 0o120000 for item in archive.infolist()):
            raise ValueError("Unsafe archive member")
        corrupt = archive.testzip()
        if corrupt:
            raise ValueError(f"ZIP CRC failed for {corrupt}")
        archive.extractall(dest)
    result = {"source": source["id"], "version": source["version"], "archive": name,
              "bytes": path.stat().st_size, "sha256": checksum, "url": url}
    write_json(marker, result)
    print(f"Verified {source['id']}/{name}: {result['bytes']:,} bytes, SHA-256 {checksum}", flush=True)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", action="append")
    args = parser.parse_args()
    sources = json.loads(SOURCES.read_text())
    selected = {source["id"] for source in sources} if not args.source else set(args.source)
    if selected - {source["id"] for source in sources}:
        parser.error("Unknown source")
    jobs = [(source, name, url) for source in sources if source["id"] in selected
            for name, url in source["archives"].items()]
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(acquire, jobs))
    write_json(ROOT / "data/metadata/downloads.json", results)


if __name__ == "__main__":
    main()
