import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { codeModule } from "./production-owner-secret-transfer.mjs";

export const ACCOUNT = "d26430caa63ec55f6612e32f36aca5e9";
export const PRIMARY = "4bd657ac-8789-403e-a28c-93aba8d0a989";
export const OWNER = "cove-legal-authority-production";
export const BACKEND = "cove-persistence-backend";
export const VERIFIER = "cove-production-owner-verifier";
export const CRONS = [
  "* * * * *",
  "*/5 * * * *",
  "*/10 * * * *",
  "7-57/10 * * * *",
  "23 * * * *",
  "17 3 * * *",
  "41 4 * * *",
];
const primaryBindings = (v) =>
  (v.bindings || []).filter((b) => b.type === "d1" && (b.database_id || b.id) === PRIMARY);
const field = (v, name) => v.bindings?.find((b) => b.name === name);

export function ownerBindings(owner, backend, { quarantine = false, cron = false } = {}) {
  assert.equal(primaryBindings(owner).length, 1, "Owner primary identity changed");
  assert.equal(field(owner, "LEGAL_AUTHORITY")?.namespace_id, "83d7eadf3957436389a7b072120a9829");
  // Preserve actual runtime configuration, including opaque secret references.
  const bindings = new Map(
    owner.bindings.map((b) => [b.name, { name: b.name, type: "inherit", version_id: owner.id }]),
  );
  for (const b of backend.bindings) {
    if (
      bindings.has(b.name) ||
      b.type === "secret_text" ||
      b.type === "durable_object_namespace" ||
      b.type === "d1"
    )
      continue;
    bindings.set(b.name, b);
  }
  for (const name of [
    "FORE_BACKEND_TOKEN_SHA256",
    "COVE_RIGHTS_OWNER_SECRET",
    "SUPABASE_URL",
    "SUPABASE_PUBLISHABLE_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_SECRET_KEY",
  ])
    assert.equal(field(owner, name)?.type, "secret_text", "Owner configuration missing: " + name);
  for (const [name, text] of Object.entries({
    COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED: "1",
    COVE_PRODUCTION_PERSISTENCE_CRON_ENABLED: cron ? "1" : "0",
    COVE_PRODUCTION_PERSISTENCE_BIOSYNC_ENABLED: "1",
    COVE_PRODUCTION_BIOSYNC_BRIDGE_ENABLED: "0",
    COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED: quarantine ? "1" : "0",
    COVE_RIGHTS_OWNER_ENABLED: quarantine ? "1" : "0",
    COVE_RIGHTS_OWNER_PRIMARY_ID: PRIMARY,
    COVE_LEGAL_WRITER_PRIMARY_ID: PRIMARY,
    FORE_ENVIRONMENT: "production",
    FORE_AUTH_MODE: "supabase",
  }))
    bindings.set(name, { name, type: "plain_text", text });
  return [...bindings.values()];
}

export function gatewayBindings(backend) {
  assert.equal(field(backend, "FORE_BACKEND_TOKEN_SHA256")?.type, "secret_text");
  return [
    { name: "FORE_BACKEND_TOKEN_SHA256", type: "inherit", version_id: backend.id },
    { name: "FORE_ENVIRONMENT", type: "plain_text", text: "production" },
    { name: "COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED", type: "plain_text", text: "1" },
    {
      name: "BUSINESS_OWNER",
      type: "service",
      service: OWNER,
      entrypoint: "CoveBusinessEntrypoint",
    },
  ];
}

export function assertSafePair(owner, gateway) {
  assert.equal(primaryBindings(owner).length, 1);
  assert.equal(field(owner, "COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED")?.text, "1");
  assert.equal(field(owner, "COVE_RIGHTS_OWNER_ENABLED")?.text, "1");
  assert.ok(["0", "1"].includes(field(owner, "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED")?.text));
  assert.equal(
    (gateway.bindings || []).filter((b) => b.type === "d1").length,
    0,
    "Rollback cannot restore a direct D1 writer",
  );
  assert.equal(field(gateway, "BUSINESS_OWNER")?.service, OWNER);
  assert.equal(field(gateway, "BUSINESS_OWNER")?.entrypoint, "CoveBusinessEntrypoint");
  assert.equal(field(gateway, "COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED")?.text, "1");
}

