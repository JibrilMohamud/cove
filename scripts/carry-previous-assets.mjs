// Keeps the JavaScript and CSS of recent releases deployed alongside this one.
//
// Asset names carry their content hash, so an earlier release's files never
// collide with this one's. Keeping them means a page rendered by the previous
// release (an open tab, or an edge-cached page served once more while this
// release renders its own) still loads its scripts and styles after a release.
//
// The live site publishes its manifest at /__cove/asset-manifest (never
// cached; /assets/ responses, even 404s, are cached for a year and the cache
// ignores query strings): that build's own files, and earlier files with the
// time their release was replaced. Files
// replaced more than RETAIN_DAYS ago are dropped. Run after the build (and
// after scripts/check-bundle-budget.mjs, which measures this build only).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const RETAIN_DAYS = 7;
const dir = process.argv[2] || ".output/public/assets";
// Served by the edge Worker at /__cove/asset-manifest.
const manifestFile = join(dirname(dir), "cove-asset-manifest.json");
const origin = process.env.COVE_PREVIOUS_ASSETS_ORIGIN || "https://www.covereads.com";
const now = Date.now();
const name = /^[A-Za-z0-9._-]{1,200}$/;

const own = readdirSync(dir).filter((f) => name.test(f));
const mine = new Set(own);

async function get(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(origin + path, {
        headers: { "cache-control": "no-cache" },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt >= 4) throw Error(`${path}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

let previous = null;
const raw = await get("/__cove/asset-manifest");
if (raw) {
  try {
    const parsed = JSON.parse(raw.toString("utf8"));
    if (parsed?.version === 1 && Array.isArray(parsed.current) && parsed.retired) previous = parsed;
  } catch {
    previous = null;
  }
}

const retired = {};
if (previous) {
  const keep = now - RETAIN_DAYS * 86_400_000;
  for (const [file, at] of Object.entries(previous.retired))
    if (name.test(file) && Number.isFinite(at) && at > keep && !mine.has(file)) retired[file] = at;
  for (const file of previous.current)
    if (typeof file === "string" && name.test(file) && !mine.has(file)) retired[file] = now;
}

let carried = 0;
let bytes = 0;
for (const file of Object.keys(retired).sort()) {
  const target = join(dir, file);
  if (existsSync(target)) continue;
  const body = await get("/assets/" + file);
  if (!body) {
    // Already gone from the live site: nothing to keep.
    delete retired[file];
    continue;
  }
  writeFileSync(target, body);
  carried++;
  bytes += body.length;
}

writeFileSync(
  manifestFile,
  JSON.stringify({ version: 1, current: own.sort(), retired }, null, 0) + "\n",
);
console.log(
  previous
    ? `Kept ${Object.keys(retired).length} files from earlier releases (${carried} fetched, ${(bytes / 1048576).toFixed(1)} MB); this release has ${own.length}.`
    : `No earlier manifest at ${origin}; this release has ${own.length} files.`,
);
if (raw && !previous) throw Error("the live asset manifest is unreadable");
// Fail loudly rather than silently ship a build whose own manifest is wrong.
JSON.parse(readFileSync(manifestFile, "utf8"));
