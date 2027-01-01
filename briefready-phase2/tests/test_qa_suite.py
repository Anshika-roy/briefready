"""Comprehensive QA, Workflow, Security, AI Engine & Document Processing verification suite.
Runs against an isolated temporary SQLite database and ephemeral uvicorn server.
"""
import io
import os
import pathlib
import subprocess
import sys
import time

import httpx
import jwt
from docx import Document as DocxDoc


def main() -> int:
    root = pathlib.Path(__file__).resolve().parent.parent
    tmp_db = root / "_qa_test.db"
    if tmp_db.exists():
        tmp_db.unlink()

    uploads_before = set((root / "uploads").glob("*")) if (root / "uploads").exists() else set()
    secret = "qa-test-secret-" + "x" * 40
    port = 18089
    env = {
        **os.environ,
        "DATABASE_URL": f"sqlite:///./{tmp_db.name}",
        "JWT_SECRET": secret,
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
    for _ in range(50):
        try:
            r = httpx.get(f"{base}/api/health", timeout=1)
            if r.status_code == 200:
                break
        except Exception:
            time.sleep(0.2)
    else:
        proc.kill()
        raise RuntimeError("Ephemeral QA server failed to start")

    def req(method: str, path: str, token: str | None = None, **kw):
        headers = kw.pop("headers", {})
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return httpx.request(method, f"{base}{path}", headers=headers, timeout=10, **kw)

    def login(email: str, pw: str):
        r = req("POST", "/api/auth/login", json={"email": email, "password": pw})
        assert r.status_code == 200, f"Login failed for {email}: {r.status_code} {r.text}"
        return r.json()["token"], r.json()["user"]

    findings: list[tuple[str, str]] = []

    def check(name: str, cond: bool, detail: str = ""):
        tag = "PASS" if cond else "FAIL"
        print(f"[{tag}] {name}" + (f" -> {detail}" if detail and not cond else ""))
        if not cond:
            findings.append((name, detail))

    try:
        # 1. Security: unauth, JWT, headers
        check("Unauth /api/projects blocked", req("GET", "/api/projects").status_code in (401, 403))
        check("Unauth /api/users blocked", req("GET", "/api/users").status_code in (401, 403))
        expired = jwt.encode({"sub": "1", "exp": 1}, secret, algorithm="HS256")
        check("Expired JWT rejected", req("GET", "/api/auth/me", token=expired).status_code == 401)
        tampered = jwt.encode({"sub": "1", "exp": int(time.time()) + 3600}, "wrong-secret-" + "y" * 40, algorithm="HS256")
        check("Tampered JWT rejected", req("GET", "/api/auth/me", token=tampered).status_code == 401)
        check("Wrong password rejected", req("POST", "/api/auth/login", json={"email": "admin@briefready.local", "password": "wrong"}).status_code == 401)

        health_r = req("GET", "/api/health")
        check("Security header X-Content-Type-Options", health_r.headers.get("x-content-type-options") == "nosniff", str(dict(health_r.headers)))
        check("Security header X-Frame-Options", health_r.headers.get("x-frame-options") == "DENY", str(dict(health_r.headers)))

        # 2. Login all 4 roles
        t_admin, u_admin = login("admin@briefready.local", "AdminPass123!")
        t_client, u_client = login("client@briefready.local", "DemoPass123!")
        t_pm1, u_pm1 = login("pm@briefready.local", "DemoPass123!")
        t_pm2, u_pm2 = login("pm2@briefready.local", "DemoPass123!")
        t_partner, u_partner = login("partner@briefready.local", "DemoPass123!")

        # 3. Client registration + input validation
        r_reg = req(
            "POST",
            "/api/auth/register",
            json={"name": "Other Client", "email": "other@example.com", "password": "Password123!", "organization": "Other Inc"},
        )
        check("Client registration works", r_reg.status_code == 201, r_reg.text)
        t_other, u_other = r_reg.json()["token"], r_reg.json()["user"]

        r_bad_email = req("POST", "/api/auth/register", json={"name": "Bad", "email": "not-an-email", "password": "Password123!"})
        check("Invalid email rejected on register", r_bad_email.status_code == 422, f"got {r_bad_email.status_code}")

        # 4. SQL injection resistance
        r_sqli = req("GET", "/api/projects?q=' OR 1=1 --", token=t_other)
        check("SQLi search returns 0 rows", r_sqli.status_code == 200 and len(r_sqli.json()) == 0, str(r_sqli.json()))

        # 5. Project creation & AI rule-based defaults
        r_cr = req(
            "POST",
            "/api/projects",
            token=t_client,
            json={
                "name": "QA Storefront",
                "desc": "I need an e-commerce website that is modern, fast and supports payments.",
                "obj": "Launch online store",
            },
        )
        check("Client creates draft project", r_cr.status_code == 201, r_cr.text)
        pid = r_cr.json()["numeric_id"]
        items = r_cr.json()["items"]
        check("AI items start pending (never auto-confirmed)", all(i["state"] == "pending" for i in items), str([i["state"] for i in items]))

        # 6. Access isolation
        check("Other client cannot view project", req("GET", f"/api/projects/{pid}", token=t_other).status_code == 404)
        check("Unassigned PM cannot view draft", req("GET", f"/api/projects/{pid}", token=t_pm1).status_code == 404)
        check("Unrelated partner cannot view project", req("GET", f"/api/projects/{pid}", token=t_partner).status_code == 404)

        # 7. Document upload, parse, download, rejection checks
        r_up_txt = req(
            "POST",
            f"/api/projects/{pid}/documents",
            token=t_client,
            files={"file": ("notes.txt", b"Needs Stripe and PCI compliance", "text/plain")},
            data={"purpose": "Spec"},
        )
        check("Client uploads TXT doc", r_up_txt.status_code == 201, r_up_txt.text)
        did = r_up_txt.json()["docs"][0]["id"]

        buf = io.BytesIO()
        doc = DocxDoc()
        doc.add_paragraph("DOCX requirement: mobile offline sync")
        doc.save(buf)
        r_up_docx = req(
            "POST",
            f"/api/projects/{pid}/documents",
            token=t_client,
            files={"file": ("scope.docx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            data={"purpose": "DOCX Scope"},
        )
        check("Client uploads DOCX doc", r_up_docx.status_code == 201 and "mobile offline sync" in r_up_docx.json()["docs"][1]["summary"], r_up_docx.text[:200])

        check("Other client cannot download doc", req("GET", f"/api/projects/{pid}/documents/{did}/download", token=t_other).status_code == 404)
        r_dl = req("GET", f"/api/projects/{pid}/documents/{did}/download", token=t_client)
        check("Download uses attachment disposition", "attachment" in r_dl.headers.get("content-disposition", "").lower(), str(r_dl.headers.get("content-disposition")))
        check("Spoofed HTML upload rejected", req("POST", f"/api/projects/{pid}/documents", token=t_client, files={"file": ("evil.html", b"<script>alert(1)</script>", "text/html")}, data={"purpose": "Bad"}).status_code == 422)
        check("Empty file upload rejected", req("POST", f"/api/projects/{pid}/documents", token=t_client, files={"file": ("empty.txt", b"", "text/plain")}, data={"purpose": "Empty"}).status_code == 422)
        check("Fake PDF header rejected", req("POST", f"/api/projects/{pid}/documents", token=t_client, files={"file": ("fake.pdf", b"<html>not a pdf</html>", "application/pdf")}, data={"purpose": "Fake"}).status_code == 422)

        # 8. Confirm Missing without answer blocked
        missing_item = next(i for i in items if i["cat"] == "Missing")
        check(
            "Cannot confirm Missing without answer",
            req("PATCH", f"/api/projects/{pid}/requirements/{missing_item['id']}", token=t_client, json={"state": "confirmed"}).status_code == 409,
        )
        # Whitespace-only requirement text or comment rejected
        check("Whitespace-only comment rejected", req("POST", f"/api/projects/{pid}/comments", token=t_client, json={"body": "   "}).status_code == 422)
        check("Invalid requirement category rejected", req("POST", f"/api/projects/{pid}/requirements", token=t_client, json={"cat": "FakeCat", "text": "Bad"}).status_code == 422)

        # 9. Re-run AI analysis (tests FK delete order)
        r_re = req("POST", f"/api/projects/{pid}/analyse", token=t_client)
        check("Re-run AI analysis succeeds", r_re.status_code == 200, r_re.text[:160])

        # 10. Submit project & check post-submit RBAC
        r_sub = req("POST", f"/api/projects/{pid}/submit", token=t_client, json={})
        check("Client submits -> Ready for Review", r_sub.status_code == 200 and r_sub.json()["status"] == "Ready for Review")
        check("Client cannot add req after submit", req("POST", f"/api/projects/{pid}/requirements", token=t_client, json={"cat": "Functional", "text": "Sneaky"}).status_code in (403, 409), "ALLOWED")
        check("Client cannot delete req after submit", req("DELETE", f"/api/projects/{pid}/requirements/{r_re.json()['items'][0]['id']}", token=t_client).status_code in (403, 404, 409), "ALLOWED")
        check("Client cannot approve own project", req("POST", f"/api/projects/{pid}/accept", token=t_client, json={}).status_code == 403)
        check("Client cannot assign PM", req("PUT", f"/api/projects/{pid}/assignment", token=t_client, json={"kind": "pm", "user_id": u_pm1["numeric_id"]}).status_code == 403)
        check("Nonexistent assignment history returns 404", req("GET", "/api/projects/99999/assignments", token=t_admin).status_code == 404)

        # 11. Admin assigns PM1 -> PM2 blocked -> PM1 cannot call analyse-preview
        r_as = req("PUT", f"/api/projects/{pid}/assignment", token=t_admin, json={"kind": "pm", "user_id": u_pm1["numeric_id"]})
        check("Admin assigns PM1 -> Under Review", r_as.status_code == 200 and r_as.json()["status"] == "Under Project Manager Review")
        check("Unassigned PM2 cannot approve", req("POST", f"/api/projects/{pid}/accept", token=t_pm2, json={}).status_code == 404)
        check("PM1 cannot call analyse-preview", req("POST", f"/api/projects/{pid}/analyse-preview", token=t_pm1).status_code == 403)
        check("PM1 cannot edit requirements", req("PATCH", f"/api/projects/{pid}/requirements/{r_re.json()['items'][0]['id']}", token=t_pm1, json={"text": "Hacked"}).status_code == 403)
        check("PM1 cannot answer clarifications on behalf of client", req("POST", f"/api/projects/{pid}/clarifications/{r_re.json()['questions'][0]['id']}/answer", token=t_pm1, json={"answer": "Spoofed"}).status_code == 403)

        # 12. Revision -> update -> resubmit -> approve -> start -> complete
        check("Revise without deadline rejected", req("POST", f"/api/projects/{pid}/revise", token=t_pm1, json={"reason": "Need date"}).status_code == 422)
        check("Revise without reason rejected", req("POST", f"/api/projects/{pid}/revise", token=t_pm1, json={"reason": "   ", "deadline": "2027-02-01"}).status_code == 409)
        r_rev = req("POST", f"/api/projects/{pid}/revise", token=t_pm1, json={"reason": "Add date and gateway.", "missing_items": "Brand guide", "deadline": "2027-02-01"})
        check("PM1 requests revision", r_rev.status_code == 200 and r_rev.json()["status"] == "Revision Requested")
        check("Client updates project in revision", req("PATCH", f"/api/projects/{pid}", token=t_client, json={"date": "2027-04-30"}).status_code == 200)
        check("Client resubmits -> Under PM Review", req("POST", f"/api/projects/{pid}/submit", token=t_client, json={}).json()["status"] == "Under Project Manager Review")
        check("PM1 accepts -> Approved", req("POST", f"/api/projects/{pid}/accept", token=t_pm1, json={}).json()["status"] == "Approved")
        check("PM1 starts -> In Progress", req("POST", f"/api/projects/{pid}/start", token=t_pm1, json={}).json()["status"] == "In Progress")
        check("PM1 completes -> Completed", req("POST", f"/api/projects/{pid}/done", token=t_pm1, json={}).json()["status"] == "Completed")

        # 13. Terminal state locks
        check("Completed cannot return to submit", req("POST", f"/api/projects/{pid}/submit", token=t_client, json={}).status_code == 409)
        check("Completed cannot be declined", req("POST", f"/api/projects/{pid}/decline", token=t_pm1, json={"reason": "late"}).status_code == 409)
        check("Completed cannot be reassigned", req("PUT", f"/api/projects/{pid}/assignment", token=t_admin, json={"kind": "pm", "user_id": u_pm2["numeric_id"]}).status_code == 409)
        check("Completed cannot have doc requested", req("POST", f"/api/projects/{pid}/documents/request", token=t_pm1, json={"filename": "x.pdf", "purpose": "late"}).status_code == 409)

        # 14. Decline workflow lock
        p2_id = req("POST", "/api/projects", token=t_client, json={"name": "Decline Test", "desc": "Simple website"}).json()["numeric_id"]
        req("POST", f"/api/projects/{p2_id}/submit", token=t_client, json={})
        req("PUT", f"/api/projects/{p2_id}/assignment", token=t_admin, json={"kind": "pm", "user_id": u_pm1["numeric_id"]})
        check("Decline without reason rejected", req("POST", f"/api/projects/{p2_id}/decline", token=t_pm1, json={"reason": ""}).status_code == 409)
        check("PM1 declines project", req("POST", f"/api/projects/{p2_id}/decline", token=t_pm1, json={"reason": "Out of scope"}).json()["status"] == "Declined")
        check("Declined cannot become approved", req("POST", f"/api/projects/{p2_id}/accept", token=t_pm1, json={}).status_code == 409)

        # 15. Admin endpoints blocked for non-admin
        check("Client blocked from /api/analytics", req("GET", "/api/analytics", token=t_client).status_code == 403)
        check("Client blocked from /api/logs", req("GET", "/api/logs", token=t_client).status_code == 403)
        check("Client blocked from /api/permissions", req("GET", "/api/permissions", token=t_client).status_code == 403)
        check("PM blocked from POST /api/users", req("POST", "/api/users", token=t_pm1, json={"name": "X", "email": "x@x.com", "password": "Password1234!", "role": "Admin"}).status_code == 403)

        # 16. Privacy & demo integrity checks
        cu = req("GET", "/api/users", token=t_client).json()
        other_emails = [u["email"] for u in cu if u["id"] != u_client["id"] and u.get("email")]
        check("Client GET /api/users hides other emails", len(other_emails) == 0, str(other_emails))

        r_demo2 = req("GET", "/api/projects/2", token=t_admin).json()
        bad_seeded = [i["text"] for i in r_demo2["items"] if i["state"] == "confirmed" and i["q"] and not i["ans"]]
        check("No seeded demo item confirmed with unanswered question", len(bad_seeded) == 0, str(bad_seeded))

        # 17. Partner/Client deliverable RBAC check
        dl_list = req("GET", "/api/projects/1", token=t_partner).json()["deliverables"]
        check(
            "Client cannot edit Partner deliverable directly",
            req("PATCH", f"/api/projects/1/deliverables/{dl_list[0]['id']}", token=t_client, json={"status": "Completed"}).status_code == 403,
        )

        # 18. AI engine coverage on Tests C and D
        prev_c = req("POST", "/api/ai/preview", token=t_client, json={"name": "Test C", "desc": "Build an online shopping platform with customer accounts, product search, cart and payment integration."}).json()
        texts_c = " ".join(i["text"].lower() for i in prev_c["requirements"])
        check("AI Test C detects shopping cart", "cart" in texts_c, texts_c)
        check("AI Test C detects customer accounts", "auth" in texts_c or "account" in texts_c, texts_c)
        check("AI Test C detects commerce objective", "online" in texts_c and "sell" in texts_c, texts_c)

        prev_d = req("POST", "/api/ai/preview", token=t_client, json={"name": "Test D", "desc": "Build a mobile application for students. It should support 10,000 users, work offline and synchronise data when internet connectivity returns."}).json()
        texts_d = " ".join(i["text"].lower() for i in prev_d["requirements"])
        check("AI Test D detects scale (10,000 users)", "scale" in texts_d or "user capacity" in texts_d or "10,000" in texts_d, texts_d)
        check("AI Test D detects offline / sync", "offline" in texts_d or "sync" in texts_d, texts_d)

        print(f"\nTOTAL FAILURES: {len(findings)}")
        return 1 if findings else 0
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
        if (root / "uploads").exists():
            for f in set((root / "uploads").glob("*")) - uploads_before:
                try:
                    f.unlink(missing_ok=True)
                except PermissionError:
                    pass


if __name__ == "__main__":
    raise SystemExit(main())
