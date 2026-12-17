from collections import defaultdict, deque
from hmac import compare_digest, digest
import os
import re
import secrets
import time

from fastapi import HTTPException

from backend.services.assets import PUBLIC, STATE


class Sessions:
    def __init__(self):
        key = os.getenv("SENTRIVA_SESSION_SECRET")
        if PUBLIC and (not key or len(key) < 32):
            raise RuntimeError("SENTRIVA_SESSION_SECRET must contain at least 32 characters in public mode")
        if not key:
            path = STATE / "session-key"
            try:
                with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
                    file.write(secrets.token_hex(32))
            except FileExistsError:
                pass
            key = path.read_text()
        self.key = key.encode()
        self.limits = defaultdict(deque)

    def token(self, session):
        return session + "." + digest(self.key, session.encode(), "sha256").hex()

    def parse(self, token):
        if not token:
            return None
        session, _, sig = token.partition(".")
        if re.fullmatch("[a-f0-9]{32}", session) and compare_digest(sig, self.token(session).split(".")[1]):
            return session
        return None

    def throttle(self, scope, action, limit, seconds=60):
        current = time.monotonic()
        key = (scope, action)
        if len(self.limits) > 2048:
            self.limits = defaultdict(deque, {k: values for k, values in self.limits.items()
                                             if values and values[-1] > current - 300})
        if len(self.limits) >= 4096 and key not in self.limits:
            raise HTTPException(429, "Request limit reached")
        timestamps = self.limits[key]
        while timestamps and timestamps[0] <= current - seconds:
            timestamps.popleft()
        if len(timestamps) >= limit:
            raise HTTPException(429, "Request limit reached")
        timestamps.append(current)


def admin(request):
    expected = os.getenv("SENTRIVA_ADMIN_TOKEN")
    supplied = request.headers.get("authorization", "").removeprefix("Bearer ")
    if expected and compare_digest(expected, supplied):
        return
    if not PUBLIC and not expected and request.client and request.client.host in {"127.0.0.1", "::1", "testclient"}:
        return
    raise HTTPException(403, "Administrator access required")
