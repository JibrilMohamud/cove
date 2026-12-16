import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { createQaApi } from "../../staging/workload-native-api.mjs";
import { compile, dir, hash } from "./build.mjs";
const e = process.env,
  run = e.GITHUB_RUN_ID,
  attempt = e.GITHUB_RUN_ATTEMPT;
assert.equal(e.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(e.GITHUB_REF, "refs/heads/main");
assert.equal(e.GITHUB_REPOSITORY, "JibrilMohamud/cove");
assert.equal(e.REVIEWED, e.GITHUB_SHA);
assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), e.REVIEWED);
assert.match(run, /^\d{8,15}$/);
assert.match(attempt, /^[1-9]\d{0,2}$/);
const name = "cove-shelf-qa-" + run + "-a" + attempt;
const account = "f51e8ccbc394e2d6016ff8c2c303d54b";
const api = createQaApi({ base: "https://api.cloudflare.com/client/v4/accounts/" + account });
const { WT, DT } = e;
assert.ok(WT?.length >= 24 && DT?.length >= 24 && WT !== DT);
const path = "/workers/scripts/" + name;
const uuid = /^[a-f0-9-]{36}$/;
const script = () => api("GET", path + "/settings", WT, undefined, true);
async function version() {
  const { deployments } = await api("GET", path + "/deployments", WT);
  const versions = deployments[0].versions;
  assert.equal(versions.length, 1);
  assert.equal(versions[0].percentage, 100);
  assert.match(versions[0].version_id, uuid);
  return versions[0].version_id;
}
async function databases() {
  return (await api("GET", "/d1/database?name=" + name, DT)).filter((d) => d.name === name);
}
async function cleanup() {
  if (await script()) {
    await api("POST", path + "/subdomain", WT, { enabled: false, previews_enabled: false });
    await api("DELETE", path, WT, undefined, true, { replaySafe: true });
    assert.equal(await script(), null);
  }
  for (const d of await databases()) {
    assert.match(d.uuid, uuid);
    const p = "/d1/database/" + d.uuid;
    assert.equal((await api("GET", p, DT)).name, name);
    await api("DELETE", p, DT, undefined, true, { replaySafe: true });
    assert.equal(await api("GET", p, DT, undefined, true), null);
  }
  assert.deepEqual(await databases(), []);
  console.log("Verified temporary Worker and D1 removal", name);
}
if (process.argv[2] === "cleanup") {
  const expected = e.EXPECTED;
  try {
    if (expected) assert.equal(await version(), expected);
  } finally {
    await cleanup();
  }
} else {
  assert.equal(process.argv[2], "setup");
  assert.equal(await script(), null);
  assert.deepEqual(await databases(), []);
  const proof = await compile();
  const db = await api("POST", "/d1/database", DT, { name, primary_location_hint: "enam" });
  assert.equal(db.name, name);
  assert.match(db.uuid, uuid);
  async function sql(sql, params = []) {
    const rows = await api("POST", "/d1/database/" + db.uuid + "/query", DT, { sql, params });
    assert.ok(rows.length === 1 && rows[0].success);
  }
  await sql(
    "CREATE TABLE shelf (market TEXT PRIMARY KEY, generation TEXT NOT NULL, allowed INTEGER NOT NULL)",
  );
  await sql("INSERT INTO shelf VALUES ('US',?,1)", [proof.generation]);
  const key = randomBytes(24).toString("hex");
  const config = {
    name,
    account_id: account,
    main: "worker.mjs",
    compatibility_date: "2026-11-15",
    workers_dev: true,
    preview_urls: false,
    routes: [],
    observability: { enabled: false },
    version_metadata: { binding: "VERSION" },
    vars: { KEY: key, DIGEST: proof.digest, EXPIRES: String(Date.now() + 25 * 60000) },
    d1_databases: [{ binding: "QA", database_id: db.uuid, database_name: name }],
  };
  writeFileSync(dir + "/wrangler.json", JSON.stringify(config), { mode: 0o600 });
  try {
    execFileSync(
      "npm",
      [
        "exec",
        "--yes",
        "--package=wrangler@4.151.0",
        "--",
        "wrangler",
        "deploy",
        "--config",
        dir + "/wrangler.json",
      ],
      {
        env: {
          PATH: e.PATH,
          HOME: e.HOME,
          CI: "true",
          CLOUDFLARE_ACCOUNT_ID: account,
          CLOUDFLARE_API_TOKEN: WT,
          CLOUDFLARE_SEND_METRICS: "false",
        },
        stdio: "pipe",
        timeout: 180000,
      },
    );
  } catch {
    throw Error("QA deployment failed");
  }
  const settings = await script();
  assert.deepEqual(
    settings.bindings.filter((x) => x.type === "d1").map((b) => [b.name, b.database_id]),
    [["QA", db.uuid]],
  );
  assert.ok(
    settings.bindings.every((x) => ["d1", "version_metadata", "plain_text"].includes(x.type)),
  );
  proof.version = await version();
  const host = name + ".cove-jibrilmohamud.workers.dev";
  const get = (arm) =>
    fetch("https://" + host + "/" + key + "/" + arm, {
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    });
  let ready = false;
  for (let i = 0; i < 20 && !ready; i++) {
    try {
      const r = await get("static");
      ready = r.ok && hash(await r.text()) === proof.digest;
    } catch {}
    if (!ready) await sleep(3000);
  }
  assert.ok(ready, "temporary endpoint unavailable");
  for (const allowed of [1, 0, 1]) {
    await sql("UPDATE shelf SET allowed=? WHERE market='US'", [allowed]);
    for (const arm of ["authority", "full"]) {
      const r = await get(arm);
      assert.equal(r.status, allowed ? 200 : 503);
      if (allowed) {
        assert.equal(r.headers.get("x-cove-proof")?.split(",")[0], proof.version);
        assert.equal(hash(await r.text()), proof.digest);
      } else assert.equal(await r.text(), "");
    }
  }
  proof.sha = e.GITHUB_SHA;
  proof.start = Date.now() + 150000;
  mkdirSync("results", { recursive: true });
  writeFileSync(
    "results/setup.json",
    JSON.stringify({ ...proof, suppressionVerified: true, name }),
  );
  appendFileSync(
    e.GITHUB_OUTPUT,
    "proof=" + JSON.stringify({ ...proof, host, key }) + "\nversion=" + proof.version + "\n",
  );
}
