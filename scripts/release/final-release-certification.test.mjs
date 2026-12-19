import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FINAL_CHILDREN,
  finalVerdict,
  verifyFleet,
  canRunChildren,
} from "./run-final-release-certification.mjs";
import { assessProductionReadiness, readOwnerReadiness } from "./verify-final-production.mjs";
import { assessPublicSamples, targets } from "../performance/certify-public-production.mjs";

test("TEST children, writer exclusivity and complete quarantine cannot imply commercial readiness", () => {
  const readiness = assessProductionReadiness({
    schema: "cove.production-release-readiness.v1",
    observedAtMs: Date.now(),
    ownerEnabled: true,
    physicalOwnerEnrolled: true,
    classifiedProducts: 82247,
    independentlyAuthorizedScopes: 0,
    positiveAuthorityReady: false,
    commerce: {
      enabled: false,
      liveConfigured: true,
    },
  });
  const report = {
    production: { deploymentVerified: true, assessment: readiness },
    children: FINAL_CHILDREN.map((x) => ({ workflow: x.name, passed: true })),
    performance: { passed: true },
    finalDeploymentVerified: true,
  };
  assert.equal(finalVerdict(report).ready, false);
  assert.ok(finalVerdict(report).problems.includes("no_current_legal_basis_for_distribution"));
});
test("commerce launch readiness does not require a LIVE payment or refund", () => {
  const readiness = {
    schema: "cove.production-release-readiness.v1",
    observedAtMs: Date.now(),
    ownerEnabled: true,
    physicalOwnerEnrolled: true,
    classifiedProducts: 82247,
    independentlyAuthorizedScopes: 1,
    positiveAuthorityReady: true,
    scheduledWork: { healthy: true },
    commerce: { enabled: true, liveConfigured: true },
  };
  const children = FINAL_CHILDREN.map((x) => ({ workflow: x.name, passed: true }));
  const reportFor = (value) => ({
    production: { deploymentVerified: true, assessment: assessProductionReadiness(value) },
    children,
    performance: { passed: true },
    finalDeploymentVerified: true,
  });

  const verdict = finalVerdict(reportFor(readiness));
  assert.equal(verdict.ready, true);
  // No live transaction is inspected or reported anywhere in the verdict.
  assert.deepEqual(Object.keys(verdict).sort(), ["problems", "ready", "skipped", "verdict"]);
  assert.doesNotMatch(JSON.stringify(verdict), /live(?:Transaction|Witness)|LIVE payment/i);

  // Production configuration, positive authority and both mandatory real
  // TEST commerce children remain required.
  for (const [commerce, problem] of [
    [{ ...readiness.commerce, liveConfigured: false }, "stripe_live_configuration_incomplete"],
    [{ ...readiness.commerce, enabled: false }, "production_commerce_routes_not_enrolled"],
  ]) {
    const verdict = finalVerdict(reportFor({ ...readiness, commerce }));
    assert.equal(verdict.ready, false);
    assert.ok(verdict.problems.includes(problem));
  }
  assert.equal(
    finalVerdict(reportFor({ ...readiness, positiveAuthorityReady: false })).ready,
    false,
  );
  for (const workflow of [
    "paid-legal-full-schema-private-qa.yml",
    "cove-commerce-private-qa-deploy.yml",
  ]) {
    const report = reportFor(readiness);
    report.children = children.map((child) =>
      child.workflow === workflow ? { ...child, passed: false } : child,
    );
    assert.equal(finalVerdict(report).ready, false);
    report.children = children.filter((child) => child.workflow !== workflow);
    assert.equal(finalVerdict(report).ready, false);
  }
});

test("every required child and final deployment recheck is necessary", () => {
  const report = {
    production: { deploymentVerified: true, assessment: { passed: true, problems: [] } },
    children: FINAL_CHILDREN.map((x) => ({ workflow: x.name, passed: true })),
    performance: { passed: true },
    finalDeploymentVerified: true,
  };
  assert.equal(finalVerdict(report).ready, true);
  for (const child of report.children) {
    child.passed = false;
    assert.equal(finalVerdict(report).ready, false);
    child.passed = true;
  }
  assert.equal(finalVerdict({ ...report, finalDeploymentVerified: false }).ready, false);
  assert.equal(finalVerdict({ ...report, performance: { passed: false } }).ready, false);
});
test("cohort and sustained policies retain outliers while rejecting ceiling, drops and missing requests", () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({
    ttfbMs: i === 1999 ? 1499 : 100,
    valid: true,
    launchDelayMs: 0,
  }));
  assert.equal(assessPublicSamples(rows, 2000, { sustained: true }).passed, true);
  rows[1999].ttfbMs = 1500;
  assert.equal(assessPublicSamples(rows, 2000, { sustained: true }).passed, false);
  assert.equal(assessPublicSamples(rows.slice(0, 1999), 2000, { sustained: true }).passed, false);
  const small = [100, 200, 649, 1200].map((ttfbMs) => ({ ttfbMs, valid: true, launchDelayMs: 0 }));
  assert.equal(assessPublicSamples(small, 4).passed, true);
  small[2].ttfbMs = 650;
  assert.equal(assessPublicSamples(small, 4).passed, false);
});
test("recent or missing production schedule evidence cannot certify reliability", () => {
  const value = {
    schema: "cove.production-release-readiness.v1",
    observedAtMs: Date.now(),
    ownerEnabled: true,
    physicalOwnerEnrolled: true,
    classifiedProducts: 82247,
    independentlyAuthorizedScopes: 1,
    positiveAuthorityReady: true,
    commerce: { enabled: true, liveConfigured: true },
  };
  for (const scheduledWork of [
    undefined,
    { healthy: false },
    { healthy: false, recentFailures: 1 },
  ]) {
    const r = assessProductionReadiness({ ...value, scheduledWork });
    assert.equal(r.passed, false);
    assert.ok(r.problems.includes("production_scheduled_reliability_unverified"));
  }
  assert.equal(
    assessProductionReadiness({ ...value, scheduledWork: { healthy: true } }).passed,
    true,
  );
});

