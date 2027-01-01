"""Credential-gated, hardened Jira and GitHub integration adapters.

Guarantees:
- Never creates external issues from unapproved projects or unconfirmed AI suggestions.
- Prevents duplicate external issues using ExternalIssueLink database tracking.
- Retries transient HTTP 429 and 5xx errors with bounded exponential backoff.
- Verifies GitHub webhooks via HMAC-SHA256 (`X-Hub-Signature-256`) with constant-time compare.
- Verifies Jira webhooks via configured deployment mechanism (`bearer_secret` or Data Center `hmac_sha256`).
- Deduplicates webhook deliveries via WebhookEvent (`provider`, `delivery_id`).
- Fails closed (503) when credentials or webhook secrets are not configured; never fakes sync.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import time
import urllib.error
import urllib.request
from typing import Callable

from sqlalchemy import select

APPROVED_SYNC_STATUSES = {"Approved", "In Progress", "Completed"}
RETRYABLE_HTTP_CODES = {429, 502, 503, 504}
GITHUB_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
JIRA_KEY_RE = re.compile(r"^[A-Z][A-Z0-9_]{1,19}$")


def validate_github_repo(repo: str) -> str:
    cleaned = repo.strip().strip("/")
    if cleaned and not GITHUB_REPO_RE.match(cleaned):
        raise ValueError("GitHub repository must be in 'owner/repo' format.")
    return cleaned


def validate_jira_key(key: str) -> str:
    cleaned = key.strip().upper()
    if cleaned and not JIRA_KEY_RE.match(cleaned):
        raise ValueError("Jira project key must match uppercase pattern like 'BR' or 'PROJ_1'.")
    return cleaned


def integration_status() -> dict:
    jira_ok = all(
        os.getenv(k, "").strip()
        for k in ("JIRA_BASE_URL", "JIRA_EMAIL", "JIRA_API_TOKEN")
    ) and bool(os.getenv("JIRA_PROJECT_KEY", "").strip())
    gh_ok = bool(os.getenv("GITHUB_TOKEN", "").strip()) and bool(os.getenv("GITHUB_REPO", "").strip())
    jira_wh_mode = os.getenv("JIRA_WEBHOOK_AUTH_MODE", "bearer_secret").strip().lower()
    return {
        "jira": {
            "configured": jira_ok,
            "project_key": os.getenv("JIRA_PROJECT_KEY", "") if jira_ok else "",
            "webhook_configured": bool(os.getenv("JIRA_WEBHOOK_SECRET", "").strip()),
            "webhook_auth_mode": jira_wh_mode,
        },
        "github": {
            "configured": gh_ok,
            "repo": os.getenv("GITHUB_REPO", "") if gh_ok else "",
            "webhook_configured": bool(os.getenv("GITHUB_WEBHOOK_SECRET", "").strip()),
        },
    }


def _http_json_with_retry(
    url: str,
    method: str,
    headers: dict[str, str],
    payload: dict | None = None,
    max_retries: int = 3,
    base_backoff: float = 0.4,
    sleep_fn: Callable[[float], None] = time.sleep,
    timeout: int = 15,
) -> dict:
    """Perform an HTTP JSON request with bounded exponential backoff for 429/5xx."""
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    last_error: Exception | None = None

    for attempt in range(max_retries + 1):
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as exc:
            last_error = exc
            if exc.code in RETRYABLE_HTTP_CODES and attempt < max_retries:
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                try:
                    delay = min(float(retry_after), 10.0) if retry_after else base_backoff * (2**attempt)
                except ValueError:
                    delay = base_backoff * (2**attempt)
                sleep_fn(delay)
                continue
            raise RuntimeError(f"External API HTTP {exc.code}: {exc.reason}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            last_error = exc
            if attempt < max_retries:
                sleep_fn(base_backoff * (2**attempt))
                continue
            raise RuntimeError(f"External API connection failed: {exc}") from exc

    raise RuntimeError(f"External API failed after retries: {last_error}")


def _approved_requirements(project) -> list:
    if project.status not in APPROVED_SYNC_STATUSES:
        raise ValueError(
            f"External sync requires project status in {sorted(APPROVED_SYNC_STATUSES)} (currently '{project.status}')."
        )
    confirmed = [r for r in project.items if r.state == "confirmed"]
    if not confirmed:
        raise ValueError("No human-confirmed requirements to sync. Unapproved AI suggestions are never synced.")
    return confirmed


def _approved_tasks(project) -> list[dict]:
    """Backward-compatible helper returning summary/description dicts for approved requirements."""
    return [
        {"summary": f"[{project.id}] {r.text}", "description": f"{r.why}\n\nSource: {r.src}"}
        for r in _approved_requirements(project)
    ]


def _jira_headers() -> tuple[str, dict[str, str]]:
    base = os.getenv("JIRA_BASE_URL", "").strip().rstrip("/")
    email = os.getenv("JIRA_EMAIL", "").strip()
    token = os.getenv("JIRA_API_TOKEN", "").strip()
    if not (base and email and token):
        raise RuntimeError(
            "Jira integration is not configured (set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN)."
        )
    auth = base64.b64encode(f"{email}:{token}".encode()).decode()
    return base, {
        "Authorization": f"Basic {auth}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }


def _github_headers() -> dict[str, str]:
    token = os.getenv("GITHUB_TOKEN", "").strip()
    if not token:
        raise RuntimeError("GitHub integration is not configured (set GITHUB_TOKEN).")
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "BriefReady-App",
    }


def sync_jira(project, session=None, actor_id: int | None = None, http_fn=_http_json_with_retry) -> dict:
    jira_key = (getattr(project, "jira_project_key", "") or os.getenv("JIRA_PROJECT_KEY", "")).strip()
    if not jira_key:
        raise RuntimeError("Jira project key is not configured (set project jira_project_key or JIRA_PROJECT_KEY).")
    base, headers = _jira_headers()
    reqs = _approved_requirements(project)

    existing_ids: set[int] = set()
    ExternalIssueLink = None
    if session is not None:
        from .db import ExternalIssueLink

        existing_ids = set(
            session.scalars(
                select(ExternalIssueLink.requirement_id).where(
                    ExternalIssueLink.project_id == project.id,
                    ExternalIssueLink.provider == "jira",
                )
            ).all()
        )

    created = []
    skipped = 0
    for r in reqs[:50]:
        if r.id in existing_ids:
            skipped += 1
            continue
        summary = f"[{project.id}] {r.text}"[:240]
        description = f"{r.why}\n\nSource: {r.src}"[:1500]
        data = http_fn(
            f"{base}/rest/api/3/issue",
            "POST",
            headers,
            {
                "fields": {
                    "project": {"key": jira_key},
                    "summary": summary,
                    "description": {
                        "type": "doc",
                        "version": 1,
                        "content": [{"type": "paragraph", "content": [{"type": "text", "text": description}]}],
                    },
                    "issuetype": {"name": "Task"},
                }
            },
        )
        key = str(data.get("key", "")).strip()
        url = f"{base}/browse/{key}" if key else ""
        if session is not None and key:
            session.add(
                ExternalIssueLink(
                    project_id=project.id,
                    requirement_id=r.id,
                    provider="jira",
                    external_key=key,
                    external_url=url,
                    external_status="Open",
                    synced_by_id=actor_id,
                )
            )
            existing_ids.add(r.id)
        created.append(key)

    return {"provider": "jira", "project_key": jira_key, "created": created, "skipped": skipped, "count": len(created)}


def update_jira_status(external_key: str, transition_id: str, http_fn=_http_json_with_retry) -> dict:
    base, headers = _jira_headers()
    return http_fn(
        f"{base}/rest/api/3/issue/{external_key}/transitions",
        "POST",
        headers,
        {"transition": {"id": transition_id}},
    )


def sync_github(project, session=None, actor_id: int | None = None, http_fn=_http_json_with_retry) -> dict:
    repo = (getattr(project, "github_repo", "") or os.getenv("GITHUB_REPO", "")).strip().strip("/")
    if not repo:
        raise RuntimeError("GitHub repository is not configured (set project github_repo or GITHUB_REPO).")
    repo = validate_github_repo(repo)
    headers = _github_headers()
    reqs = _approved_requirements(project)

    existing_ids: set[int] = set()
    ExternalIssueLink = None
    if session is not None:
        from .db import ExternalIssueLink

        existing_ids = set(
            session.scalars(
                select(ExternalIssueLink.requirement_id).where(
                    ExternalIssueLink.project_id == project.id,
                    ExternalIssueLink.provider == "github",
                )
            ).all()
        )

    created = []
    skipped = 0
    for r in reqs[:50]:
        if r.id in existing_ids:
            skipped += 1
            continue
        title = f"[{project.id}] {r.text}"[:240]
        body = f"{r.why}\n\nSource: {r.src}"[:4000]
        data = http_fn(
            f"https://api.github.com/repos/{repo}/issues",
            "POST",
            headers,
            {"title": title, "body": body, "labels": ["briefready"]},
        )
        number = data.get("number")
        ext_key = f"{repo}#{number}" if number is not None else str(data.get("html_url", ""))
        ext_url = str(data.get("html_url", ""))
        ext_status = str(data.get("state", "open")).capitalize()
        if session is not None and ext_key:
            session.add(
                ExternalIssueLink(
                    project_id=project.id,
                    requirement_id=r.id,
                    provider="github",
                    external_key=ext_key,
                    external_url=ext_url,
                    external_status=ext_status,
                    synced_by_id=actor_id,
                )
            )
            existing_ids.add(r.id)
        created.append(ext_url or ext_key)

    return {"provider": "github", "repo": repo, "created": created, "skipped": skipped, "count": len(created)}


def update_github_issue_state(repo: str, issue_number: int, state: str, http_fn=_http_json_with_retry) -> dict:
    clean_repo = validate_github_repo(repo)
    if state not in ("open", "closed"):
        raise ValueError("GitHub issue state must be 'open' or 'closed'.")
    headers = _github_headers()
    return http_fn(
        f"https://api.github.com/repos/{clean_repo}/issues/{issue_number}",
        "PATCH",
        headers,
        {"state": state},
    )


# ---------- Webhook Verification & Deduplication ----------


def verify_github_signature(raw_body: bytes, signature_header: str | None) -> bool:
    secret = os.getenv("GITHUB_WEBHOOK_SECRET", "").strip()
    if not secret:
        raise RuntimeError("GITHUB_WEBHOOK_SECRET is not configured.")
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header.strip())


def verify_jira_webhook(
    raw_body: bytes,
    authorization_header: str | None,
    secret_header: str | None,
    signature_header: str | None,
) -> bool:
    """Verify Jira webhook using the explicitly configured deployment mechanism:
    - `bearer_secret` (default, common on Jira Cloud): compares Authorization Bearer or X-Jira-Webhook-Secret.
    - `hmac_sha256` (Jira Data Center / Server): compares X-Hub-Signature sha256=<hex>.
    """
    secret = os.getenv("JIRA_WEBHOOK_SECRET", "").strip()
    if not secret:
        raise RuntimeError("JIRA_WEBHOOK_SECRET is not configured.")
    mode = os.getenv("JIRA_WEBHOOK_AUTH_MODE", "bearer_secret").strip().lower()

    if mode == "hmac_sha256":
        if not signature_header or not signature_header.startswith("sha256="):
            return False
        expected = "sha256=" + hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature_header.strip())

    if mode == "bearer_secret":
        candidate = ""
        if authorization_header and authorization_header.lower().startswith("bearer "):
            candidate = authorization_header[7:].strip()
        elif secret_header:
            candidate = secret_header.strip()
        if not candidate:
            return False
        return hmac.compare_digest(secret, candidate)

    raise RuntimeError(f"Unsupported JIRA_WEBHOOK_AUTH_MODE='{mode}'.")


def record_webhook_delivery(session, provider: str, delivery_id: str, event_type: str, details: str = "") -> bool:
    """Return True if newly recorded, False if duplicate delivery (replay)."""
    from .db import WebhookEvent

    existing = session.scalar(
        select(WebhookEvent).where(
            WebhookEvent.provider == provider,
            WebhookEvent.delivery_id == delivery_id,
        )
    )
    if existing:
        return False
    session.add(
        WebhookEvent(
            provider=provider,
            delivery_id=delivery_id,
            event_type=event_type[:80],
            status="processed",
            details=details[:500],
        )
    )
    return True
