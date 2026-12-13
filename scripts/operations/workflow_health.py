"""Read-only Actions inventory. A report is not a release certificate."""
import argparse
import concurrent.futures
import datetime as dt
import json
import os
from pathlib import Path
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import yaml

ROOT = Path(".github/workflows")
RETIRED = {"deploy-persistence-backend.yml"}
MAIN_EVENTS = {"push", "schedule", "workflow_dispatch", "workflow_run"}
PROTECTED_JOBS = {
    "cloudflare-native-ssr-staging.yml": ("deploy-staging", "licensed-acceptance"),
    "cove-protected-canonical-phase-staging.yml": ("protected_cold_and_concurrency",),
    "cloudflare-full-app-candidate.yml": ("candidate-deploy",),
    "cove-commerce-private-qa-deploy.yml": ("private-commerce", "authenticated-commerce"),
    "isolated-music-high-throughput-qa.yml": (
        "licensed-source-intake", "isolated-full-decode-qa",
        "isolated-acoustic-analysis (0)", "isolated-acoustic-analysis (1)",
        "isolated-acoustic-analysis (2)", "isolated-acoustic-analysis (3)",
    ),
}
OPTIONAL_SCHEDULE = {"isolated-music-high-throughput-qa.yml"}
SELF = "cove-workflow-health.yml"


def triggers(source):
    value = yaml.load(source, Loader=yaml.BaseLoader)["on"]
    if isinstance(value, str):
        return {value: None}
    if isinstance(value, list):
        return dict.fromkeys(value)
    if not isinstance(value, dict):
        raise ValueError("Missing or invalid workflow triggers")
    return value


def event_branches(event, config):
    """Use literal push branch filters, not an unrelated main run.
    For wildcard/tag-only filters inspect the latest event across refs.
    Scheduled/manual main operations retain their reviewed-main lane.
    """
    if event == "push" and isinstance(config, dict):
        branches = config.get("branches")
        if isinstance(branches, list) and branches:
            if all(isinstance(b, str) and b and not any(c in b for c in "*?[]!+\\") for b in branches):
                return tuple(dict.fromkeys(branches))
            return (None,)
        if config.get("tags") or config.get("branches-ignore"):
            return (None,)
    return ("main",) if event in MAIN_EVENTS else (None,)


def classify(run, required_jobs=(), jobs=(), optional=False):
    if run is None:
        return "NOT_OBSERVED"
    if run["status"] != "completed":
        return "PENDING"
    result = run["conclusion"]
    if result == "skipped" and optional:
        return "OPTIONAL_SKIPPED"
    if result != "success":
        return result.upper() if result else "UNKNOWN"
    for name in required_jobs:
        selected = [j for j in jobs if j["name"] == name or j["name"].startswith(name + " (")]
        if not selected or not all(j["conclusion"] == "success" for j in selected):
            return "LIVE_NOT_VERIFIED"
    if jobs and not any(j["conclusion"] == "success" for j in jobs):
        return "NO_EXECUTED_JOB"
    return "PASSED"


class Api:
    def __init__(self, repo, token):
        if repo != "JibrilMohamud/cove" or not token:
            raise ValueError("Expected Cove repository and Actions read token")
        self.base = "https://api.github.com/repos/" + repo
        self.token = token
        self.lock = threading.Lock()
        self.calls = 0

    def get(self, path, **query):
        with self.lock:
            self.calls += 1
            if self.calls > 850:
                raise RuntimeError("API inventory budget exhausted; report is incomplete")
        url = self.base + path + ("?" + urllib.parse.urlencode(query) if query else "")
        request = urllib.request.Request(url, headers={
            "Authorization": "Bearer " + self.token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "CoveWorkflowHealth/1.0",
        })
        for attempt in range(3):
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    return json.load(response)
            except urllib.error.HTTPError as error:
                if error.code not in (429, 502, 503, 504) or attempt == 2:
                    raise RuntimeError("GitHub inventory HTTP " + str(error.code)) from None
            except (OSError, TimeoutError):
                if attempt == 2:
                    raise
            time.sleep(2 ** attempt)
        raise RuntimeError("Unreachable API retry state")

    def pages(self, path, key=None, **query):
        rows = []
        for page in range(1, 101):
            response = self.get(path, per_page=100, page=page, **query)
            batch = response[key] if key else response
            rows.extend(batch)
            if len(batch) < 100:
                if key and response.get("total_count", len(rows)) > len(rows):
                    raise RuntimeError("GitHub inventory unexpectedly truncated")
                return rows
        raise RuntimeError("Pagination limit reached; report is incomplete")


def run_record(run):
    if not run:
        return None
    return {key: run.get(key) for key in
            ("id", "head_sha", "event", "created_at", "updated_at", "status",
             "conclusion", "run_attempt", "html_url")}


def inspect_lane(api, workflow, event, branch):
    query = {"event": event, "per_page": 1}
    if branch is not None:
        query["branch"] = branch
    response = api.get("/actions/workflows/" + str(workflow["id"]) + "/runs", **query)
    run = next(iter(response["workflow_runs"]), None)
    file = Path(workflow["path"]).name
    required = PROTECTED_JOBS.get(file, ()) if (
        event == "workflow_dispatch" or (event == "schedule" and file in OPTIONAL_SCHEDULE)
    ) else ()
    jobs = []
    if run and run["status"] == "completed" and (required or event == "schedule"):
        jobs = api.pages("/actions/runs/" + str(run["id"]) + "/jobs", "jobs", filter="latest")
    status = classify(run, required, jobs, event == "schedule" and file in OPTIONAL_SCHEDULE)
    return {"path": workflow["path"], "event": event, "branch": branch, "status": status,
            "run": run_record(run), "jobs": [{"name": j["name"], "conclusion": j["conclusion"]}
                                             for j in jobs]}