test("complete real-catalog search/browser acceptance is required and deferred to performance phase", () => {
  const catalog = FINAL_CHILDREN.find(
    (x) => x.name === "fast-storefront-real-catalog-acceptance.yml",
  );
  assert.deepEqual(catalog.jobs, ["protected-real-catalog-acceptance"]);
  assert.equal(catalog.inputs.confirm_real_catalog_readonly, "true");
  assert.equal(catalog.phase, "final-performance");
});

test("normal in-flight schedules wait for durable completion; failures are not retried or waived", async () => {
  const minute = Math.floor(Date.now() / 60000);
  const latest = Array.from({ length: 7 }, (_, i) => ({
    state: i === 0 ? "pending" : "complete",
    slot: minute,
  }));
  let calls = 0,
    pauses = 0;
  const result = await readOwnerReadiness(
    "https://fixture.invalid",
    async () =>
      Response.json({
        scheduledWork:
          ++calls === 1
            ? { healthy: false, recentFailures: 0, latest }
            : { healthy: true, recentFailures: 0 },
      }),
    async () => {
      pauses++;
    },
  );
  assert.equal(result.scheduledWork.healthy, true);
  assert.equal(calls, 2);
  assert.equal(pauses, 1);
  calls = 0;
  const failed = await readOwnerReadiness(
    "https://fixture.invalid",
    async () => {
      calls++;
      return Response.json({ scheduledWork: { healthy: false, recentFailures: 1, latest } });
    },
    async () => assert.fail("Failed work must not be retried"),
  );
  assert.equal(failed.scheduledWork.healthy, false);
  assert.equal(calls, 1);
  calls = 0;
  const pending = await readOwnerReadiness(
    "https://fixture.invalid",
    async () => {
      calls++;
      return Response.json({ scheduledWork: { healthy: false, recentFailures: 0, latest } });
    },
    async () => {},
  );
  assert.equal(calls, 31);
  assert.equal(pending.scheduledWork.healthy, false);
});

test("failed preflight blocks dispatch and distinguishes missing checks from failed runs", () => {
  const production = {
    deploymentVerified: true,
    assessment: { passed: false, problems: ["production_commerce_routes_not_enrolled"] },
  };
  assert.equal(canRunChildren(production), false);
  assert.equal(canRunChildren({ ...production, assessment: { passed: true, problems: [] } }), true);
  const verdict = finalVerdict({ production });
  assert.deepEqual(verdict.problems, production.assessment.problems);
  assert.equal(verdict.ready, false);
  assert.ok(verdict.skipped.includes("cove-production-performance-acceptance.yml"));
  const failed = finalVerdict({
    production,
    children: [{ workflow: FINAL_CHILDREN[0].name, runId: 49996593581, passed: false }],
  });
  assert.ok(failed.problems.some((p) => p.includes("49996593581")));
});

test("only the reviewed fleet run with both full phases and all four verified ingresses qualifies", () => {
  const phase = {
    offered: 2000,
    responses: 2000,
    valid: 2000,
    rows: Array.from({ length: 2000 }, (_, slot) => ({
      slot,
      status: 200,
      valid: true,
      htmlContentType: true,
      cards: 1,
      launchDelayMs: 0,
      ttfbMs: slot < 1900 ? 599 : slot < 1980 ? 799 : 1499,
    })),
    passed: true,
    p95Ms: 599,
    p99Ms: 799,
    maxMs: 1499,
  };
  const proof = {
    sha: "main-sha",
    runId: "7",
    passed: true,
    diagnosticsPassed: true,
    browser: { passed: true },
    geography: {
      passed: true,
      routes: targets.map((t) => ({ ...t, address: "192.0.2.1", dns: 4 })),
      cohorts: targets.map(({ city, asn, colo }) => ({
        requested: colo,
        passed: true,
        rows: Array.from({ length: 4 }, () => ({
          requested: colo,
          colo,
          city,
          asn,
          country: "US",
          ray: "0123456789abcdef-" + colo,
          status: 200,
          address: "192.0.2.1",
          chargedDns: 4,
          valid: true,
          launchDelayMs: 0,
          ttfbMs: 100,
        })),
      })),
    },
    sustained: [phase, phase],
  };
  const check = (changes) => verifyFleet({ ...proof, ...changes }, "main-sha", 7);
  check({});
  for (const rows of [
    proof.geography.cohorts[0].rows.slice(1),
    proof.geography.cohorts[0].rows.map((r) => ({ ...r, ttfbMs: 651 })),
  ]) {
    const geography = structuredClone(proof.geography);
    geography.cohorts[0].rows = rows;
    assert.throws(() => check({ geography }));
  }
  for (const change of [
    { sha: "other" },
    { runId: "8" },
    { sustained: [phase] },
    { geography: { passed: true, cohorts: proof.geography.cohorts.slice(1) } },
  ])
    assert.throws(() => check(change));
  for (const change of [
    { p95Ms: 600 },
    { p99Ms: 800 },
    { maxMs: 1500 },
    { rows: phase.rows.map((r, i) => (i ? r : { ...r, ttfbMs: 1500 })) },
    { rows: phase.rows.map((r, i) => (i ? r : { ...r, slot: 1 })) },
    { valid: 1999 },
    { responses: 1999 },
    { passed: false },
  ])
    assert.throws(() => check({ sustained: [phase, { ...phase, ...change }] }));
});
