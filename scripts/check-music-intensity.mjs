// Reading intensity: one formula in TypeScript (new profiles) and SQL (the
// backfill migration). Proves they agree, that mastering loudness has no
// effect, and that calm and driving recordings land where readers expect.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/features/fore/music-intensity.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const { readingIntensity, withReadingIntensity } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);

const report = (o = {}) => ({
  loudness: {
    integratedLufs: o.lufs ?? -20,
    truePeakDbfs: -2,
    loudnessRangeLu: o.lra ?? 7,
    rmsDynamicRangeDb: 6,
  },
  signal: {
    spectralCentroidHz: o.cen ?? 550,
    spectralRolloffHz: 1500,
    spectralFlatness: 0.01,
    zeroCrossingRate: 0.05,
    onsetsPerSecond: o.ons ?? 2.8,
    tempoBpm: null,
    tempoConfidence: 0,
    tonalEntropy: 0.9,
    abruptTransitionRate: o.abr ?? 0.08,
    rhythmicActivity: 0.7,
    energy: o.legacy ?? 0.7,
  },
  semantics:
    o.semantics === null
      ? null
      : {
          dimensions: {
            arousal: o.arousal === undefined ? 0.5 : o.arousal,
            ensembleSize: o.ens ?? "chamber",
          },
        },
});

// Values from real playable recordings (Dec 2026 production profiles).
const violFantasia = report({
  arousal: 0,
  lra: 4.1,
  ons: 2.2,
  abr: 0.03,
  cen: 420,
  ens: "chamber",
  lufs: -18,
  legacy: 0.68,
});
const kinderszenen = report({
  arousal: 0.14,
  lra: 5.4,
  ons: 3.0,
  abr: 0.05,
  cen: 480,
  ens: "solo",
  legacy: 0.65,
});
const toccata = report({
  arousal: 1,
  lra: 6.8,
  ons: 3.2,
  abr: 0.2,
  cen: 900,
  ens: "solo",
  legacy: 0.76,
});
const symphony = report({
  arousal: 0.95,
  lra: 16,
  ons: 2.4,
  abr: 0.25,
  cen: 1000,
  ens: "orchestra",
  legacy: 0.57,
});
assert.ok(readingIntensity(violFantasia) < 0.25, "a viol fantasia is calm");
assert.ok(readingIntensity(kinderszenen) < 0.35, "Kinderszenen is calm");
assert.ok(readingIntensity(toccata) > 0.6, "a toccata is driving");
assert.ok(readingIntensity(symphony) > 0.7, "a full symphony movement is driving");
// The legacy score ranked the symphony below the viol fantasia.
assert.ok(violFantasia.signal.energy > symphony.signal.energy);

// Mastering level and the legacy value never change the result.
for (const lufs of [-35, -20, -9])
  assert.equal(
    readingIntensity({
      ...violFantasia,
      loudness: { ...violFantasia.loudness, integratedLufs: lufs },
    }),
    readingIntensity(violFantasia),
  );
assert.equal(readingIntensity(report({ legacy: 0 })), readingIntensity(report({ legacy: 1 })));
// Missing model evidence is neutral, not calm.
assert.equal(
  readingIntensity(report({ semantics: null })),
  readingIntensity(report({ arousal: null, ens: "unknown" })),
);
assert.equal(withReadingIntensity(toccata).signal.energy, readingIntensity(toccata));
assert.equal(withReadingIntensity(toccata).signal.onsetsPerSecond, toccata.signal.onsetsPerSecond);

// SQL backfill parity over edge cases and a deterministic sweep.
const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE music_profiles(recording_id TEXT PRIMARY KEY,status TEXT,profile_json TEXT)");
const cases = [
  violFantasia,
  kinderszenen,
  toccata,
  symphony,
  report({ semantics: null }),
  report({ arousal: null }),
  report({ ons: 0.1, lra: 0, abr: 0, cen: 0 }),
  report({ ons: 20, lra: 40, abr: 1, cen: 12000, arousal: 1, ens: "orchestra" }),
];
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 300; i++)
  cases.push(
    report({
      arousal: rand() < 0.15 ? null : rand(),
      lra: rand() * 25,
      ons: rand() * 6,
      abr: rand() * 0.7,
      cen: 150 + rand() * 1500,
      ens: ["orchestra", "chamber", "solo", "unknown"][Math.floor(rand() * 4)],
    }),
  );
