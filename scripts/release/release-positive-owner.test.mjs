import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  releasePositiveOwner,
  positiveBindings,
  OWNER,
  VERIFIER,
  controlModule,
} from "./release-positive-owner.mjs";

const ORIGINAL = "00000000-0000-4000-8000-000000000001";
const READINESS = "00000000-0000-4000-8000-000000000002";
const ownerVersion = {
  id: ORIGINAL,
  main_module: "owner.mjs",
  compatibility_date: "2026-10-25",
  bindings: [
    { name: "COVE_RIGHTS_OWNER_ENABLED", type: "plain_text", text: "1" },
    { name: "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED", type: "plain_text", text: "1" },
    { name: "FORE_ENVIRONMENT", type: "plain_text", text: "production" },
    { name: "STRIPE_SECRET_KEY", type: "secret_text" },
    {
      name: "LEGAL_AUTHORITY",
      type: "durable_object_namespace",
      namespace_id: "83d7eadf3957436389a7b072120a9829",
    },
  ],
};

const positiveOwnerVersion = {
  ...ownerVersion,
  bindings: [
    ...ownerVersion.bindings.filter((b) => b.name !== "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED"),
    { name: "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED", type: "plain_text", text: "0" },
    { name: "COVE_PRODUCTION_POSITIVE_OWNER_ENABLED", type: "plain_text", text: "1" },
  ],
};

function provider({ failReadiness = false, servingPositive = false } = {}) {
  const active = { [OWNER]: ORIGINAL, [VERIFIER]: READINESS };
  const versions = {
    [ORIGINAL]: servingPositive ? positiveOwnerVersion : ownerVersion,
    [READINESS]: { id: READINESS, main_module: "readiness.mjs", bindings: [] },
  };
  const uploads = [];
  let n = 10,
    pdLive = servingPositive,
    prepared = 0;
  const request = async ({ method, path, body }) => {
    const m = path.match(/\/workers\/(?:scripts|workers)\/([^/]+)\/(\w+)(?:\/([^/?]+))?/);
    const [, script, kind, id] = m;
    if (kind === "deployments" && method === "GET")
      return {
        success: true,
        result: { deployments: [{ versions: [{ version_id: active[script], percentage: 100 }] }] },
      };
    if (kind === "deployments") {
      active[script] = body.versions[0].version_id;
      return { success: true, result: {} };
    }
    if (kind === "versions" && method === "POST") {
      const vid = "00000000-0000-4000-8000-0000000000" + n++;
      versions[vid] = { id: vid, ...body };
      uploads.push({ script, ...body, id: vid });
      return { success: true, result: { id: vid } };
    }
    if (kind === "versions") return { success: true, result: versions[id] };
    if (kind === "subdomain") return { success: true, result: { enabled: false } };
    throw Error("unexpected " + method + " " + path);
  };
  const flag = (name) => versions[active[OWNER]].bindings.find((b) => b.name === name)?.text;
  const send = async (url, init) => {
    if (url.endsWith("/cutover")) {
      assert.equal(versions[active[VERIFIER]].main_module, "verifier.mjs");
      const { action, value } = JSON.parse(init.body);
      let result;
      if (action === "public-domain-refresh") {
        assert.equal(value.seal, false, "release never seals during preparation");
        assert.equal(flag("COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED"), "1");
        result =
          ++prepared < 3 ? { state: "in-progress" } : { state: "ready-to-seal", generation: 9 };
      } else if (action === "public-domain-seal") {
        pdLive = true;
        result = { generation: 9, publicDomainScopes: 68000 };
      } else if (action === "public-domain-withdraw") {
        pdLive = false;
        result = { withdrawn: true };
      }
      return new Response(JSON.stringify(result), { status: 200 });
    }
    assert.ok(url.endsWith("/readiness"));
    const positive = flag("COVE_PRODUCTION_POSITIVE_OWNER_ENABLED") === "1";
    const ok = positive && pdLive && !failReadiness;
    return new Response(
      JSON.stringify({
        schema: "cove.production-release-readiness.v1",
        observedAtMs: Date.now(),
        ownerEnabled: true,
        physicalOwnerEnrolled: true,
        classifiedProducts: 82247,
        quarantine: !positive,
        positiveAuthorityReady: ok,
        publicDomain: {
          generation: 9,
          scopes: 68000,
          sampleAllowed: ok,
          sample: {
            basis: "public-domain",
            territory: "US",
            language: "en",
            format: "ebook",
            channel: "retail",
            distributionSha256: "a".repeat(64),
          },
        },
        scheduledWork: { healthy: true },
        commerce: { enabled: ok, liveConfigured: true },
      }),
      { status: 200 },
    );
  };
  return { request, send, active, versions, uploads, isPdLive: () => pdLive };
}

