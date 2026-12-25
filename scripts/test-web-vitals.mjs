// Real-user page speed: the inline beacon sends only page type, navigation,
// connection and width classes and five timings, never with Global Privacy
// Control or Do Not Track; the edge records only well-formed beacons, with
// the visitor's country and this release and nothing that identifies them.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "web-vitals-"));
try {
  const out = join(dir, "web-vitals.mjs");
  await build({
    entryPoints: ["src/lib/web-vitals.ts"],
    define: { __COVE_SHELF_SOURCE__: JSON.stringify("abc123") },
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "neutral",
    logLevel: "error",
  });
  const { webVitalsScript, webVitalsPoint, recordWebVitals, webVitalsPath } = await import(
    pathToFileURL(out).href
  );

  // The script in a simulated browser.
  const browser = ({
    privacy = {},
    activationStart = 0,
    prerendering = false,
    width = 390,
  } = {}) => {
    const observers = {};
    const listeners = {};
    const beacons = [];
    const document = {
      prerendering,
      visibilityState: "visible",
      addEventListener: (type, fn) => (listeners["doc:" + type] = fn),
    };
    const window = {
      innerWidth: width,
      performance: {
        getEntriesByType: () => [{ type: "navigate", responseStart: 180, activationStart }],
      },
      PerformanceObserver: class {
        constructor(fn) {
          this.fn = fn;
        }
        observe(options) {
          observers[options.type] = { fn: this.fn, options };
        }
      },
      addEventListener: (type, fn) => (listeners["win:" + type] = fn),
      ...privacy.window,
    };
    const navigator = {
      sendBeacon: (url, body) => beacons.push({ url, body: JSON.parse(body) }),
      connection: { effectiveType: "4g" },
      ...privacy.navigator,
    };
    const emit = (type, entries) =>
      observers[type]?.fn({ getEntries: () => entries }, observers[type]);
    const html = webVitalsScript("book");
    assert.ok(html.startsWith("<script>") && html.endsWith("</script>"));
    const source = html.slice("<script>".length, -"</script>".length);
    vm.runInNewContext(source, {
      window,
      navigator,
      document,
      PerformanceObserver: window.PerformanceObserver,
      JSON,
      Math,
    });
    return { observers, listeners, beacons, emit, document, html };
  };

  const page = browser();
  assert.ok(page.html.includes("(function(){") && page.html.includes("})();"));
  for (const kind of ["home", "book", "category", "author", "list", "other"])
    assert.ok(webVitalsScript(kind).includes(`{k:"${kind}",`), kind);
  assert.ok(webVitalsScript("<x>").includes('{k:"other",'), "unknown types are named other");
  assert.ok(page.html.length < 2048, "small enough to inline in every page");
  assert.equal(page.observers.event.options.durationThreshold, 40);
  page.emit("paint", [{ name: "first-contentful-paint", startTime: 420 }]);
  page.emit("largest-contentful-paint", [{ startTime: 610 }, { startTime: 900 }]);
  page.emit("layout-shift", [
    { value: 0.05, startTime: 1000, hadRecentInput: false },
    { value: 0.5, startTime: 1100, hadRecentInput: true },
    { value: 0.02, startTime: 1200, hadRecentInput: false },
  ]);
  page.emit("event", [
    { interactionId: 0, duration: 400 },
    { interactionId: 7, duration: 96 },
    { interactionId: 8, duration: 64 },
  ]);
  page.document.visibilityState = "hidden";
  page.listeners["doc:visibilitychange"]();
  page.listeners["win:pagehide"]();
  assert.equal(page.beacons.length, 1, "one beacon per page view");
  assert.equal(page.beacons[0].url, webVitalsPath);
  assert.deepEqual(page.beacons[0].body, {
    k: "book",
    t: "navigate",
    c: "4g",
    d: "m",
    m: { fcp: 420, lcp: 900, cls: 0.07, inp: 96, ttfb: 180 },
  });

  // A prerendered page is timed from when the visitor opened it.
  const prerendered = browser({ activationStart: 300, width: 1280 });
  prerendered.emit("largest-contentful-paint", [{ startTime: 200 }]);
  prerendered.listeners["win:pagehide"]();
  assert.equal(prerendered.beacons[0].body.t, "prerender");
  assert.equal(prerendered.beacons[0].body.d, "d");
  assert.deepEqual(prerendered.beacons[0].body.m, { lcp: 0, ttfb: 0 });

  // Privacy signals: nothing is observed or sent.
  for (const privacy of [
    { navigator: { globalPrivacyControl: true } },
    { navigator: { doNotTrack: "1" } },
    { window: { doNotTrack: "1" } },
  ]) {
    const quiet = browser({ privacy });
    assert.deepEqual(Object.keys(quiet.observers), [], JSON.stringify(privacy));
    quiet.listeners["win:pagehide"]?.();
    assert.equal(quiet.beacons.length, 0);
  }

  // The edge's validation.
  const valid = { k: "list", t: "navigate", c: "4g", d: "d", m: { lcp: 812.4, cls: 0.01234 } };
  const point = webVitalsPoint(JSON.stringify(valid), "GB");
  assert.deepEqual(point, {
    indexes: ["list"],
    blobs: ["list", "navigate", "4g", "d", "GB", "abc123"],
    doubles: [812, 0.0123, -1, -1, -1],
  });
  for (const [label, body] of [
    ["unknown page type", { ...valid, k: "/books/prd_x" }],
    ["an address smuggled in", { ...valid, u: "/library" }],
    ["unknown metric", { ...valid, m: { lcp: 1, id: 7 } }],
    ["negative time", { ...valid, m: { lcp: -5 } }],
    ["implausible time", { ...valid, m: { lcp: 1e9 } }],
    ["no timings", { ...valid, m: {} }],
    ["unknown navigation", { ...valid, t: "x" }],
    ["unknown width class", { ...valid, d: "tablet" }],
  ])
    assert.equal(webVitalsPoint(JSON.stringify(body), "GB"), null, label);
  assert.equal(webVitalsPoint("not json", "GB"), null);
  assert.equal(webVitalsPoint(JSON.stringify(valid) + " ".repeat(1100), "GB"), null);

  const written = [];
  const limited = [];
  const env = {
    COVE_WEB_VITALS: { writeDataPoint: (p) => written.push(p) },
    COVE_STOREFRONT_READ_LIMITER: {
      async limit({ key }) {
        limited.push(key);
        return { success: !key.includes("198.51.100.9") };
      },
    },
  };
  const client = { country: "US", ip: "203.0.113.7" };
  const beacon = (body, headers = {}) =>
    new Request("https://www.covereads.com" + webVitalsPath, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", ...headers },
      body,
    });
  let res = await recordWebVitals(beacon(JSON.stringify(valid)), env, client);
  assert.equal(res.status, 204);
  assert.equal(written.length, 1);
  assert.deepEqual(written[0].blobs.slice(4), ["US", "abc123"]);
  assert.ok(!JSON.stringify(written).includes("203.0.113.7"), "no address is kept");
  assert.deepEqual(limited, ["vitals:ip:203.0.113.7"]);
  for (const [label, request, who] of [
    ["another site", beacon(JSON.stringify(valid), { origin: "https://evil.example" }), client],
    ["rate limited", beacon(JSON.stringify(valid)), { country: "US", ip: "198.51.100.9" }],
    ["invalid", beacon("{}"), client],
  ]) {
    res = await recordWebVitals(request, env, who);
    assert.equal(res.status, 204, label);
  }
  assert.equal(written.length, 1, "nothing else recorded");
  res = await recordWebVitals(beacon(JSON.stringify(valid)), {}, client);
  assert.equal(res.status, 204, "unbound: accepted and dropped");

  console.log(
    "PASS: real-user speed beacons are anonymous, respect privacy signals and are validated at the edge",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
