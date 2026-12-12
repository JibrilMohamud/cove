import unittest
from workflow_health import classify, triggers


class WorkflowHealthTests(unittest.TestCase):
    def test_trigger_shapes(self):
        self.assertEqual(set(triggers("on: [push, pull_request]\n")), {"push", "pull_request"})
        self.assertEqual(set(triggers("on:\n  schedule:\n    - cron: '0 * * * *'\n  workflow_dispatch:\n")), {"schedule", "workflow_dispatch"})
        self.assertEqual(set(triggers("on: push\n")), {"push"})

    def test_never_treat_skips_or_pending_as_live_passes(self):
        success = {"status": "completed", "conclusion": "success"}
        self.assertEqual(classify(None), "NOT_OBSERVED")
        self.assertEqual(classify({"status": "queued"}), "PENDING")
        self.assertEqual(classify({"status": "completed", "conclusion": "failure"}), "FAILURE")
        self.assertEqual(classify({"status": "completed", "conclusion": "skipped"}), "SKIPPED")
        self.assertEqual(classify({"status": "completed", "conclusion": "skipped"}, optional=True), "OPTIONAL_SKIPPED")
        self.assertEqual(classify(success, ("deploy-staging",), [{"name": "deploy-staging (a)", "conclusion": "skipped"}]), "LIVE_NOT_VERIFIED")
        self.assertEqual(classify(success, ("deploy-staging",), [{"name": "deploy-staging (a)", "conclusion": "success"}]), "PASSED")
        self.assertEqual(classify(success, ("deploy-staging",), []), "LIVE_NOT_VERIFIED")


if __name__ == "__main__":
    unittest.main()
