// Reader pace: evidence thresholds, shrinkage toward the population rate,
// per-book preference, bounds, and retiming of reading-time estimates.
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({
  entryPoints: ["src/features/fore/reader-pace.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const { readerPace, atReaderPace, POPULATION_PACE, loadReaderPace } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);
const t = (seconds, words, bookSeconds = 0, bookWords = 0) => ({
  seconds,
  words,
  bookSeconds,
  bookWords,
});

assert.deepEqual(readerPace(null), POPULATION_PACE, "guests use the population rate");
assert.deepEqual(readerPace(t(200, 5000)), POPULATION_PACE, "under five minutes changes nothing");
assert.deepEqual(readerPace(t(NaN, -4)), POPULATION_PACE);
// Two hours at 125 wpm: measured as slow, shrunk slightly toward 250.
const slow = readerPace(t(7200, 15000));
assert.equal(slow.source, "recent_reading");
assert.ok(slow.wordsPerMinute > 125 && slow.wordsPerMinute < 145, String(slow.wordsPerMinute));
// Ten minutes at 500 wpm is pulled most of the way back toward 250.
const brief = readerPace(t(600, 5000));
assert.ok(brief.wordsPerMinute > 300 && brief.wordsPerMinute < 400, String(brief.wordsPerMinute));
// This book's pace wins when there is enough of it; shrinks toward overall.
const book = readerPace(t(36000, 9000000 / 100, 3600, 3600 * 3));
assert.equal(book.source, "this_book");
assert.ok(book.wordsPerMinute < 200, "a hard book read slowly is timed slowly");
// Bounds: skimming or idle tabs cannot produce absurd timing.
assert.equal(readerPace(t(360000, 360000 * 30)).wordsPerMinute, 700);
assert.equal(readerPace(t(360000, 1000)).wordsPerMinute, 80);

const est = {
  estimatedSeconds: 1200,
  rangeSeconds: [900, 1600],
  confidence: 0.9,
  lowerBoundOnly: false,
  method: "epub_text",
};
assert.equal(atReaderPace(est, POPULATION_PACE), est);
const timed = atReaderPace(est, { ...slow, factor: 0.5 });
assert.deepEqual([timed.estimatedSeconds, ...timed.rangeSeconds], [2400, 1800, 3200]);
assert.equal(timed.method, "epub_text+reader_pace");
assert.equal(
  atReaderPace({ ...est, rangeSeconds: [900, null] }, { ...slow, factor: 2 }).rangeSeconds[1],
  null,
);

// One bounded, indexed query scoped to the reader and last 90 days.
let seen;
const db = {
  prepare(sql) {
    return {
      bind(...args) {
        seen = { sql, args };
        return { first: async () => t(7200, 15000) };
      },
    };
  },
};
assert.equal(
  (await loadReaderPace(db, "user-1", "prod-1", Date.parse("2026-12-22T00:00:00Z"))).source,
  "recent_reading",
);
assert.match(seen.sql, /WHERE user_id=\? AND started_at>=\? AND mode='read'/);
assert.deepEqual(seen.args.slice(4), ["user-1", "2026-09-23T00:00:00.000Z"]);
console.log(
  "PASS: reader pace is bounded, evidence-weighted, prefers this book, and retimes playlists",
);
