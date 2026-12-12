import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const origin = "https://www.covereads.com";
const retiredHost = (url) => url.hostname === "vercel.app" || url.hostname.endsWith(".vercel.app");

function sourceUrls(source) {
  const urls = [];
  for (const [candidate] of source.matchAll(/\bhttps?:\/\/[^\s"'<>]+/g)) {
    try {
      urls.push(new URL(candidate));
    } catch {
      // Source may contain a placeholder or a partial URL template.
    }
  }
  return urls;
}

function hasCanonicalOrigin(source) {
  return sourceUrls(source).some(
    (url) => url.origin === origin && url.username === "" && url.password === "",
  );
}

// Reject lookalikes, credentials and embedded URL strings rather than testing substrings.
assert.ok(hasCanonicalOrigin(`COVE_PUBLIC_URL: ${origin}`));
assert.ok(hasCanonicalOrigin(`ORIGIN = "${origin}/help"`));
for (const deceptive of [
  `${origin}.example`,
  `${origin}@example.com`,
  `https://user@www.covereads.com`,
  `https://example.com/?next=${origin}`,
  `https://example.com/${origin}`,
  `http://www.covereads.com`,
  `${origin}:8443`,
]) {
  assert.ok(!hasCanonicalOrigin(deceptive), "Noncanonical URL must not pass the guard");
}
const clients = [
  ".github/workflows/production-offline-verifier.yml",
  ".github/workflows/production-storefront-performance.yml",
  "scripts/check-production-epub-verifier.mjs",
  "scripts/staging/check-cove-sounds-public.mjs",
  "scripts/soundtracks/curate-source-license.py",
  "scripts/soundtracks/drain-verified-imports.py",
  "scripts/soundtracks/run-profiles.py",
  "scripts/soundtracks/seed-commons-from-openverse.py",
  "scripts/soundtracks/verify-production-playback.py",
  "scripts/soundtracks/discover-openverse-commons.py",
];
for (const path of clients) {
  const content = readFileSync(path, "utf8");
  assert.ok(hasCanonicalOrigin(content), path + ": missing canonical production origin");
  assert.ok(!sourceUrls(content).some(retiredHost), path + ": retired production origin");
}
for (const path of [
  ".github/workflows/bootstrap-soundtrack-source-release.yml",
  ".github/workflows/reconsider-triaged-soundtracks.yml",
]) {
  const workflow = readFileSync(path, "utf8");
  assert.match(workflow, /^  schedule:/m, path + ": scheduled publication removed");
  assert.match(
    workflow,
    /secrets\.COVE_SOUNDTRACK_REVIEW_TOKEN/,
    path + ": scoped credential removed",
  );
  assert.match(workflow, /--apply --approve-source-license/, path + ": real curation removed");
  assert.match(workflow, /drain-verified-imports\.py/, path + ": verified import removed");
  assert.ok(!workflow.includes("wait-vercel-production.mjs"), path + ": obsolete deployment wait");
  assert.ok(
    !workflow.includes("workflows: [deploy-persistence-backend]"),
    path + ": retired deployment trigger",
  );
}
for (const path of [
  ".github/workflows/bootstrap-soundtrack-source-release.yml",
  ".github/workflows/reconsider-triaged-soundtracks.yml",
  ".github/workflows/curate-soundtrack-source-licenses.yml",
]) {
  const workflow = readFileSync(path, "utf8");
  assert.match(workflow, /^  group: .*source-license-soundtrack-curation/m, path);
  assert.match(workflow, /^  queue: max$/m, path + ": queued writer would be displaced");
  assert.match(workflow, /^  cancel-in-progress: false$/m, path);
}
console.log(
  "PASS: scheduled production clients use the canonical Cloudflare origin; publication and scoped credentials retained.",
);