// This temporary entrypoint is service-binding-only. It carries no raw SQL,
// financial operation, positive rights command, or export of any secret.
export function controlModule() {
  return `import {WorkerEntrypoint} from "cloudflare:workers";
import owner from "./owner.mjs";
export * from "./owner.mjs";
export {default} from "./owner.mjs";
export class CoveReleaseControl extends WorkerEntrypoint {
 admit(nonce){const e=this.env,end=Number(e.COVE_RELEASE_CONTROL_EXPIRES);if(e.FORE_ENVIRONMENT!=="production"||typeof nonce!=="string"||nonce.length!==64||nonce!==e.COVE_RELEASE_CONTROL_NONCE||!Number.isSafeInteger(end)||end<=Date.now()||end>Date.now()+900000)throw Error("cutover_control_expired_or_unauthorized");}
 async baseline(nonce,action,value){this.admit(nonce);if(!["quarantine-capture","quarantine-capture-next","quarantine-publish"].includes(action))throw Error("cutover_control_action");const r=await this.env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1").fetch(new Request("https://legal-authority.internal/legal-baseline/"+action,{method:"POST",headers:{authorization:"Bearer "+this.env.COVE_RIGHTS_OWNER_SECRET,"content-type":"application/json"},body:JSON.stringify(value)}));if(r.status!==200)throw Error("cutover_baseline_"+action+"_http_"+r.status);return r.json();}
 async inspect(nonce){this.admit(nonce);const r=await this.env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1").fetch(new Request("https://legal-authority.internal/production/quarantine-status",{method:"POST",headers:{authorization:"Bearer "+this.env.COVE_RIGHTS_OWNER_SECRET,"content-type":"application/json"},body:"{}"}));if(r.status!==200)throw Error("cutover_quarantine_http_"+r.status);return r.json();}
 async tick(nonce,cron){this.admit(nonce);if(!${JSON.stringify(CRONS)}.includes(cron))throw Error("cutover_cron");await owner.scheduled({cron,scheduledTime:Date.now()},this.env);return {cron,completed:true};}
}
`;
}

export function verifierModule() {
  return `export default {async fetch(request,env){const end=Number(env.COVE_RELEASE_CONTROL_EXPIRES);if(request.method!=="POST"||new URL(request.url).pathname!=="/cutover"||new URL(request.url).search||request.headers.has("cookie"))return new Response(null,{status:404});if(request.headers.get("authorization")!=="Bearer "+env.COVE_RELEASE_CONTROL_NONCE||end<=Date.now()||end>Date.now()+900000)return new Response(null,{status:401});try{const x=await request.json();let result;if(x.action==="inspect")result=await env.OWNER.inspect(env.COVE_RELEASE_CONTROL_NONCE);else if(x.action==="tick")result=await env.OWNER.tick(env.COVE_RELEASE_CONTROL_NONCE,x.cron);else result=await env.OWNER.baseline(env.COVE_RELEASE_CONTROL_NONCE,x.action,x.value);return Response.json(result,{headers:{"cache-control":"no-store"}});}catch(e){return Response.json({error:/^cutover_[a-zA-Z0-9_-]{1,100}$/.test(e.message)?e.message:"cutover_control_failed"},{status:503,headers:{"cache-control":"no-store"}});}}};`;
}

function settings(v) {
  return Object.fromEntries(
    [
      "compatibility_date",
      "compatibility_flags",
      "limits",
      "placement",
      "usage_model",
      "cache_options",
    ]
      .filter((k) => v[k] !== undefined)
      .map((k) => [k, v[k]]),
  );
}