const insert = db.prepare("INSERT INTO music_profiles VALUES(?,?,?)");
cases.forEach((r, i) =>
  insert.run(
    "cm_" + i,
    "analyzed",
    JSON.stringify({ audioAnalysis: r, quietReading: { tier: "stale" } }),
  ),
);
insert.run(
  "cm_provisional",
  "provisional",
  JSON.stringify({ audioAnalysis: report(), quietReading: { tier: "kept" } }),
);
db.exec(readFileSync("drizzle/0094_music_reading_intensity.sql", "utf8"));
cases.forEach((r, i) => {
  const row = JSON.parse(
    db.prepare("SELECT profile_json p FROM music_profiles WHERE recording_id=?").get("cm_" + i).p,
  );
  assert.ok(
    Math.abs(row.audioAnalysis.signal.energy - readingIntensity(r)) < 1e-6,
    "SQL and TypeScript differ for case " + i,
  );
  assert.equal(row.quietReading.tier, "stale", "the inventory-only quiet tier is left as stored");
});
const untouched = JSON.parse(
  db.prepare("SELECT profile_json p FROM music_profiles WHERE recording_id='cm_provisional'").get()
    .p,
);
assert.equal(untouched.audioAnalysis.signal.energy, 0.7);
assert.equal(untouched.quietReading.tier, "kept");

// Through the real 0068 triggers, the backfill rebuilds the matching index:
// both the shortlist energy column and the compact profile used for scoring.
const live = new DatabaseSync(":memory:");
live.exec(
  "CREATE TABLE music_profiles(recording_id TEXT PRIMARY KEY,fingerprint TEXT,policy TEXT,status TEXT,profile_json TEXT,updated_at TEXT)",
);
const m68 = readFileSync("drizzle/0068_matching_engine.sql", "utf8");
live.exec(m68.slice(0, m68.indexOf("CREATE TABLE matching_preferences")));
const full = (r) => ({
  audioAnalysis: {
    ...r,
    durationSeconds: 60,
    sourceSha1: "a".repeat(40),
    sha256: "b".repeat(64),
    structure: { timeline: [{ start: 0, end: 60, rmsDbfs: -20, centroidHz: 500, onsets: 100 }] },
  },
  analysisCoverage: { semanticFraction: 0.5 },
});
live
  .prepare("INSERT INTO music_profiles VALUES('cm_1','f','cove-music-v1','analyzed',?, 'now')")
  .run(JSON.stringify(full(violFantasia)));
assert.equal(live.prepare("SELECT energy FROM matching_audio_index").get().energy, 0.68);
live.exec(readFileSync("drizzle/0094_music_reading_intensity.sql", "utf8"));
const indexed = live
  .prepare("SELECT energy,compact_json FROM matching_audio_index WHERE recording_id='cm_1'")
  .get();
assert.ok(Math.abs(indexed.energy - readingIntensity(violFantasia)) < 1e-6);
assert.ok(
  Math.abs(JSON.parse(indexed.compact_json).signal.energy - readingIntensity(violFantasia)) < 1e-6,
);

// The server stores intensity for every newly completed profile.
const server = readFileSync("src/features/fore/music-profiles.server.ts", "utf8");
assert.match(
  server,
  /report = withReadingIntensity\(report\);\s+const quietReading = assessQuietReading\(/,
);
assert.ok(
  server.indexOf("env.BUCKET.put(key, JSON.stringify(report)") <
    server.indexOf("report = withReadingIntensity(report)"),
  "raw measurements are archived before conversion",
);
console.log(
  "PASS: reading intensity ignores mastering loudness, ranks calm below driving music, and SQL backfill matches TypeScript",
);
