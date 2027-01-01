"""Tests for Phase 4+ architecture upgrades:
- Deterministic quotation validator (Rust/PyO3 wrapper or Python fallback)
- 7-agent orchestrated AI analysis graph
- Rate limiter & single-authoritative-provider auth logic
- Jira/GitHub integration guardrails
"""
import os
import unittest
from types import SimpleNamespace as NS

from fastapi import HTTPException

from app import ai_graph, integrations, quote_validator, security


class ArchitectureUpgradesTest(unittest.TestCase):
    def test_quote_validator_exact_normalized_and_mismatch(self):
        src = "I need a\n  \"modern,  fast\" e-commerce site that supports payments."
        exact = quote_validator.validate_quotation("supports payments", src)
        self.assertTrue(exact["valid"])
        self.assertEqual(exact["status"], "exact")
        self.assertIsNotNone(exact["start"])

        norm = quote_validator.validate_quotation("“modern, fast”", src)
        self.assertTrue(norm["valid"])
        self.assertEqual(norm["status"], "normalized")

        bad = quote_validator.validate_quotation("HIPAA certified backend", src)
        self.assertFalse(bad["valid"])
        self.assertEqual(bad["status"], "mismatch")

        empty = quote_validator.validate_quotation("   ", src)
        self.assertFalse(empty["valid"])
        self.assertEqual(empty["status"], "empty_quote")

    def test_orchestrated_ai_graph_runs_all_7_stages(self):
        res = ai_graph.run_orchestrated_analysis(
            name="Student Mobile App",
            desc="Build a mobile application for students. It should support 10,000 users and work offline.",
        )
        self.assertEqual(len(res["pipeline"]), 7)
        self.assertIn(res["orchestrator"], ("langgraph", "python-state-graph"))
        self.assertTrue(res["human_approval_required"])
        self.assertIn("validation_summary", res)
        self.assertIn("impacted_tasks", res)
        self.assertEqual(res["validation_summary"]["mismatched"], 0)
        for req in res["requirements"]:
            self.assertIn("quote_validation", req)

    def test_rate_limiter_blocks_excess_requests(self):
        lim = security.SlidingWindowRateLimiter(max_requests=2, window_seconds=60)
        lim.check("ip:1")
        lim.check("ip:1")
        with self.assertRaises(HTTPException) as ctx:
            lim.check("ip:1")
        self.assertEqual(ctx.exception.status_code, 429)

    def test_supabase_mode_rejects_local_token_issuance(self):
        old = os.environ.get("AUTH_PROVIDER")
        os.environ["AUTH_PROVIDER"] = "supabase"
        try:
            with self.assertRaises(HTTPException) as ctx:
                security.issue_local_token(1, "x" * 40)
            self.assertEqual(ctx.exception.status_code, 403)
        finally:
            if old is None:
                os.environ.pop("AUTH_PROVIDER", None)
            else:
                os.environ["AUTH_PROVIDER"] = old

    def test_integration_guardrail_blocks_unapproved_project(self):
        fake_draft = NS(id="BR-99", status="Draft", items=[NS(state="pending", text="Test", why="", src="")])
        with self.assertRaises(ValueError):
            integrations._approved_tasks(fake_draft)

        fake_approved_no_confirmed = NS(id="BR-99", status="Approved", items=[NS(state="pending", text="Test", why="", src="")])
        with self.assertRaises(ValueError):
            integrations._approved_tasks(fake_approved_no_confirmed)

        fake_approved_ok = NS(id="BR-99", status="Approved", items=[NS(state="confirmed", text="Payment flow", why="Verified", src="payments")])
        tasks = integrations._approved_tasks(fake_approved_ok)
        self.assertEqual(len(tasks), 1)

    def test_integration_status_reports_unconfigured_cleanly(self):
        st = integrations.integration_status()
        self.assertIn("jira", st)
        self.assertIn("github", st)


if __name__ == "__main__":
    unittest.main()