test("only the mode flags change; everything else is inherited", () => {
  const b = positiveBindings(ownerVersion, { positive: true });
  assert.deepEqual(
    b.filter((x) => x.type !== "inherit").map((x) => [x.name, x.text]),
    [
      ["COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED", "0"],
      ["COVE_PRODUCTION_POSITIVE_OWNER_ENABLED", "1"],
    ],
  );
  assert.ok(b.some((x) => x.name === "STRIPE_SECRET_KEY" && x.type === "inherit"));
  assert.doesNotMatch(controlModule(), /capture|quarantine-publish|exec\(/);
});

test("prepares under quarantine, seals with activation, rehearses rollback", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider();
    const result = await releasePositiveOwner({
      ...p,
      sha: "b".repeat(40),
      directory: dir,
      bundle: "export default {}",
      pause: async () => {},
      log: () => {},
    });
    assert.equal(result.released, true);
    assert.equal(p.active[OWNER], result.ownerVersion);
    assert.equal(p.active[VERIFIER], READINESS, "temporary control verifier removed");
    assert.equal(p.versions[p.active[OWNER]].main_module, "owner.mjs");
    assert.ok(
      !p.versions[p.active[OWNER]].bindings.some((b) => b.name.startsWith("COVE_RELEASE_CONTROL")),
    );
    assert.equal(p.isPdLive(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failure after sealing withdraws the generation and restores quarantine", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider({ failReadiness: true });
    await assert.rejects(
      releasePositiveOwner({
        ...p,
        sha: "b".repeat(40),
        directory: dir,
        bundle: "export default {}",
        pause: async () => {},
        log: () => {},
      }),
      /serving/,
    );
    assert.equal(p.active[OWNER], ORIGINAL);
    assert.equal(p.active[VERIFIER], READINESS);
    assert.equal(p.isPdLive(), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an exhausted maintenance window stops before sealing and restores", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider();
    let t = 0;
    await assert.rejects(
      releasePositiveOwner({
        ...p,
        sha: "b".repeat(40),
        directory: dir,
        bundle: "export default {}",
        pause: async () => {},
        log: () => {},
        credentialExpiresAtMs: 30 * 60 * 1000,
        now: () => (t += 3 * 60 * 1000),
      }),
      /Maintenance window/,
    );
    assert.equal(p.isPdLive(), false, "never sealed");
    assert.equal(p.active[OWNER], ORIGINAL);
    assert.equal(p.active[VERIFIER], READINESS);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a serving positive owner takes a code refresh without control or reseal", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider({ servingPositive: true });
    const result = await releasePositiveOwner({
      ...p,
      send: async (url, init) => {
        assert.ok(!url.endsWith("/cutover"), "refresh never opens the control path");
        return p.send(url, init);
      },
      sha: "c".repeat(40),
      directory: dir,
      bundle: "export default { refreshed: true }",
      pause: async () => {},
      log: () => {},
    });
    assert.equal(result.mode, "positive-refresh");
    assert.equal(p.active[OWNER], result.ownerVersion);
    assert.equal(p.active[VERIFIER], READINESS);
    assert.equal(result.previousOwnerVersion, ORIGINAL);
    assert.deepEqual(
      p.uploads.map((u) => [u.script, u.main_module]),
      [
        [OWNER, "owner.mjs"],
        [OWNER, "owner.mjs"],
      ],
    );
    assert.equal(p.isPdLive(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed positive refresh restores the serving positive owner", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider({ servingPositive: true, failReadiness: true });
    await assert.rejects(
      releasePositiveOwner({
        ...p,
        sha: "c".repeat(40),
        directory: dir,
        bundle: "export default {}",
        pause: async () => {},
        log: () => {},
      }),
      /serving/,
    );
    assert.equal(p.active[OWNER], ORIGINAL);
    assert.equal(p.active[VERIFIER], READINESS);
    assert.equal(p.isPdLive(), true, "the sealed generation is never withdrawn by a refresh");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a refresh applies territory facts through a control owner that keeps serving positively", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider({ servingPositive: true });
    const pages = [];
    // Real waits advance the release clock: opening control includes a 15 s
    // propagation pause that must never count against a page's budget.
    let clock = 0;
    const records = Array.from({ length: 450 }, (_, i) => ({
      sourceId: String(i + 1),
      recordSha256: "b".repeat(64),
      contributors: [{ name: "A", role: "aut", death: 1800 }],
    }));
    const result = await releasePositiveOwner({
      ...p,
      send: async (url, init) => {
        if (url.endsWith("/cutover")) {
          const { action, value } = JSON.parse(init.body);
          assert.ok(action.startsWith("territory-extension-"), action);
          // Never a quarantine blip: the control owner serves positively.
          const owner = p.versions[p.active[OWNER]];
          assert.equal(owner.main_module, "control.mjs");
          const flag = (n) => owner.bindings.find((b) => b.name === n)?.text;
          assert.equal(flag("COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED"), "0");
          assert.equal(flag("COVE_PRODUCTION_POSITIVE_OWNER_ENABLED"), "1");
          assert.equal(p.versions[p.active[VERIFIER]].main_module, "verifier.mjs");
          if (action === "territory-extension-apply") {
            assert.deepEqual(Object.keys(value).sort(), ["catalogSha256", "records"]);
            pages.push(value.records.length);
            clock += 300;
            return Response.json({
              records: value.records.length,
              cleared: value.records.length,
              rowsRead: value.records.length * 82,
              rowsWritten: value.records.length * 42,
            });
          }
          return Response.json({ titles: 450, undecidable: 0, territories: { GB: 450 } });
        }
        return p.send(url, init);
      },
      sha: "c".repeat(40),
      directory: dir,
      bundle: "export default { refreshed: true }",
      now: () => clock,
      pause: async (ms) => {
        clock += ms;
      },
      log: () => {},
      territoryManifest: { catalogSha256: "d".repeat(64), records },
    });
    assert.deepEqual(pages, [200, 200, 50]);
    assert.equal(result.mode, "positive-refresh");
    assert.equal(result.territoryExtension.records, 450);
    assert.equal(result.territoryExtension.cleared, 450);
    // Clean candidates serve and the readiness verifier is back.
    assert.equal(p.active[OWNER], result.ownerVersion);
    assert.equal(p.versions[result.ownerVersion].main_module, "owner.mjs");
    assert.equal(p.active[VERIFIER], READINESS);
    assert.equal(p.isPdLive(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a territory page that holds the owner too long stops the refresh and restores serving", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider({ servingPositive: true });
    let clock = 0;
    const pages = [];
    const records = Array.from({ length: 450 }, (_, i) => ({
      sourceId: String(i + 1),
      recordSha256: "b".repeat(64),
      contributors: [{ name: "A", role: "aut", death: 1800 }],
    }));
    await assert.rejects(
      releasePositiveOwner({
        ...p,
        now: () => clock,
        send: async (url, init) => {
          if (url.endsWith("/cutover")) {
            const { action, value } = JSON.parse(init.body);
            if (action === "territory-extension-apply") {
              pages.push(value.records.length);
              // The first page is quick; the second holds the owner for 25 s.
              clock += pages.length === 2 ? 25000 : 40;
              return Response.json({
                records: value.records.length,
                cleared: 0,
                unchanged: 0,
                rowsRead: 1,
                rowsWritten: 0,
              });
            }
            return Response.json({ titles: 450, undecidable: 0, territories: {} });
          }
          return p.send(url, init);
        },
        sha: "c".repeat(40),
        directory: dir,
        bundle: "export default { refreshed: true }",
        pause: async () => {},
        log: () => {},
        territoryManifest: { catalogSha256: "d".repeat(64), records },
      }),
      /territory_extension_page_too_slow/,
    );
    assert.deepEqual(pages, [200, 200], "no further page after the slow one");
    assert.equal(p.active[OWNER], ORIGINAL);
    assert.equal(p.active[VERIFIER], READINESS);
    assert.equal(p.isPdLive(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a propagation retry does not count against a territory page's budget", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider({ servingPositive: true });
    let clock = 0;
    let refused = false;
    const pages = [];
    const records = Array.from({ length: 450 }, (_, i) => ({
      sourceId: String(i + 1),
      recordSha256: "b".repeat(64),
      contributors: [{ name: "A", role: "aut", death: 1800 }],
    }));
    const pause = async (ms) => {
      clock += ms; // the retry pause passes on the same clock the page is timed by
    };
    await releasePositiveOwner({
      ...p,
      now: () => clock,
      send: async (url, init) => {
        if (url.endsWith("/cutover")) {
          const { action, value } = JSON.parse(init.body);
          if (action === "territory-extension-apply") {
            pages.push(value.records.length);
            // The second page first reaches a verifier version that is still
            // propagating (refused, no owner work), then applies in 40 ms.
            if (pages.length === 2 && !refused) {
              refused = true;
              return new Response(null, { status: 404 });
            }
            clock += 40;
            return Response.json({
              records: value.records.length,
              cleared: 0,
              unchanged: 0,
              rowsRead: 1,
              rowsWritten: 0,
            });
          }
          return Response.json({ titles: 450, undecidable: 0, territories: {} });
        }
        return p.send(url, init);
      },
      sha: "c".repeat(40),
      directory: dir,
      bundle: "export default { refreshed: true }",
      pause,
      log: () => {},
      territoryManifest: { catalogSha256: "d".repeat(64), records },
    });
    assert.deepEqual(pages, [200, 200, 200, 50], "the refused page is retried and the run goes on");
    assert.ok(refused);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a territory page that reads far more rows than its size stops the refresh and restores serving", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-positive-"));
  try {
    const p = provider({ servingPositive: true });
    let clock = 0;
    const pages = [];
    const records = Array.from({ length: 450 }, (_, i) => ({
      sourceId: String(i + 1),
      recordSha256: "b".repeat(64),
      contributors: [{ name: "A", role: "aut", death: 1800 }],
    }));
    await assert.rejects(
      releasePositiveOwner({
        ...p,
        now: () => clock,
        send: async (url, init) => {
          if (url.endsWith("/cutover")) {
            const { action, value } = JSON.parse(init.body);
            if (action === "territory-extension-apply") {
              pages.push(value.records.length);
              // Fast, but the second page scans per title like the Dec 19 bug.
              clock += 40;
              return Response.json({
                records: value.records.length,
                cleared: 0,
                unchanged: 0,
                rowsRead: pages.length === 2 ? 22_000_000 : 200 * 82,
                rowsWritten: 200 * 42,
              });
            }
            return Response.json({ titles: 450, undecidable: 0, territories: {} });
          }
          return p.send(url, init);
        },
        sha: "c".repeat(40),
        directory: dir,
        bundle: "export default { refreshed: true }",
        pause: async () => {},
        log: () => {},
        territoryManifest: { catalogSha256: "d".repeat(64), records },
      }),
      /territory_extension_page_too_costly/,
    );
    assert.deepEqual(pages, [200, 200], "no further page after the costly one");
    assert.equal(p.active[OWNER], ORIGINAL);
    assert.equal(p.active[VERIFIER], READINESS);
    assert.equal(p.isPdLive(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
