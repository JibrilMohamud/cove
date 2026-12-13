import unittest
from workflow_health import classify, triggers, event_branches, inspect_lane, PROTECTED_JOBS


class WorkflowHealthTests(unittest.TestCase):
    def test_trigger_shapes(self):
        self.assertEqual(set(triggers("on: [push, pull_request]\n")), {"push", "pull_request"})
        self.assertEqual(set(triggers("on:\n  schedule:\n    - cron: '0 * * * *'\n  workflow_dispatch:\n")), {"schedule", "workflow_dispatch"})
        self.assertEqual(set(triggers("on: push\n")), {"push"})

    def test_literal_push_branch_filters_are_not_redirected_to_main(self):
        config = triggers("on:\n  push:\n    branches: [fix/catalog-cover-and-detail-first-open]\n    paths: ['scripts/**']\n")
        self.assertEqual(event_branches("push", config["push"]), ("fix/catalog-cover-and-detail-first-open",))
        self.assertEqual(event_branches("push", {"branches": ["main", "release"]}), ("main", "release"))
        self.assertEqual(event_branches("push", {"branches": ["release/**"]}), (None,))
        self.assertEqual(event_branches("push", {"tags": ["v*"]}), (None,))
        self.assertEqual(event_branches("schedule", None), ("main",))

        class FakeApi:
            def get(self, path, **query):
                if query != {"event": "push", "per_page": 1, "branch": "fix/catalog-cover-and-detail-first-open"}:
                    raise AssertionError(query)
                return {"workflow_runs": [{"status": "completed", "conclusion": "success"}]}

        row = inspect_lane(FakeApi(), {"id": 1, "path": ".github/workflows/cove-epub-cover-backfill.yml"}, "push", "fix/catalog-cover-and-detail-first-open")
        self.assertEqual(row["status"], "PASSED")
        self.assertEqual(row["branch"], "fix/catalog-cover-and-detail-first-open")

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

    def test_commerce_and_music_require_every_live_job(self):
        success = {"status": "completed", "conclusion": "success"}
        for filename in ("cove-commerce-private-qa-deploy.yml", "isolated-music-high-throughput-qa.yml"):
            names = PROTECTED_JOBS[filename]
            jobs = [{"name": name, "conclusion": "success"} for name in names]
            self.assertEqual(classify(success, names, jobs), "PASSED")
            self.assertEqual(classify(success, names, jobs[:-1]), "LIVE_NOT_VERIFIED")
            jobs[-1]["conclusion"] = "skipped"
            self.assertEqual(classify(success, names, jobs), "LIVE_NOT_VERIFIED")


if __name__ == "__main__":
    unittest.main()
