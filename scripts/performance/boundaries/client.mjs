import { request, Agent } from "node:https";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
const diag = "https://cove-boundary-test.cove-jibrilmohamud.workers.dev";
const live = "https://www.covereads.com";
const paths = [
  "minimal",
  "bind",
  "do",
  "read",
  "primary",
  "east",
  "smart",
  "presentation",
  "static",
  "homepage",
];
const rows = [];
const round = (x) => Math.round(x * 10) / 10;
async function measure(path, agent, phase, iteration) {
  const url =
    path === "static"
      ? live + "/favicon.ico"
      : path === "homepage"
        ? live + "/"
        : diag + "/" + path;
  const start = performance.now(),
    elapsed = () => round(performance.now() - start);
  const data = { path, phase, iteration };
  await new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        agent,
        headers: { Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(12000),
      },
      (res) => {
        const h = res.headers;
        Object.assign(data, {
          ttfb: elapsed(),
          reused: req.reusedSocket,
          status: res.statusCode,
          ray: h["cf-ray"],
          timing: h["server-timing"],
          cache: h["cf-cache-status"],
          trace: h["x-cove-performance-trace"],
          revision: h["x-revision"],
          inner: h["x-measure"] && JSON.parse(h["x-measure"]),
        });
        let bytes = 0;
        res.on("data", (chunk) => (bytes += chunk.length));
        res.on("end", () => {
          data.bytes = bytes;
          data.total = elapsed();
          resolve();
        });
        res.on("error", reject);
      },
    );
    req.on("socket", (s) => {
      if (!s.connecting) return;
      for (const event of ["lookup", "connect", "secureConnect"])
        s.once(event, () => (data[event] = elapsed()));
    });
    req.on("error", reject);
    req.end();
  }).catch((e) => (data.error = e.name));
  rows.push(data);
  console.log(JSON.stringify(data));
  writeFileSync("boundaries.json", JSON.stringify(rows));
}
for (let i = 0; i < 3; i++) {
  const keep = new Agent({ keepAlive: true, maxSockets: 1, maxCachedSessions: 0 });
  for (const path of [...paths.slice(i * 3), ...paths.slice(0, i * 3)]) {
    await measure(path, false, "fresh", i);
    await measure(path, keep, "pool", i);
    await measure(path, keep, "repeat", i);
  }
  keep.destroy();
}
if (
  rows.some(
    (r) =>
      r.status !== 200 ||
      !r.ray ||
      (!["homepage", "static"].includes(r.path) &&
        r.revision !== "2d47c6b1d33ce4e11225324074cc67158ae035bb"),
  )
)
  throw Error("incomplete evidence");
