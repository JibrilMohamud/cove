import assert from "node:assert/strict";
import { test } from "node:test";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { timedHttpsClient, ownerPhaseTiming } from "./timed-https-client.mjs";

test("HTTPS preserves TLS validation, full body, real concurrency, connection reuse and no redirects/retries", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cove-https-test-"));
  let server, client;
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        join(dir, "key"),
        "-out",
        join(dir, "cert"),
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost",
      ],
      { stdio: "ignore" },
    );
    const pending = [];
    let calls = 0,
      active = 0,
      maxActive = 0;
    server = https.createServer(
      { key: readFileSync(join(dir, "key")), cert: readFileSync(join(dir, "cert")) },
      async (req, res) => {
        calls++;
        active++;
        maxActive = Math.max(maxActive, active);
        assert.equal(req.headers.authorization, "Bearer closed-fixture");
        if (req.url === "/redirect") {
          active--;
          res.writeHead(302, { location: "https://example.invalid/" });
          res.end();
          return;
        }
        if (req.url === "/burst") {
          pending.push(res);
          if (pending.length < 8) return;
          for (const response of pending) {
            response.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
            response.end(gzipSync('<article class="book-card">Complete body</article>'));
            active--;
          }
          return;
        }
        await new Promise((r) => setTimeout(r, 15));
        res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
        res.end(gzipSync('<article class="book-card">Complete body</article>'));
        active--;
      },
    );
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const origin = `https://localhost:${server.address().port}`;
    const untrusted = timedHttpsClient(origin);
    await assert.rejects(() =>
      untrusted.get("/", { headers: { authorization: "Bearer closed-fixture" } }),
    );
    untrusted.close();
    client = timedHttpsClient(origin, { ca: readFileSync(join(dir, "cert")) });
    const headers = { authorization: "Bearer closed-fixture" };
    const first = await client.get("/", { headers });
    assert.match(await first.response.text(), /Complete body/);
    assert.equal(first.transport.socketReused, false);
    assert.equal(first.transport.protocol, "http/1.1");
    assert.ok(first.transport.connectMs >= 0 && first.transport.tlsMs >= 0);
    const reuse = await client.get("/", { headers });
    await reuse.response.text();
    assert.equal(reuse.transport.socketReused, true);
    const before = calls;
    const wave = await Promise.all(
      Array.from({ length: 8 }, async () => {
        const r = await client.get("/burst", { headers });
        assert.match(await r.response.text(), /Complete body/);
        return r;
      }),
    );
    assert.equal(calls - before, 8);
    assert.ok(maxActive >= 8);
    assert.equal(wave.length, 8);
    const redirect = await client.get("/redirect", { headers });
    assert.equal(redirect.response.status, 302);
    await redirect.response.text();
    await assert.rejects(() => client.get("https://example.invalid/", { headers }));
    const artifact = JSON.stringify(wave.map((x) => x.transport));
    for (const privateValue of ["closed-fixture", "localhost", "127.0.0.1", "authorization"])
      assert.ok(!artifact.includes(privateValue));
  } finally {
    client?.close();
    if (server) await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});
test("only bounded numeric owner phases and exact opaque trace can enter diagnostics", () => {
  const h = new Headers({
    "server-timing":
      "cove_backend_owner_handler;dur=23.1, cove_backend_owner_d1;dur=17, cove_backend_owner_calls;dur=1, cove_service_headers;dur=31, secret;desc=token",
    "x-cove-performance-trace": "a".repeat(32),
  });
  assert.deepEqual(ownerPhaseTiming(h), {
    ownerHandlerMs: 23.1,
    ownerD1Ms: 17,
    ownerSqlMs: null,
    ownerCalls: 1,
    ownerStatements: null,
    serviceHeadersMs: 31,
    trace: "a".repeat(32),
  });
  h.set("x-cove-performance-trace", "private-cookie");
  assert.equal(ownerPhaseTiming(h).trace, null);
});
