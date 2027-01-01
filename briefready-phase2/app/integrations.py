"""Credential-gated Jira and GitHub integration adapters.

Hard rule: Never create external issues from unapproved projects or unconfirmed AI suggestions.
When external credentials are missing, returns a clear `not_configured` status instead of faking sync.
"""
import base64
import json
import os
import urllib.request

APPROVED_SYNC_STATUSES = {"Approved", "In Progress", "Completed"}


def integration_status() -> dict:
    jira_ok = all(
        os.getenv(k, "").strip()
        for k in ("JIRA_BASE_URL", "JIRA_EMAIL", "JIRA_API_TOKEN", "JIRA_PROJECT_KEY")
    )
    gh_ok = all(os.getenv(k, "").strip() for k in ("GITHUB_TOKEN", "GITHUB_REPO"))
    return {
        "jira": {"configured": jira_ok, "project_key": os.getenv("JIRA_PROJECT_KEY", "") if jira_ok else ""},
        "github": {"configured": gh_ok, "repo": os.getenv("GITHUB_REPO", "") if gh_ok else ""},
    }


def _approved_tasks(project) -> list[dict]:
    if project.status not in APPROVED_SYNC_STATUSES:
        raise ValueError(
            f"External sync requires project status in {sorted(APPROVED_SYNC_STATUSES)} (currently '{project.status}')."
        )
    confirmed = [
        {"summary": f"[{project.id}] {r.text}", "description": f"{r.why}\n\nSource: {r.src}"}
        for r in project.items
        if r.state == "confirmed"
    ]
    if not confirmed:
        raise ValueError("No human-confirmed requirements to sync. Unapproved AI suggestions are never synced.")
    return confirmed


def sync_jira(project) -> dict:
    status = integration_status()["jira"]
    if not status["configured"]:
        raise RuntimeError("Jira integration is not configured (set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEY).")
    tasks = _approved_tasks(project)
    base = os.environ["JIRA_BASE_URL"].rstrip("/")
    email = os.environ["JIRA_EMAIL"]
    token = os.environ["JIRA_API_TOKEN"]
    key = os.environ["JIRA_PROJECT_KEY"]
    auth = base64.b64encode(f"{email}:{token}".encode()).decode()

    created = []
    for t in tasks[:25]:
        body = json.dumps(
            {
                "fields": {
                    "project": {"key": key},
                    "summary": t["summary"][:240],
                    "description": {
                        "type": "doc",
                        "version": 1,
                        "content": [{"type": "paragraph", "content": [{"type": "text", "text": t["description"][:1500]}]}],
                    },
                    "issuetype": {"name": "Task"},
                }
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            f"{base}/rest/api/3/issue",
            data=body,
            headers={"Authorization": f"Basic {auth}", "Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            created.append(data.get("key", ""))
    return {"provider": "jira", "created": created, "count": len(created)}


def sync_github(project) -> dict:
    status = integration_status()["github"]
    if not status["configured"]:
        raise RuntimeError("GitHub integration is not configured (set GITHUB_TOKEN and GITHUB_REPO).")
    tasks = _approved_tasks(project)
    token = os.environ["GITHUB_TOKEN"]
    repo = os.environ["GITHUB_REPO"].strip("/")

    created = []
    for t in tasks[:25]:
        body = json.dumps({"title": t["summary"][:240], "body": t["description"][:4000], "labels": ["briefready"]}).encode("utf-8")
        req = urllib.request.Request(
            f"https://api.github.com/repos/{repo}/issues",
            data=body,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "Content-Type": "application/json",
                "User-Agent": "BriefReady-App",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            created.append(data.get("html_url", ""))
    return {"provider": "github", "created": created, "count": len(created)}