def inspect_pr(api, pr):
    # Current open PR head, not a failed superseded or closed PR commit.
    runs = api.pages("/actions/runs", "workflow_runs", event="pull_request",
                     head_sha=pr["head"]["sha"])
    latest = {}
    for run in runs:
        key = run["workflow_id"]
        if key not in latest or run["id"] > latest[key]["id"]:
            latest[key] = run
    results = [{"name": r["name"], "status": classify(r), "run": run_record(r)}
               for r in latest.values()]
    return {"number": pr["number"], "head_sha": pr["head"]["sha"],
            "draft": pr["draft"], "runs": results}


def build_report(api):
    definitions = {str(p): triggers(p.read_text()) for p in sorted(ROOT.glob("*.y*ml"))}
    inventory = api.pages("/actions/workflows", "workflows")
    by_path = {w["path"]: w for w in inventory}
    catalog, tasks = [], []
    for path, events in definitions.items():
        if Path(path).name == SELF:
            continue  # This audit cannot certify itself while it is running.
        workflow = by_path.get(path)
        state = workflow["state"] if workflow else "NOT_REGISTERED"
        catalog.append({"path": path, "state": state, "triggers": sorted(events),
                        "retired": Path(path).name in RETIRED})
        if state == "active":
            for event in events:
                if event not in ("pull_request", "workflow_call"):
                    tasks.extend((workflow, event, branch) for branch in event_branches(event, events[event]))
    prs = api.pages("/pulls", state="open")
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        lanes = list(pool.map(lambda pair: inspect_lane(api, *pair), tasks))
        pr_results = list(pool.map(lambda pr: inspect_pr(api, pr),
                                   (pr for pr in prs if not pr["draft"])))
    exceptions = [r for r in lanes if r["status"] != "PASSED"]
    for row in catalog:
        if row["retired"] and row["state"] != "disabled_manually":
            exceptions.append({"path": row["path"], "status": "RETIREMENT_NOT_VERIFIED"})
        elif not row["retired"] and row["state"] != "active":
            exceptions.append({"path": row["path"], "status": "UNEXPECTED_INACTIVE"})
    for pr in pr_results:
        if not pr["runs"]:
            exceptions.append({"pr": pr["number"], "status": "NO_PR_RUNS_OBSERVED"})
        for run in pr["runs"]:
            if run["status"] not in ("PASSED",):
                exceptions.append({"pr": pr["number"], **run})
    return {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "mainSha": os.environ.get("GITHUB_SHA"),
        "sourceDefinitions": len(definitions), "workflows": catalog, "lanes": lanes,
        "apiOnlyWorkflows": [{"path": w["path"], "state": w["state"]} for w in inventory
                             if w["path"] not in definitions],
        "openPullRequests": pr_results, "draftPullRequests": sum(p["draft"] for p in prs),
        "exceptions": exceptions, "allObservedLanesPassed": not exceptions,
        "limits": ["Path-filtered workflows may have older source SHAs.",
                   "Literal push branches are inspected independently; wildcard/tag lanes use the latest event across refs.",
                   "Latest observed outcomes are not a guarantee against future failures.",
                   "Manual workflows with no run are unverified; optional disabled QA is not a pass.",
                   "Draft PRs and workflow_call are inventoried but not certified as independent runs.",
                   "This report does not replace live staging, production deployment or rights checks."],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--certify", action="store_true")
    args = parser.parse_args()
    report = build_report(Api(os.environ["GITHUB_REPOSITORY"], os.environ["GH_TOKEN"]))
    out = Path("artifacts/workflow-health.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n")
    status = "ALL OBSERVED LANES PASSED" if report["allObservedLanesPassed"] else "NOT CERTIFIED"
    lines = ["## Cove workflow health: " + status,
             "Source definitions: " + str(report["sourceDefinitions"]),
             "Observed event lanes: " + str(len(report["lanes"])),
             "Non-draft PRs inspected: " + str(len(report["openPullRequests"])),
             "Exceptions: " + str(len(report["exceptions"])), "",
             "| Workflow or PR | Event | Status | Run |", "|---|---|---|---|"]
    for row in report["exceptions"]:
        run = row.get("run") or {}
        name = row.get("path") or ("PR #" + str(row.get("pr")) + " " + row.get("name", ""))
        link = "[run](" + run["html_url"] + ")" if run.get("html_url") else "-"
        event = row.get("event", "-")
        if row.get("branch"):
            event += " (" + row["branch"] + ")"
        lines.append("| " + name.replace("|", "\\|") + " | " + event.replace("|", "\\|")
                     + " | " + row["status"] + " | " + link + " |")
    lines.extend(["", "Full inventory, exact run SHAs and job outcomes: workflow-health.json."])
    summary = "\n".join(lines) + "\n"
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as file:
            file.write(summary)
    return int(args.certify and not report["allObservedLanesPassed"])


if __name__ == "__main__":
    raise SystemExit(main())
