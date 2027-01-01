"""Authentication provider adapter (single authoritative mode) and rate limiting."""
import os
import threading
import time
from collections import defaultdict, deque

import jwt
from fastapi import HTTPException, Request


def auth_provider() -> str:
    mode = os.getenv("AUTH_PROVIDER", "local").strip().lower()
    if mode not in ("local", "supabase"):
        raise RuntimeError(f"Unsupported AUTH_PROVIDER='{mode}'. Use 'local' or 'supabase'.")
    return mode


def cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if not raw:
        return []
    return [o.strip().rstrip("/") for o in raw.split(",") if o.strip() and o.strip() != "*"]


def issue_local_token(user_id: int, secret: str, ttl_seconds: int = 3600 * 8) -> str:
    if auth_provider() != "local":
        raise HTTPException(403, "Local token issuance is disabled when AUTH_PROVIDER=supabase.")
    now_ts = int(time.time())
    return jwt.encode({"sub": str(user_id), "iat": now_ts, "exp": now_ts + ttl_seconds}, secret, algorithm="HS256")


def verify_bearer_token(token: str, local_secret: str) -> dict:
    """Verify JWT using ONLY the configured authoritative AUTH_PROVIDER."""
    provider = auth_provider()
    if provider == "supabase":
        supa_secret = os.getenv("SUPABASE_JWT_SECRET", "")
        audience = os.getenv("SUPABASE_JWT_AUDIENCE", "authenticated")
        if not supa_secret:
            raise HTTPException(503, "AUTH_PROVIDER=supabase requires SUPABASE_JWT_SECRET to be configured.")
        try:
            payload = jwt.decode(
                token,
                supa_secret,
                algorithms=["HS256"],
                audience=audience,
                options={"require": ["exp", "sub"]},
            )
            payload["_provider"] = "supabase"
            return payload
        except jwt.InvalidTokenError:
            raise HTTPException(401, "Invalid or expired Supabase session token.")

    try:
        payload = jwt.decode(
            token,
            local_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "sub"]},
        )
        payload["_provider"] = "local"
        return payload
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Session expired. Please sign in again.")


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter (use Redis for multi-replica deployments)."""

    def __init__(self, max_requests: int = 15, window_seconds: int = 60):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now_t = time.monotonic()
        cutoff = now_t - self.window_seconds
        with self._lock:
            q = self._hits[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= self.max_requests:
                raise HTTPException(
                    429,
                    f"Too many requests. Try again in {self.window_seconds} seconds.",
                )
            q.append(now_t)


def build_auth_limiter() -> SlidingWindowRateLimiter:
    max_req = int(os.getenv("RATE_LIMIT_MAX_REQUESTS", "15"))
    window = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60"))
    return SlidingWindowRateLimiter(max_requests=max(1, max_req), window_seconds=max(1, window))


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"
