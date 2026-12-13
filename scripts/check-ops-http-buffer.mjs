import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/features/fore/operations.server.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const {
  recordHttpRequest,
  beginRequestTrace,
  consumeBufferedHttpAudits,
  HTTP_AUDIT_QUEUE_NAME,
  bindHttpAuditBuffer,
} = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);

function fixture() {
  const db = new DatabaseSync(":memory:");
  const migration = readFileSync(
    "drizzle/0035_global_storefront_staff_ops_observability.sql",
    "utf8",
  );
  db.exec(
    migration.slice(
      migration.indexOf("CREATE TABLE ops_http_requests ("),
      migration.indexOf("CREATE TABLE ops_slo_definitions ("),
    ),
  );
  let batches = 0;
  let fail = false;
  const adapter = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        bind(...args) {
          return { run: () => stmt.run(...args) };
        },
      };
    },
    async batch(statements) {
      batches++;
      if (fail) throw Error("fixture_db_unavailable");
      db.exec("BEGIN");
      try {
        for (const s of statements) s.run();
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const counts = () =>
    ["ops_http_requests", "ops_trace_spans", "ops_metric_points"].map(
      (t) => db.prepare("SELECT count(*) n FROM " + t).get().n,
    );
  return {
    adapter,
    counts,
    batches: () => batches,
    setFail: (v) => {
      fail = v;
    },
  };
}
const request = (path, init) => new Request("https://fixture.invalid" + path, init);
const result = (status = 200) => new Response(null, { status });
function message(body) {
  const stats = { ack: 0, retry: 0 };
  return {
    body,
    stats,
    ack: () => {
      stats.ack++;
    },
    retry: () => {
      stats.retry++;
    },
  };
}
const batch = (...messages) => ({ queue: HTTP_AUDIT_QUEUE_NAME, messages });
async function record(f, path, buffer, status = 200, init, actorKind = "anonymous") {
  const r = request(path, init);
  bindHttpAuditBuffer(f.adapter, buffer);
  await recordHttpRequest(f.adapter, beginRequestTrace(r), r, result(status), { actorKind });
}

test("durable enqueue, one bounded batch, acknowledgement after commit, duplicate replay", async () => {
  const f = fixture();
  const sent = [];
  const queue = {
    async send(body, opts) {
      assert.deepEqual(opts, { contentType: "json" });
      sent.push(body);
    },
  };
  for (let i = 0; i < 30; i++) await record(f, "/api/fore/books/prd_gutenberg_105/detail", queue);
  assert.equal(sent.length, 30);
  assert.equal(f.batches(), 0);
  const messages = sent.map(message);
  f.setFail(true);
  await assert.rejects(
    consumeBufferedHttpAudits(f.adapter, batch(...messages)),
    /fixture_db_unavailable/,
  );
  assert.ok(messages.every((m) => m.stats.ack === 0));
  f.setFail(false);
  await consumeBufferedHttpAudits(f.adapter, batch(...messages));
  assert.deepEqual(f.counts(), [30, 30, 30]);
  assert.ok(messages.every((m) => m.stats.ack === 1));
  await consumeBufferedHttpAudits(f.adapter, batch(...sent.map(message)));
  assert.deepEqual(f.counts(), [30, 30, 30]);
  const bad = message({ ...sent[0], route: "/api/fore/auth/login" });
  await consumeBufferedHttpAudits(f.adapter, batch(bad));
  assert.equal(bad.stats.retry, 1);
  assert.equal(bad.stats.ack, 0);
  await assert.rejects(
    consumeBufferedHttpAudits(f.adapter, { queue: "other", messages: [message(sent[0])] }),
    /not_admitted/,
  );
  await assert.rejects(
    consumeBufferedHttpAudits(
      f.adapter,
      batch(...Array.from({ length: 31 }, () => message(sent[0]))),
    ),
    /not_admitted/,
  );
});

test("ambiguous enqueue acknowledgement uses the same ID on direct fallback and replay", async () => {
  const f = fixture();
  let delivered;
  await record(f, "/api/fore/audiobooks", {
    async send(body) {
      delivered = body;
      throw Error("lost acknowledgement");
    },
  });
  assert.deepEqual(f.counts(), [1, 1, 1]);
  await consumeBufferedHttpAudits(f.adapter, batch(message(delivered)));
  assert.deepEqual(f.counts(), [1, 1, 1]);
});

test("auth, errors, identity, writes, protected media and arbitrary routes retain direct audit", async () => {
  const f = fixture();
  let sent = 0;
  const queue = {
    async send() {
      sent++;
    },
  };
  for (const [path, status, init, actor] of [
    ["/api/fore/auth/options", 200, undefined, "anonymous"],
    ["/api/fore/catalog", 503, undefined, "anonymous"],
    ["/api/fore/catalog", 200, { headers: { cookie: "fixture=1" } }, "anonymous"],
    ["/api/fore/catalog", 200, undefined, "user"],
    ["/api/fore/catalog", 200, { method: "POST" }, "anonymous"],
    ["/api/fore/books/prd_gutenberg_105/epub", 200, undefined, "anonymous"],
    ["/api/fore/admin/music-profiles/status", 200, undefined, "anonymous"],
  ])
    await record(f, path, queue, status, init, actor);
  assert.equal(sent, 0);
  assert.deepEqual(f.counts(), [7, 7, 7]);
});
