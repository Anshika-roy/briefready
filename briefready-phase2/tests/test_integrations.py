"""Phase 6 tests: Jira & GitHub integrations, duplicate prevention, retries, webhooks & RBAC.

NOTE: External Jira/GitHub HTTP APIs are mocked in this suite because live credentials
are not configured in this environment. These tests verify local logic, persistence,
webhook security, and RBAC — NOT live remote Atlassian or GitHub API connectivity.
"""
import hashlib
import hmac
import io
import json
import os
import pathlib
import subprocess
import sys
import time
import unittest
import urllib.error
from unittest.mock import patch

import httpx
from sqlalchemy import create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app import integrations


class FakeHTTPResponse:
    def __init__(self, body: dict):
        self._raw = json.dumps(body).encode("utf-8")

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class IntegrationUnitTests(unittest.TestCase):
    def setUp(self):
        self._env_backup = {
            k: os.environ.get(k)
            for k in (
                "JIRA_BASE_URL",
                "JIRA_EMAIL",
                "JIRA_API_TOKEN",
                "JIRA_PROJECT_KEY",
                "JIRA_WEBHOOK_SECRET",
                "JIRA_WEBHOOK_AUTH_MODE",
                "GITHUB_TOKEN",
                "GITHUB_REPO",
                "GITHUB_WEBHOOK_SECRET",
            )
        }

    def tearDown(self):
        for k, v in self._env_backup.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_retry_backoff_on_429_and_503(self):
        calls = []
        sleeps = []

        def fake_urlopen(req, timeout=15):
            calls.append(1)
            if len(calls) == 1:
                raise urllib.error.HTTPError(req.full_url, 429, "Rate Limited", {"Retry-After": "0.1"}, io.BytesIO(b""))
            if len(calls) == 2:
                raise urllib.error.HTTPError(req.full_url, 503, "Service Unavailable", {}, io.BytesIO(b""))
            return FakeHTTPResponse({"key": "BR-42"})

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = integrations._http_json_with_retry(
                "https://example.atlassian.net/rest/api/3/issue",
                "POST",
                {"Content-Type": "application/json"},
                {"fields": {}},
                max_retries=3,
                base_backoff=0.05,
                sleep_fn=sleeps.append,
            )
        self.assertEqual(res["key"], "BR-42")
        self.assertEqual(len(calls), 3)
        self.assertEqual(len(sleeps), 2)

    def test_non_retryable_400_fails_immediately(self):
        calls = []

        def fake_urlopen(req, timeout=15):
            calls.append(1)
            raise urllib.error.HTTPError(req.full_url, 400, "Bad Request", {}, io.BytesIO(b""))

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            with self.assertRaises(RuntimeError) as ctx:
                integrations._http_json_with_retry("https://example.com/api", "POST", {}, {})
        self.assertIn("400", str(ctx.exception))
        self.assertEqual(len(calls), 1)

    def test_github_hmac_signature_verification(self):
        os.environ["GITHUB_WEBHOOK_SECRET"] = "gh-secret-test"
        body = b'{"action":"closed","issue":{"number":7}}'
        sig = "sha256=" + hmac.new(b"gh-secret-test", body, hashlib.sha256).hexdigest()
        self.assertTrue(integrations.verify_github_signature(body, sig))
        self.assertFalse(integrations.verify_github_signature(body, "sha256=deadbeef"))
        self.assertFalse(integrations.verify_github_signature(body + b" ", sig))
        self.assertFalse(integrations.verify_github_signature(body, None))

    def test_jira_webhook_bearer_and_hmac_modes(self):
        os.environ["JIRA_WEBHOOK_SECRET"] = "jira-secret-test"
        os.environ["JIRA_WEBHOOK_AUTH_MODE"] = "bearer_secret"
        body = b'{"webhookEvent":"jira:issue_updated"}'
        self.assertTrue(integrations.verify_jira_webhook(body, "Bearer jira-secret-test", None, None))
        self.assertTrue(integrations.verify_jira_webhook(body, None, "jira-secret-test", None))
        self.assertFalse(integrations.verify_jira_webhook(body, "Bearer wrong", None, None))

        os.environ["JIRA_WEBHOOK_AUTH_MODE"] = "hmac_sha256"
        sig = "sha256=" + hmac.new(b"jira-secret-test", body, hashlib.sha256).hexdigest()
        self.assertTrue(integrations.verify_jira_webhook(body, None, None, sig))
        self.assertFalse(integrations.verify_jira_webhook(body, None, None, "sha256=bad"))

    def test_validation_helpers(self):
        self.assertEqual(integrations.validate_github_repo("Anshika-roy/briefready"), "Anshika-roy/briefready")
        with self.assertRaises(ValueError):
            integrations.validate_github_repo("not-valid-repo")
        self.assertEqual(integrations.validate_jira_key("br_1"), "BR_1")
        with self.assertRaises(ValueError):
            integrations.validate_jira_key("123bad!")

    def test_duplicate_prevention_jira_and_github(self):
        from app.db import Base, ExternalIssueLink, Project, Requirement, Role, User

        eng = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(eng)
        Sess = sessionmaker(eng, expire_on_commit=False)

        os.environ.update(
            JIRA_BASE_URL="https://mock.atlassian.net",
            JIRA_EMAIL="bot@example.com",
            JIRA_API_TOKEN="tok",
            JIRA_PROJECT_KEY="BR",
            GITHUB_TOKEN="gh-tok",
            GITHUB_REPO="owner/repo",
        )
        with Sess() as s:
            s.add(Role(name="Client"))
            s.flush()
            u = User(email="c@test.local", name="C", role="Client", password="h")
            s.add(u)
            s.flush()
            p = Project(owner_id=u.id, name="P", desc="d", status="Approved", github_repo="owner/repo", jira_project_key="BR")
            s.add(p)
            s.flush()
            r1 = Requirement(project_id=p.id, cat="Functional", text="Checkout", state="confirmed")
            r2 = Requirement(project_id=p.id, cat="Functional", text="Unapproved AI item", state="pending")
            s.add_all([r1, r2])
            s.commit()
            s.refresh(p)

            jira_calls = []

            def mock_jira_http(url, method, headers, payload):
                jira_calls.append(url)
                return {"key": f"BR-{len(jira_calls)}"}

            res1 = integrations.sync_jira(p, session=s, actor_id=u.id, http_fn=mock_jira_http)
            s.commit()
            self.assertEqual(res1["count"], 1)
            self.assertEqual(res1["skipped"], 0)
            self.assertEqual(res1["created"], ["BR-1"])

            # Re-sync must skip r1 and never create duplicate or touch pending r2
            res2 = integrations.sync_jira(p, session=s, actor_id=u.id, http_fn=mock_jira_http)
            self.assertEqual(res2["count"], 0)
            self.assertEqual(res2["skipped"], 1)

            gh_calls = []

            def mock_gh_http(url, method, headers, payload):
                gh_calls.append(url)
                return {"number": len(gh_calls), "html_url": f"https://github.com/owner/repo/issues/{len(gh_calls)}", "state": "open"}

            g1 = integrations.sync_github(p, session=s, actor_id=u.id, http_fn=mock_gh_http)
            s.commit()
            self.assertEqual(g1["count"], 1)
            g2 = integrations.sync_github(p, session=s, actor_id=u.id, http_fn=mock_gh_http)
            self.assertEqual(g2["count"], 0)
            self.assertEqual(g2["skipped"], 1)

            # Test DB unique constraint rejects duplicate insert directly
            s.add(ExternalIssueLink(project_id=p.id, requirement_id=r1.id, provider="jira", external_key="BR-999"))
            with self.assertRaises(IntegrityError):
                s.flush()
            s.rollback()

            # Test status update helpers
            jira_upd = integrations.update_jira_status("BR-1", "31", http_fn=lambda *a, **kw: {"ok": True})
            self.assertTrue(jira_upd["ok"])
            gh_upd = integrations.update_github_issue_state("owner/repo", 1, "closed", http_fn=lambda *a, **kw: {"state": "closed"})
            self.assertEqual(gh_upd["state"], "closed")


