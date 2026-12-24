import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { codeModule } from "./production-owner-secret-transfer.mjs";
import { assessProductionReadiness, readOwnerReadiness } from "./verify-final-production.mjs";

// Lift the production quarantine: activate the positive owner mode in the
// same moment the owner-determined public-domain generation is sealed.
//
//  1. Upload, from the reviewed build: a quarantine-mode owner with a
//     temporary nonce-bound control entrypoint, two identical positive-mode
//     owners (serving + rollback rehearsal), and a temporary verifier.
//  2. Activate the control owner (still quarantine-serving) and prepare the
//     public-domain generation without sealing it (capture, determine, page).
//  3. Seal, then immediately activate the positive owner.
//  4. Readiness must pass the exact certification assessment; rehearse the
//     provider rollback to the second candidate and back.
//  Any failure after sealing withdraws the head through the control owner and
//  restores the original quarantine owner. Only flag bindings change; every
//  other binding (including secrets) is inherited from the serving version.
export const ACCOUNT = "d26430caa63ec55f6612e32f36aca5e9";
export const OWNER = "cove-legal-authority-production";
export const VERIFIER = "cove-production-owner-verifier";
export const VERIFIER_URL = "https://cove-production-owner-verifier.cove-jibrilmohamud.workers.dev";
const CONTROL_MS = 900000;
const ACTIONS = [
  "public-domain-refresh",
  "public-domain-seal",
  "public-domain-withdraw",
  "quarantine-status",
  "territory-extension-apply",
  "territory-extension-status",
];
// Records per owner call; each page is validated and applied atomically.
export const TERRITORY_PAGE = 200;
// One page runs synchronously on the owner's single thread, so a slow page
// delays scheduled work and customer requests. Stop and restore instead.
export const TERRITORY_PAGE_BUDGET_MS = 5000;
// Billing guard: an indexed page costs about 82 rows read and 42 written per
// title. Stop and restore if a page costs far more than its size warrants.
// Dec 19 2026: a per-title full scan read ~110M rows per page (42.8B total).
export const TERRITORY_ROWS_READ_PER_RECORD = 400;
export const TERRITORY_ROWS_WRITTEN_PER_RECORD = 200;

export function controlModule() {
  return `import {WorkerEntrypoint} from "cloudflare:workers";
export * from "./owner.mjs";
export {default} from "./owner.mjs";
export class CoveReleaseControl extends WorkerEntrypoint {
 admit(nonce){const e=this.env,end=Number(e.COVE_RELEASE_CONTROL_EXPIRES);if(e.FORE_ENVIRONMENT!=="production"||typeof nonce!=="string"||nonce.length!==64||nonce!==e.COVE_RELEASE_CONTROL_NONCE||!Number.isSafeInteger(end)||end<=Date.now()||end>Date.now()+${CONTROL_MS})throw Error("cutover_control_expired_or_unauthorized");}
 async baseline(nonce,action,value){this.admit(nonce);if(!${JSON.stringify(ACTIONS)}.includes(action))throw Error("cutover_control_action");const path=action==="quarantine-status"?"/production/quarantine-status":"/legal-baseline/"+action;const r=await this.env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1").fetch(new Request("https://legal-authority.internal"+path,{method:"POST",headers:{authorization:"Bearer "+this.env.COVE_RIGHTS_OWNER_SECRET,"content-type":"application/json"},body:JSON.stringify(value??{})}));if(r.status!==200)throw Error("cutover_baseline_"+action+"_http_"+r.status);return r.json();}
}
`;
}
export function verifierModule() {
  return `export default {async fetch(request,env){const end=Number(env.COVE_RELEASE_CONTROL_EXPIRES);if(request.method!=="POST"||new URL(request.url).pathname!=="/cutover"||new URL(request.url).search||request.headers.has("cookie"))return new Response(null,{status:404});if(request.headers.get("authorization")!=="Bearer "+env.COVE_RELEASE_CONTROL_NONCE||end<=Date.now()||end>Date.now()+${CONTROL_MS})return new Response(null,{status:401});try{const x=await request.json();return Response.json(await env.OWNER.baseline(env.COVE_RELEASE_CONTROL_NONCE,x.action,x.value),{headers:{"cache-control":"no-store"}});}catch(e){return Response.json({error:/^(cutover|public_domain|baseline|territory_extension)_[a-zA-Z0-9_-]{1,100}$/.test(e.message)?e.message:"cutover_control_failed"},{status:503,headers:{"cache-control":"no-store"}});}}};`;
}

