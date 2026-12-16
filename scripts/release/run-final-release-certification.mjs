import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { runChild, requiredJobsPassed } from "./run-credential-retirement-hosted-acceptance.mjs";
import { verifyFinalProduction } from "./verify-final-production.mjs";

export const FINAL_CHILDREN = [
  {
    name: "cove-exclusive-primary-d1-writer-audit.yml",
    jobs: ["live-physical-audit"],
    inputs: { confirm_readonly_physical_audit: "true" },
  },
  {
    name: "paid-legal-full-schema-private-qa.yml",
    jobs: ["real-test-payment-to-private-owner"],
    inputs: { confirm_isolated_qa: "true", confirm_owner_state_rollback: "true" },
  },
  {
    name: "cove-commerce-private-qa-deploy.yml",
    jobs: ["private-commerce", "authenticated-commerce"],
    inputs: { confirm_protected_cloudflare_action: "true" },
  },
  {
    name: "cove-biosync-owner-cutover-offline.yml",
    jobs: ["hosted-qa-data-plane-readonly", "hosted-qa-owner-atomic-write"],
    inputs: { confirm_isolated_biosync_qa: "true", confirm_hosted_owner_write: "true" },
  },
  {
    name: "cove-stage-protected-worker-rollback.yml",
    jobs: ["isolate-deploy-two-versions-and-restore"],
    inputs: { confirm_isolated_worker_rehearsal: "true" },
  },
  {
    name: "fast-storefront-real-catalog-acceptance.yml",
    jobs: ["protected-real-catalog-acceptance"],
    inputs: { confirm_real_catalog_readonly: "true" },
    phase: "final-performance",
  },
];
export function finalVerdict(report) {
  const problems = [...(report.production?.assessment?.problems || [])];
  if (report.production?.assessment?.passed !== true)
    problems.push("production_legal_and_commerce_readiness_unverified");
  if (report.production?.deploymentVerified !== true)
    problems.push("production_deployment_unverified");
  if (
    report.children?.length !== FINAL_CHILDREN.length ||
    !FINAL_CHILDREN.every((task) =>
      report.children.some((x) => x.workflow === task.name && x.passed === true),
    )
  )
    problems.push("required_hosted_acceptance_incomplete");
  if (report.performance?.passed !== true) problems.push("final_production_performance_unverified");
  if (report.finalDeploymentVerified !== true)
    problems.push("production_changed_during_campaign_or_final_recheck_missing");
  const witness =
    report.finalProduction?.assessment?.readiness?.commerce?.liveWitness ??
    report.production?.assessment?.readiness?.commerce?.liveWitness;
  return {
    ready: problems.length === 0,
    verdict: problems.length ? "NO-GO" : "RELEASE-READY",
    problems: [...new Set(problems)],
    liveTransactionObservation: {
      requiredForRelease: false,
      status: witness?.verified === true ? "VERIFIED" : "NOT_VERIFIED",
      ...(witness?.verified !== true && typeof witness?.reason === "string"
        ? { reason: witness.reason }
        : {}),
    },
  };
}
export async function certifyFinalRelease(env = process.env) {
  const sha = env.REVIEWED_SHA;
  assert.equal(env.GITHUB_REPOSITORY, "JibrilMohamud/cove");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.match(sha || "", /^[a-f0-9]{40}$/);
  assert.equal(sha, env.GITHUB_SHA);
  const gh = (args) =>
    execFileSync("gh", args, {
      encoding: "utf8",
      timeout: 60000,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  assert.equal(
    gh(["api", "repos/JibrilMohamud/cove/git/ref/heads/main", "--jq", ".object.sha"]),
    sha,
    "Main advanced before certification",
  );
  const dir = "artifacts/final-release";
  mkdirSync(dir, { recursive: true });
  const report = {
    schema: "cove.final-release-certification.v1",
    sha,
    startedAt: new Date().toISOString(),
    children: [],
  };
  const save = () =>
    writeFileSync(
      dir + "/verdict.json",
      JSON.stringify({ ...report, ...finalVerdict(report) }, null, 2) + "\n",
    );
  save();
  try {
    report.production = await verifyFinalProduction(env);
  } catch (error) {
    report.production = { deploymentVerified: false, error: error.message };
  }
  save();
  // Child proofs remain distinct: TEST certifies the payment lifecycle without
  // moving funds. LIVE configuration and positive legal authority still require
  // production evidence; a genuine LIVE round trip is monitored separately.
  // Only isolated QA mutations overlap. The parent never holds a child's lock.
  const executeChild = async (task) => {
    let result;
    try {
      result = await runChild(task, sha);
    } catch (error) {
      result = {
        workflow: task.name,
        passed: false,
        conclusion: "dispatch-or-evidence-failure",
        detail: error.message.split("\n")[0].slice(0, 500),
      };
    }
    report.children.push(result);
    save();
    console.log(JSON.stringify(result));
    if (result.runId) {
      const destination = dir + "/children/" + task.name.replace(".yml", "");
      mkdirSync(destination, { recursive: true });
      try {
        gh([
          "run",
          "download",
          String(result.runId),
          "-R",
          "JibrilMohamud/cove",
          "--dir",
          destination,
        ]);
      } catch (error) {
        result.artifactNote = error.message.split("\n")[0].slice(0, 300);
      }
      if (!result.passed) {
        try {
          writeFileSync(
            destination + "/failure.log",
            gh(["run", "view", String(result.runId), "-R", "JibrilMohamud/cove", "--log-failed"]),
          );
        } catch {}
      }
    }
    save();
  };
  const substantiveChildren = FINAL_CHILDREN.filter((task) => task.phase !== "final-performance");
  await Promise.all(substantiveChildren.map(executeChild));
  const substantive =
    report.production?.deploymentVerified === true &&
    report.production.assessment.passed &&
    report.children.length === substantiveChildren.length &&
    report.children.every((x) => x.passed);
  if (substantive) {
    // This complete-catalog behavior/browser exercise shares the physical
    // audit lock and includes load checks. It runs only after all substantive
    // proofs, never concurrently with the audit or another mutable fixture.
    for (const task of FINAL_CHILDREN.filter((task) => task.phase === "final-performance"))
      await executeChild(task);
    try {
      assert.ok(
        report.children.every((x) => x.passed),
        "Full real-catalog acceptance failed",
      );
      execFileSync(process.execPath, ["scripts/performance/certify-public-production.mjs"], {
        stdio: "inherit",
        timeout: 900000,
      });
      report.performance = JSON.parse(
        readFileSync("artifacts/final-release/performance.json", "utf8"),
      );
    } catch (error) {
      report.performance = { passed: false, error: error.message.split("\n")[0] };
    }
  } else
    report.performance = {
      passed: false,
      reason: "substantive_release_prerequisites_failed; performance_runs_last",
    };
  try {
    const after = await verifyFinalProduction(env);
    report.finalDeploymentVerified =
      after.deploymentVerified &&
      JSON.stringify(after.manifest) === JSON.stringify(report.production.manifest);
    report.finalProduction = after;
    const before = report.production.assessment;
    report.production.assessment = {
      ...before,
      passed: before?.passed === true && after.assessment.passed === true,
      problems: [...new Set([...(before?.problems || []), ...after.assessment.problems])],
    };
  } catch (error) {
    report.finalDeploymentVerified = false;
    report.finalDeploymentError = error.message;
  }
  report.finishedAt = new Date().toISOString();
  save();
  const verdict = finalVerdict(report);
  if (env.GITHUB_STEP_SUMMARY)
    writeFileSync(
      env.GITHUB_STEP_SUMMARY,
      "## " +
        verdict.verdict +
        "\n\nCommit: `" +
        sha +
        "`\n\n" +
        (verdict.problems.length
          ? verdict.problems.map((x) => "- " + x).join("\n")
          : "All required production and hosted checks passed.") +
        "\n\nLIVE payment/refund observation (not required for release): **" +
        verdict.liveTransactionObservation.status +
        "**\n",
      { flag: "a" },
    );
  console.log(JSON.stringify(verdict));
  return verdict;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--self-test")) {
    assert.equal(
      requiredJobsPassed(
        [{ name: "required", status: "completed", conclusion: "skipped" }],
        ["required"],
      ),
      false,
    );
    assert.equal(finalVerdict({}).ready, false);
    console.log("PASS: incomplete or skipped evidence cannot certify a release");
  } else
    certifyFinalRelease()
      .then((x) => {
        if (!x.ready) process.exitCode = 1;
      })
      .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
      });
}