class IntegrationAPITests(unittest.TestCase):
    """End-to-end API tests against an isolated temporary SQLite server."""

    def test_webhooks_config_rbac_and_dedup(self):
        root = pathlib.Path(__file__).resolve().parent.parent
        tmp_db = root / "_int_test.db"
        if tmp_db.exists():
            tmp_db.unlink()

        gh_secret = "phase6-gh-webhook-secret"
        jira_secret = "phase6-jira-webhook-secret"
        port = 18091
        env = {
            **os.environ,
            "DATABASE_URL": f"sqlite:///./{tmp_db.name}",
            "JWT_SECRET": "int-test-secret-" + "z" * 40,
            "GITHUB_WEBHOOK_SECRET": gh_secret,
            "JIRA_WEBHOOK_SECRET": jira_secret,
            "JIRA_WEBHOOK_AUTH_MODE": "bearer_secret",
            "SKIP_AUTO_SEED": "0",
        }
        proc = subprocess.Popen(
            [
                sys.executable,
                "-c",
                f'import uvicorn; uvicorn.run("app.main:app", host="127.0.0.1", port={port}, log_level="error")',
            ],
            cwd=str(root),
            env=env,
        )
        base = f"http://127.0.0.1:{port}"
        try:
            for _ in range(50):
                try:
                    if httpx.get(f"{base}/api/health", timeout=1).status_code == 200:
                        break
                except Exception:
                    time.sleep(0.2)
            else:
                self.fail("Integration test server did not start")

            def tok(email, pw):
                r = httpx.post(f"{base}/api/auth/login", json={"email": email, "password": pw}, timeout=5)
                self.assertEqual(r.status_code, 200)
                return r.json()["token"]

            t_admin = tok("admin@briefready.local", "AdminPass123!")
            t_client = tok("client@briefready.local", "DemoPass123!")
            t_pm2 = tok("pm2@briefready.local", "DemoPass123!")

            # RBAC: Client and unassigned PM2 cannot modify integration config
            r_cli = httpx.patch(
                f"{base}/api/projects/2/integrations/config",
                headers={"Authorization": f"Bearer {t_client}"},
                json={"github_repo": "org/repo"},
            )
            self.assertEqual(r_cli.status_code, 403)
            r_pm2 = httpx.patch(
                f"{base}/api/projects/2/integrations/config",
                headers={"Authorization": f"Bearer {t_pm2}"},
                json={"github_repo": "org/repo"},
            )
            self.assertIn(r_pm2.status_code, (403, 404))

            # Admin can configure valid repo & Jira key, invalid rejected
            r_bad = httpx.patch(
                f"{base}/api/projects/2/integrations/config",
                headers={"Authorization": f"Bearer {t_admin}"},
                json={"github_repo": "bad-format"},
            )
            self.assertEqual(r_bad.status_code, 422)

            r_ok = httpx.patch(
                f"{base}/api/projects/2/integrations/config",
                headers={"Authorization": f"Bearer {t_admin}"},
                json={"github_repo": "Anshika-roy/briefready", "jira_project_key": "BR"},
            )
            self.assertEqual(r_ok.status_code, 200)
            self.assertEqual(r_ok.json()["github_repo"], "Anshika-roy/briefready")
            self.assertEqual(r_ok.json()["jira_project_key"], "BR")

            # Seed an ExternalIssueLink directly in the temp DB so webhook status update can be verified
            eng = create_engine(f"sqlite:///{tmp_db}")
            from app.db import ExternalIssueLink, Requirement

            with sessionmaker(eng)() as s:
                req = s.scalar(select(Requirement).where(Requirement.project_id == 2))
                s.add(ExternalIssueLink(project_id=2, requirement_id=req.id, provider="github", external_key="Anshika-roy/briefready#12", external_status="Open"))
                s.add(ExternalIssueLink(project_id=2, requirement_id=req.id, provider="jira", external_key="BR-12", external_status="To Do"))
                s.commit()

            # Sync fails cleanly with 503 when credentials are not configured
            self.assertEqual(
                httpx.post(f"{base}/api/projects/2/integrations/jira/sync", headers={"Authorization": f"Bearer {t_admin}"}).status_code,
                503,
            )

            # GitHub webhook: tampered signature -> 401
            gh_payload = json.dumps({"action": "closed", "repository": {"full_name": "Anshika-roy/briefready"}, "issue": {"number": 12, "state": "closed"}}).encode()
            r_tampered = httpx.post(
                f"{base}/api/webhooks/github",
                content=gh_payload,
                headers={"X-Hub-Signature-256": "sha256=bad", "X-GitHub-Event": "issues", "X-GitHub-Delivery": "deliv-1"},
            )
            self.assertEqual(r_tampered.status_code, 401)

            # GitHub webhook: valid signature -> updates status
            sig = "sha256=" + hmac.new(gh_secret.encode(), gh_payload, hashlib.sha256).hexdigest()
            r_gh1 = httpx.post(
                f"{base}/api/webhooks/github",
                content=gh_payload,
                headers={"X-Hub-Signature-256": sig, "X-GitHub-Event": "issues", "X-GitHub-Delivery": "deliv-1"},
            )
            self.assertEqual(r_gh1.status_code, 200)
            self.assertFalse(r_gh1.json()["duplicate"])
            self.assertEqual(r_gh1.json()["updated_links"], 1)

            # GitHub webhook: replay delivery ID -> deduplicated
            r_gh2 = httpx.post(
                f"{base}/api/webhooks/github",
                content=gh_payload,
                headers={"X-Hub-Signature-256": sig, "X-GitHub-Event": "issues", "X-GitHub-Delivery": "deliv-1"},
            )
            self.assertEqual(r_gh2.status_code, 200)
            self.assertTrue(r_gh2.json()["duplicate"])

            # Jira webhook: invalid secret -> 401
            jira_payload = json.dumps({"webhookEvent": "jira:issue_updated", "issue": {"key": "BR-12", "fields": {"status": {"name": "In Progress"}}}}).encode()
            self.assertEqual(
                httpx.post(f"{base}/api/webhooks/jira", content=jira_payload, headers={"Authorization": "Bearer wrong"}).status_code,
                401,
            )

            # Jira webhook: valid secret -> updates status, replay deduplicated
            r_j1 = httpx.post(
                f"{base}/api/webhooks/jira",
                content=jira_payload,
                headers={"Authorization": f"Bearer {jira_secret}", "X-Atlassian-Webhook-Identifier": "jira-deliv-1"},
            )
            self.assertEqual(r_j1.status_code, 200)
            self.assertEqual(r_j1.json()["updated_links"], 1)
            r_j2 = httpx.post(
                f"{base}/api/webhooks/jira",
                content=jira_payload,
                headers={"Authorization": f"Bearer {jira_secret}", "X-Atlassian-Webhook-Identifier": "jira-deliv-1"},
            )
            self.assertTrue(r_j2.json()["duplicate"])

            # Verify links endpoint returns updated statuses
            links = httpx.get(f"{base}/api/projects/2/integrations/links", headers={"Authorization": f"Bearer {t_admin}"}).json()
            by_prov = {l["provider"]: l["external_status"] for l in links}
            self.assertEqual(by_prov["github"], "Closed")
            self.assertEqual(by_prov["jira"], "In Progress")
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()
                proc.wait(timeout=3)
            for _ in range(5):
                try:
                    if tmp_db.exists():
                        tmp_db.unlink()
                    break
                except PermissionError:
                    time.sleep(0.2)


if __name__ == "__main__":
    unittest.main()