const SETTINGS = [
  "compatibility_date",
  "compatibility_flags",
  "limits",
  "placement",
  "usage_model",
  "cache_options",
];
const field = (v, name) => v.bindings?.find((b) => b.name === name);

/** Inherit every serving binding; set only the two mode flags. */
export function positiveBindings(original, { positive }) {
  assert.equal(field(original, "COVE_RIGHTS_OWNER_ENABLED")?.text, "1");
  assert.equal(field(original, "FORE_ENVIRONMENT")?.text, "production");
  assert.equal(
    field(original, "LEGAL_AUTHORITY")?.namespace_id,
    "83d7eadf3957436389a7b072120a9829",
  );
  const flags = {
    COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED: positive ? "0" : "1",
    COVE_PRODUCTION_POSITIVE_OWNER_ENABLED: positive ? "1" : "0",
  };
  return [
    ...original.bindings
      .filter((b) => !(b.name in flags))
      .map((b) => ({ name: b.name, type: "inherit", version_id: original.id })),
    ...Object.entries(flags).map(([name, text]) => ({ name, type: "plain_text", text })),
  ];
}

export async function releasePositiveOwner({
  request,
  send = fetch,
  sha,
  directory,
  bundle,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = (x) => console.log(JSON.stringify(x)),
  // The maintenance credential's expiry. Sealing, activation, rehearsal and
  // any restore must all finish while it is still valid.
  credentialExpiresAtMs = Infinity,
  now = () => Date.now(),
  // Optional Gutenberg catalog facts that extend US determinations to other
  // countries (build-territory-manifest.mjs). The owner decides countries.
  territoryManifest = null,
}) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const state = { schema: "cove.production-positive-owner-release.v1", sha, steps: [] };
  const save = () =>
    writeFileSync(directory + "/receipt.json", JSON.stringify(state, null, 2) + "\n", {
      mode: 0o600,
    });
  const api = async (method, path, body, query) => {
    const r = await request({
      method,
      path: "/accounts/" + ACCOUNT + path,
      ...(body === undefined ? {} : { body }),
      ...(query ? { query } : {}),
    });
    assert.equal(r.success, true, "Provider rejected " + method + " " + path);
    return r.result;
  };
  const active = async (name) => {
    const d = await api("GET", "/workers/scripts/" + name + "/deployments");
    assert.equal(d.deployments[0].versions.length, 1, "Split deployment: " + name);
    assert.equal(d.deployments[0].versions[0].percentage, 100);
    return d.deployments[0].versions[0].version_id;
  };
  const version = (name, id) => api("GET", "/workers/workers/" + name + "/versions/" + id);
  const activate = async (name, id) => {
    try {
      await api("POST", "/workers/scripts/" + name + "/deployments", {
        strategy: "percentage",
        versions: [{ version_id: id, percentage: 100 }],
        annotations: { "workers/message": "Cove positive owner release " + sha },
      });
    } catch (error) {
      if ((await active(name)) !== id) throw error;
    }
    // The deployments list is eventually consistent right after a POST.
    for (let seen = 0; seen < 12 && (await active(name)) !== id; seen++) await pause(5000);
    assert.equal(await active(name), id, "Activation not observed: " + name);
    state.steps.push({ script: name, version: id, at: new Date().toISOString() });
    save();
  };
  const upload = async (name, body) =>
    (
      await api("POST", "/workers/workers/" + name + "/versions", {
        ...body,
        annotations: {
          "workers/commit_sha": sha,
          "workers/message": "Cove positive owner release " + sha,
        },
      })
    ).id;

  // Snapshot exactly what serves now.
  state.originalOwner = await active(OWNER);
  state.originalVerifier = await active(VERIFIER);
  const original = await version(OWNER, state.originalOwner);
  let verifierOriginal = await version(VERIFIER, state.originalVerifier);
  if (verifierOriginal.main_module !== "readiness.mjs") {
    // An interrupted earlier release left its temporary control verifier.
    // Return to the most recent readiness version from deployment history.
    const history = await api("GET", "/workers/scripts/" + VERIFIER + "/deployments");
    let readiness = null;
    for (const d of history.deployments || []) {
      const id = d.versions?.[0]?.version_id;
      if (!id || d.versions.length !== 1) continue;
      const v = await version(VERIFIER, id);
      if (v.main_module === "readiness.mjs") {
        readiness = v;
        break;
      }
    }
    assert.ok(readiness, "No earlier readiness verifier to recover");
    log({
      event: "positive_release_recover_verifier",
      from: state.originalVerifier,
      to: readiness.id,
    });
    await activate(VERIFIER, readiness.id);
    state.originalVerifier = readiness.id;
    verifierOriginal = readiness;
  }
  // A serving positive owner takes a code refresh: the sealed public-domain
  // generation is durable owner state, so only the module changes.
  const refresh =
    field(original, "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED")?.text === "0" &&
    field(original, "COVE_PRODUCTION_POSITIVE_OWNER_ENABLED")?.text === "1";
  assert.ok(
    refresh || field(original, "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED")?.text === "1",
    "Release starts from the reviewed quarantine owner",
  );
  state.mode = refresh ? "positive-refresh" : "positive-release";
  assert.equal(verifierOriginal.main_module, "readiness.mjs", "Verifier must serve readiness");
  assert.equal((await api("GET", "/workers/scripts/" + OWNER + "/subdomain")).enabled, false);
  save();

  const owner = codeModule("owner.mjs", bundle);
  state.moduleSha256 = createHash("sha256").update(bundle).digest("hex");
  const nonce = randomBytes(32).toString("hex");
  let control;
  const controlBindings = () => [
    { name: "COVE_RELEASE_CONTROL_NONCE", type: "secret_text", text: nonce },
    {
      name: "COVE_RELEASE_CONTROL_EXPIRES",
      type: "plain_text",
      text: String(Date.now() + CONTROL_MS),
    },
  ];
  // A fresh control pair (new expiry) each time the window runs low.
  const openControl = async () => {
    const bindings = controlBindings();
    const ownerControl = await upload(OWNER, {
      ...Object.fromEntries(
        SETTINGS.filter((k) => original[k] !== undefined).map((k) => [k, original[k]]),
      ),
      main_module: "control.mjs",
      // A serving positive owner keeps serving positively under control.
      bindings: [...positiveBindings(original, { positive: refresh }), ...bindings],
      modules: [owner, codeModule("control.mjs", controlModule())],
    });
    const verifierControl = await upload(VERIFIER, {
      compatibility_date: "2026-10-25",
      main_module: "verifier.mjs",
      bindings: [
        ...bindings,
        { name: "OWNER", type: "service", service: OWNER, entrypoint: "CoveReleaseControl" },
      ],
      modules: [codeModule("verifier.mjs", verifierModule())],
    });
    await activate(OWNER, ownerControl);
    await activate(VERIFIER, verifierControl);
    control = { ownerControl, until: Number(bindings[1].text) - 120000 };
    state.controlOwner = ownerControl;
    save();
    await pause(15000);
  };
  // How long the owner held the last successful call. A call refused by a
  // version that is still propagating does no work on the owner, so neither
  // that refusal nor the pause before the retry counts.
  let lastOwnerMs = 0;
  const probe = async (action, value) => {
    if (!control || Date.now() > control.until) await openControl();
    for (let attempt = 0; ; attempt++) {
      const sent = now();
      const r = await send(VERIFIER_URL + "/cutover", {
        method: "POST",
        headers: { authorization: "Bearer " + nonce, "content-type": "application/json" },
        body: JSON.stringify({ action, value }),
        signal: AbortSignal.timeout(120000),
        redirect: "error",
      });
      const x = await r.json().catch(() => ({ error: "non_json_" + r.status }));
      if (r.status === 200) {
        lastOwnerMs = now() - sent;
        return x;
      }
      // Version propagation can briefly route to the previous verifier.
      if (attempt < 6 && (r.status === 401 || r.status === 404)) {
        log({ event: "control_propagation_retry", action, status: r.status, attempt: attempt + 1 });
        await pause(10000);
        continue;
      }
      throw Error("Control " + action + " failed: " + JSON.stringify(x));
    }
  };

  // Clean candidates (no control entrypoint, no nonce).
  const candidate = () =>
    upload(OWNER, {
      ...Object.fromEntries(
        SETTINGS.filter((k) => original[k] !== undefined).map((k) => [k, original[k]]),
      ),
      main_module: "owner.mjs",
      bindings: positiveBindings(original, { positive: true }),
      modules: [owner],
    });
  // Upload each candidate immediately before its first activation: a version
  // uploaded before any later deployment of the same Worker (e.g. a control
  // owner) is rejected as stale ("depends on Durable Object migration").
  state.candidates = [];

  let sealed = null;
  const restore = async (reason) => {
    log({ event: "positive_release_restore", reason });
    if (sealed) {
      control = null; // reopen on the quarantine control owner
      await probe("public-domain-withdraw", { generation: sealed.generation });
    }
    // Each step independently: one failure must not skip the other.
    const failures = [];
    for (const [name, id] of [
      [OWNER, state.originalOwner],
      [VERIFIER, state.originalVerifier],
    ]) {
      try {
        await activate(name, id);
      } catch (e) {
        failures.push(name + ": " + String(e?.message || e));
      }
    }
    if (failures.length) throw Error(failures.join("; "));
    state.restored = true;
    log({
      event: "positive_release_restored",
      owner: state.originalOwner,
      verifier: state.originalVerifier,
    });
    save();
  };
  // Unsealed preparation is resumable and idempotent, so a transient owner
  // failure (surfaced as a bare 503) is retried instead of ending the run.
  const prepare = async (value) => {
    for (let failures = 0; ; failures++) {
      try {
        return await probe("public-domain-refresh", value);
      } catch (error) {
        if (failures >= 8 || !/http_5\d\d|non_json_5\d\d/.test(String(error?.message))) throw error;
        log({
          event: "public_domain_prepare_retry",
          failures: failures + 1,
          reason: String(error.message).slice(0, 200),
        });
        await pause(15000);
      }
    }
  };
  // Unsealed, resumable owner calls are retried on a bare transient 5xx.
  const retrying = async (action, value) => {
    for (let failures = 0; ; failures++) {
      try {
        return await probe(action, value);
      } catch (error) {
        if (failures >= 8 || !/http_5\d\d|non_json_5\d\d/.test(String(error?.message))) throw error;
        log({ event: action + "_retry", failures: failures + 1 });
        await pause(15000);
      }
    }
  };
  const applyTerritories = async () => {
    const { catalogSha256, records } = territoryManifest;
    assert.match(catalogSha256, /^[a-f0-9]{64}$/);
    assert.ok(Array.isArray(records) && records.length > 0, "Empty territory manifest");
    let cleared = 0;
    let unchanged = 0;
    let rowsRead = 0;
    let rowsWritten = 0;
    // Opening (or renewing) the control session uploads versions and waits
    // for propagation. Do that, and a first untimed owner call that builds
    // the schema and index, outside the per-page budget.
    const ready = async () => {
      if (control && Date.now() <= control.until - 60000) return;
      if (control) control.until = 0;
      await retrying("territory-extension-status", {});
    };
    for (let i = 0; i < records.length; i += TERRITORY_PAGE) {
      await ready();
      const r = await probe("territory-extension-apply", {
        catalogSha256,
        records: records.slice(i, i + TERRITORY_PAGE),
      });
      const pageMs = lastOwnerMs;
      assert.ok(
        pageMs <= TERRITORY_PAGE_BUDGET_MS,
        "territory_extension_page_too_slow: " + pageMs + "ms at record " + i,
      );
      assert.equal(r.records, Math.min(TERRITORY_PAGE, records.length - i));
      assert.ok(
        Number.isSafeInteger(r.rowsRead) &&
          Number.isSafeInteger(r.rowsWritten) &&
          r.rowsRead <= r.records * TERRITORY_ROWS_READ_PER_RECORD &&
          r.rowsWritten <= r.records * TERRITORY_ROWS_WRITTEN_PER_RECORD,
        "territory_extension_page_too_costly: read " +
          r.rowsRead +
          ", wrote " +
          r.rowsWritten +
          " rows at record " +
          i,
      );
      rowsRead += r.rowsRead;
      rowsWritten += r.rowsWritten;
      cleared += r.cleared;
      unchanged += r.unchanged || 0;
      if ((i / TERRITORY_PAGE) % 50 === 0)
        log({ event: "territory_extension_apply", applied: i + r.records, of: records.length });
    }
    const status = await retrying("territory-extension-status", {});
    assert.ok(status.titles >= records.length, "Territory facts not retained");
    state.territoryExtension = {
      catalogSha256,
      records: records.length,
      cleared,
      unchanged,
      rowsRead,
      rowsWritten,
      status,
    };
    log({ event: "territory_extension_applied", ...state.territoryExtension });
    save();
  };
  try {
    if (!refresh) await prepareAndSeal();
    // Applied through the control owner, running the reviewed bundle, before
    // the clean candidates take over. Serving continues in the current mode.
    if (territoryManifest) await applyTerritories();
    state.candidates.push(await candidate());
    save();
    await activate(OWNER, state.candidates[0]);
    // Any control session replaced the readiness verifier: restore it.
    if (!refresh || control) await activate(VERIFIER, state.originalVerifier);
    const check = async (label) => {
      let last;
      for (let i = 0; i < 12; i++) {
        last = await readOwnerReadiness(VERIFIER_URL + "/readiness", send, pause)
          .then((v) => assessProductionReadiness(v))
          .catch((e) => ({ passed: false, problems: [String(e?.message || e)] }));
        if (last.passed) break;
        await pause(10000);
      }
      log({ event: "positive_release_readiness", label, problems: last.problems });
      assert.equal(last.passed, true, label + ": " + last.problems.join(","));
      assert.equal(last.readiness.quarantine, false);
      return last.readiness;
    };
    state.readiness = await check("serving");
    // Provider rollback rehearsal between identical reviewed candidates.
    state.candidates.push(await candidate());
    save();
    await activate(OWNER, state.candidates[1]);
    await check("rollback-candidate");
    await activate(OWNER, state.candidates[0]);
    state.final = await check("final");
    state.released = true;
    save();
  } catch (error) {
    await restore(String(error?.message || error)).catch((e) => {
      state.restoreFailed = String(e?.message || e);
      log({ event: "positive_release_restore_failed", failure: state.restoreFailed });
      console.error("RESTORE FAILED: " + state.restoreFailed);
      save();
    });
    throw error;
  }
  return {
    released: true,
    mode: state.mode,
    sha,
    ownerVersion: state.candidates[0],
    rollbackOwnerVersion: state.candidates[1],
    previousOwnerVersion: state.originalOwner,
    moduleSha256: state.moduleSha256,
    publicDomain: state.final.publicDomain,
    ...(state.territoryExtension ? { territoryExtension: state.territoryExtension } : {}),
  };
  async function prepareAndSeal() {
    // Prepare (quarantine keeps serving; nothing is sealed).
    let r = await prepare({ force: true, seal: false });
    for (let i = 0; r.state !== "ready-to-seal"; i++) {
      assert.ok(i < 6000, "Public-domain preparation did not converge");
      // Stop before sealing while a restore is still certainly possible.
      // Preparation persists in the owner, so a rerun resumes from here.
      assert.ok(
        credentialExpiresAtMs - now() > 25 * 60 * 1000,
        "Maintenance window exhausted before sealing; rerun with a fresh credential resumes preparation",
      );
      if (i % 5 === 0) log({ event: "public_domain_prepare", ...r });
      // Leave shared production D1 headroom for live traffic between slices.
      // Back off only when D1 asks; otherwise go straight on.
      await pause(r.throttled ? 10000 : 0);
      r = await prepare({ force: false, seal: false });
    }
    state.prepared = r;
    save();
    assert.ok(
      credentialExpiresAtMs - now() > 25 * 60 * 1000,
      "Maintenance window too short to seal",
    );
    // Seal and switch modes back to back.
    sealed = await probe("public-domain-seal", { generation: r.generation });
    state.sealed = sealed;
    save();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [directory] = process.argv.slice(2);
  const token = process.env.COVE_CF_PROD_MAINTENANCE_TOKEN;
  assert.ok(directory && token?.length > 20, "Usage: TOKEN env + release-positive-owner.mjs DIR");
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(
    execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
    "",
    "Release only a clean reviewed tree",
  );
  const request = async ({ method, path, body, query }) => {
    const url = new URL("https://api.cloudflare.com/client/v4" + path);
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
    const response = await fetch(url, {
      method,
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error",
      signal: AbortSignal.timeout(120000),
    });
    const result = await response.json();
    if (!response.ok)
      throw Error(
        "Cloudflare " +
          method +
          " " +
          path +
          " HTTP " +
          response.status +
          ": " +
          JSON.stringify(result.errors),
      );
    return result;
  };
  const bundle = readFileSync(".output/production-consolidation/owner.mjs", "utf8");
  const credentialExpiresAtMs = Date.parse(process.env.COVE_MAINTENANCE_EXPIRES_ON || "");
  assert.ok(Number.isFinite(credentialExpiresAtMs), "Verified maintenance expiry required");
  console.log(
    JSON.stringify(
      await releasePositiveOwner({
        request,
        sha,
        directory,
        bundle,
        credentialExpiresAtMs,
        territoryManifest: process.env.COVE_TERRITORY_MANIFEST
          ? JSON.parse(readFileSync(process.env.COVE_TERRITORY_MANIFEST, "utf8"))
          : null,
      }),
    ),
  );
}