export async function executeCutover(
  command,
  { request, send = fetch, directory, sha, pause = (ms) => new Promise((r) => setTimeout(r, ms)) },
) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const checkpoint = directory + "/checkpoint.json";
  const state = existsSync(checkpoint)
    ? JSON.parse(readFileSync(checkpoint, "utf8"))
    : { schema: "cove.production-owner-cutover.v1", sha, steps: [] };
  if (command !== "repair") assert.equal(state.sha, sha, "Resume only the same reviewed source");
  const save = () =>
    writeFileSync(checkpoint, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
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
  const version = (name, id) =>
    api("GET", "/workers/workers/" + name + "/versions/" + id, undefined, {
      include: "modules,sourcemaps",
    });
  const activate = async (name, id, expected) => {
    assert.equal(await active(name), expected, "Active version drift: " + name);
    try {
      await api("POST", "/workers/scripts/" + name + "/deployments", {
        strategy: "percentage",
        versions: [{ version_id: id, percentage: 100 }],
        annotations: { "workers/message": "Cove consolidated cutover " + sha },
      });
    } catch (error) {
      if ((await active(name)) !== id) throw error;
    }
    assert.equal(await active(name), id);
    state.steps.push({ script: name, version: id, activated: true, at: new Date().toISOString() });
    state.active[name] = id;
    save();
  };
  const upload = async (name, body) => {
    const v = await api("POST", "/workers/workers/" + name + "/versions", {
      ...body,
      annotations: {
        "workers/commit_sha": sha,
        "workers/message": "Cove consolidated cutover " + sha,
      },
    });
    return v.id;
  };
  const ownerVersion = async (quarantine, cron, control = true) => {
    const original = state.originals[OWNER];
    const bindings = ownerBindings(original, state.originals[BACKEND], { quarantine, cron });
    const modules = [
      codeModule("owner.mjs", readFileSync(".output/production-consolidation/owner.mjs", "utf8")),
    ];
    if (control) {
      bindings.push(...state.controlBindings);
      modules.push(codeModule("control.mjs", controlModule()));
    }
    return upload(OWNER, {
      ...settings(original),
      main_module: control ? "control.mjs" : "owner.mjs",
      bindings,
      modules,
    });
  };
  const probe = async (input) => {
    const r = await send(state.verifierUrl + "/cutover", {
      method: "POST",
      headers: { authorization: "Bearer " + state.nonce, "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(90000),
      redirect: "error",
    });
    const x = await r.json();
    assert.equal(r.status, 200, "Private cutover probe: " + JSON.stringify(x));
    return x;
  };
  if (command === "snapshot") {
    assert.equal(state.originals, undefined, "Snapshot already exists");
    state.originals = {};
    state.active = {};
    state.schedules = {};
    state.subdomains = {};
    for (const name of [OWNER, BACKEND, VERIFIER]) {
      const id = await active(name);
      const immutable = await version(name, id);
      // /settings may describe an inactive upload; inherit ONLY the actual
      // serving version's resources, including opaque secret references.
      state.originals[name] = { ...immutable, bindings: immutable.bindings || [] };
      assert.equal(await active(name), id, "Deployment changed during snapshot: " + name);
      state.active[name] = id;
      state.schedules[name] = (
        await api("GET", "/workers/scripts/" + name + "/schedules")
      ).schedules.map((s) => s.cron);
      state.subdomains[name] = await api("GET", "/workers/scripts/" + name + "/subdomain");
    }
    assert.deepEqual([...state.schedules[BACKEND]].sort(), [...CRONS].sort());
    assert.equal(state.subdomains[OWNER].enabled, false);
    assert.equal(state.subdomains[VERIFIER].enabled, false);
    assert.equal(state.originals[VERIFIER].bindings.length, 0);
    assert.equal(primaryBindings(state.originals[BACKEND]).length, 1);
    ownerBindings(state.originals[OWNER], state.originals[BACKEND]);
    // Read-only account-level discovery is separate from the exact-Worker
    // maintenance principal. This fixed account domain was provider-resolved.
    state.verifierUrl = "https://cove-production-owner-verifier.cove-jibrilmohamud.workers.dev";
    save();
  } else if (command === "prepare") {
    assert.ok(state.originals && !state.maintenanceVersion);
    state.nonce = randomBytes(32).toString("hex");
    state.controlBindings = [
      { name: "COVE_RELEASE_CONTROL_NONCE", type: "secret_text", text: state.nonce },
      {
        name: "COVE_RELEASE_CONTROL_EXPIRES",
        type: "plain_text",
        text: String(Date.now() + 900000),
      },
    ];
    save();
    state.maintenanceVersion = await ownerVersion(false, false);
    state.quarantineVersion = await ownerVersion(true, true);
    state.cleanOwnerVersion = await ownerVersion(true, true, false);
    state.rollbackOwnerVersion = await ownerVersion(true, true, false);
    state.gatewayVersion = await upload(BACKEND, {
      ...settings(state.originals[BACKEND]),
      main_module: "gateway.mjs",
      bindings: gatewayBindings(state.originals[BACKEND]),
      modules: [
        codeModule(
          "gateway.mjs",
          readFileSync(".output/production-consolidation/gateway.mjs", "utf8"),
        ),
      ],
    });
    state.verifierVersion = await upload(VERIFIER, {
      compatibility_date: "2026-10-25",
      main_module: "verifier.mjs",
      bindings: [
        ...state.controlBindings,
        { name: "OWNER", type: "service", service: OWNER, entrypoint: "CoveReleaseControl" },
      ],
      modules: [codeModule("verifier.mjs", verifierModule())],
    });
    state.readinessVersion = await upload(VERIFIER, {
      compatibility_date: "2026-10-25",
      main_module: "readiness.mjs",
      bindings: [
        { name: "READINESS", type: "service", service: OWNER, entrypoint: "CoveReleaseReadiness" },
      ],
      modules: [
        codeModule(
          "readiness.mjs",
          'export default {async fetch(request,env){const u=new URL(request.url);if(request.method!=="GET"||u.pathname!=="/readiness"||u.search)return new Response(null,{status:404});try{return Response.json(await env.READINESS.inspect(),{headers:{"cache-control":"no-store"}});}catch{return Response.json({schema:"cove.production-release-readiness.v1",problem:"owner_readiness_unavailable"},{status:503,headers:{"cache-control":"no-store"}});}}};',
        ),
      ],
    });
    state.rollbackGatewayVersion = await upload(BACKEND, {
      ...settings(state.originals[BACKEND]),
      main_module: "gateway.mjs",
      bindings: gatewayBindings(state.originals[BACKEND]),
      modules: [
        codeModule(
          "gateway.mjs",
          readFileSync(".output/production-consolidation/gateway.mjs", "utf8"),
        ),
      ],
    });
    save();
  } else if (command === "capture") {
    assert.ok(state.maintenanceVersion && !state.denial);
    await activate(OWNER, state.maintenanceVersion, state.active[OWNER]);
    await activate(VERIFIER, state.verifierVersion, state.active[VERIFIER]);
    await api("POST", "/workers/scripts/" + VERIFIER + "/subdomain", {
      enabled: true,
      previews_enabled: false,
    });
    // Stop the competing schedules before the complete product capture. No
    // table, object, event queue or namespace is deleted or re-created.
    await api("PUT", "/workers/scripts/" + BACKEND + "/schedules", []);
    state.legacySchedulesStopped = true;
    save();
    await pause(30000);
    let x =
      state.capture ||
      (await probe({ action: "quarantine-capture", value: { challenge: state.nonce } }));
    for (let i = 0; !x.complete && i < 2100; i++) {
      x = await probe({
        action: "quarantine-capture-next",
        value: { captureId: x.captureId, index: x.nextIndex },
      });
      state.capture = x;
      save();
      if (i % 20 === 0)
        console.log(JSON.stringify({ capturingProducts: x.productCount, page: x.nextIndex }));
    }
    assert.equal(x.complete, true);
    assert.ok(x.productCount >= 82247, "Full production catalog missing");
    state.denial = await probe({ action: "quarantine-publish", value: { captureId: x.captureId } });
    assert.equal(state.denial.independentlyAuthorized, 0);
    assert.equal(state.denial.allUnknownScopesDenied, true);
    save();
  } else if (command === "cutover") {
    assert.ok(state.denial && state.legacySchedulesStopped);
    await activate(OWNER, state.quarantineVersion, state.active[OWNER]);
    assert.equal(
      (await probe({ action: "inspect" })).ready,
      true,
      "Persisted quarantine not active",
    );
    await activate(BACKEND, state.gatewayVersion, state.active[BACKEND]);
    assertSafePair(
      await version(OWNER, state.active[OWNER]),
      await version(BACKEND, state.active[BACKEND]),
    );
    state.scheduleReceipts = [];
    for (const cron of CRONS) {
      try {
        state.scheduleReceipts.push(await probe({ action: "tick", cron }));
      } catch (error) {
        state.scheduleReceipts.push({ cron, completed: false, error: error.message });
      }
      save();
    }
    assert.ok(
      state.scheduleReceipts.every((x) => x.completed),
      "Production scheduled operation failed; inspect receipts before resuming schedules",
    );
    await api(
      "PUT",
      "/workers/scripts/" + OWNER + "/schedules",
      [...new Set([...state.schedules[OWNER], ...CRONS])].map((cron) => ({ cron })),
    );
    state.cutover = true;
    save();
  } else if (command === "cleanup" || command === "park-control") {
    assert.ok(
      state.cutover || (command === "park-control" && state.legacySchedulesStopped && state.denial),
      "Finish or explicitly recover the checkpoint before removing control",
    );
    await activate(OWNER, state.cleanOwnerVersion, state.active[OWNER]);
    await activate(VERIFIER, state.readinessVersion, state.active[VERIFIER]);
    // Only aggregate read-only health remains reachable. The temporary
    // controller, nonce and its command-capable binding are gone.
    const ready = await send(state.verifierUrl + "/readiness", {
      signal: AbortSignal.timeout(20000),
    });
    assert.equal(ready.status, 200);
    state.readiness = await ready.json();
    assert.equal(state.readiness.physicalOwnerEnrolled, true);
    assert.equal(state.readiness.classifiedProducts, state.denial.productCount);
    assertSafePair(
      await version(OWNER, state.active[OWNER]),
      await version(BACKEND, state.active[BACKEND]),
    );
    state.cleaned = true;
    save();
  } else if (command === "repair") {
    assert.ok(
      state.cleaned && state.denial && state.legacySchedulesStopped && !state.cutover,
      "Repair only a parked, quarantined and unbound cutover",
    );
    assertSafePair(
      await version(OWNER, state.active[OWNER]),
      await version(BACKEND, state.active[BACKEND]),
    );
    state.previousShas = [...(state.previousShas || []), state.sha];
    state.sha = sha;
    state.nonce = randomBytes(32).toString("hex");
    state.controlBindings = [
      { name: "COVE_RELEASE_CONTROL_NONCE", type: "secret_text", text: state.nonce },
      {
        name: "COVE_RELEASE_CONTROL_EXPIRES",
        type: "plain_text",
        text: String(Date.now() + 900000),
      },
    ];
    save();
    state.quarantineVersion = await ownerVersion(true, true);
    state.cleanOwnerVersion = await ownerVersion(true, true, false);
    state.rollbackOwnerVersion = await ownerVersion(true, true, false);
    state.verifierVersion = await upload(VERIFIER, {
      compatibility_date: "2026-10-25",
      main_module: "verifier.mjs",
      bindings: [
        ...state.controlBindings,
        { name: "OWNER", type: "service", service: OWNER, entrypoint: "CoveReleaseControl" },
      ],
      modules: [codeModule("verifier.mjs", verifierModule())],
    });
    save();
    await activate(OWNER, state.quarantineVersion, state.active[OWNER]);
    await activate(VERIFIER, state.verifierVersion, state.active[VERIFIER]);
    assert.equal((await probe({ action: "inspect" })).ready, true);
    for (const item of state.scheduleReceipts.filter((x) => !x.completed)) {
      const receipt = await probe({ action: "tick", cron: item.cron });
      Object.assign(item, receipt);
      delete item.error;
      save();
    }
    assert.ok(
      state.scheduleReceipts.length === CRONS.length &&
        state.scheduleReceipts.every((x) => x.completed),
    );
    await api(
      "PUT",
      "/workers/scripts/" + OWNER + "/schedules",
      [...new Set([...state.schedules[OWNER], ...CRONS])].map((cron) => ({ cron })),
    );
    state.cutover = true;
    state.cleaned = false;
    save();
  } else if (command === "rollback-rehearsal") {
    assert.ok(state.cleaned);
    assertSafePair(
      await version(OWNER, state.rollbackOwnerVersion),
      await version(BACKEND, state.rollbackGatewayVersion),
    );
    const before = await (await send(state.verifierUrl + "/readiness")).json();
    await activate(OWNER, state.rollbackOwnerVersion, state.active[OWNER]);
    await activate(BACKEND, state.rollbackGatewayVersion, state.active[BACKEND]);
    const restored = await (await send(state.verifierUrl + "/readiness")).json();
    assert.equal(restored.classifiedProducts, before.classifiedProducts);
    assert.equal(restored.independentlyAuthorizedScopes, 0);
    assert.equal(restored.quarantine, true);
    await activate(OWNER, state.cleanOwnerVersion, state.active[OWNER]);
    await activate(BACKEND, state.gatewayVersion, state.active[BACKEND]);
    state.providerRollbackVerified = true;
    save();
  } else throw Error("Unknown cutover command");
  return {
    command,
    sha,
    active: state.active,
    catalog: state.denial?.productCount,
    cutover: state.cutover === true,
    cleaned: state.cleaned === true,
    releaseCertified: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, credentialFile, directory] = process.argv.slice(2);
  assert.ok(
    credentialFile && directory,
    "Usage: production-owner-cutover.mjs COMMAND PRIVATE_CREDENTIAL_FILE PRIVATE_CHECKPOINT_DIRECTORY",
  );
  const { value } = JSON.parse(readFileSync(credentialFile, "utf8"));
  assert.ok(value?.length > 20);
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const request = async ({ method, path, body, query }) => {
    const url = new URL("https://api.cloudflare.com/client/v4" + path);
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
    const response = await fetch(url, {
      method,
      headers: { authorization: "Bearer " + value, "content-type": "application/json" },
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
  console.log(JSON.stringify(await executeCutover(command, { request, directory, sha })));
}
