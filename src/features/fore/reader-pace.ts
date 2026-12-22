import type { ReadingDuration } from "./matching-engine";

/**
 * How fast this reader reads, used to time soundtrack playlists.
 *
 * Reading-time estimates assume a population rate of 250 words per minute.
 * A signed-in reader's own sessions (words read over active seconds) replace
 * that assumption, preferring this book when there is enough evidence, since
 * pace varies with the text. Evidence is shrunk toward the population rate so
 * a single short or distracted session cannot swing the playlist. Guests use
 * the population rate.
 */
export const POPULATION_WPM = 250;
const PRIOR_SECONDS = 900; // 15 minutes of population-rate pseudo-evidence.
const MIN_WPM = 80,
  MAX_WPM = 700;
export type PaceTotals = {
  seconds: number;
  words: number;
  bookSeconds: number;
  bookWords: number;
};
export type ReaderPace = {
  wordsPerMinute: number;
  factor: number;
  source: "population" | "recent_reading" | "this_book";
  evidenceSeconds: number;
};
export const POPULATION_PACE: ReaderPace = {
  wordsPerMinute: POPULATION_WPM,
  factor: 1,
  source: "population",
  evidenceSeconds: 0,
};
const shrink = (words: number, seconds: number, prior: number) =>
  (words + (prior * PRIOR_SECONDS) / 60) / ((seconds + PRIOR_SECONDS) / 60);
const finite = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);

export function readerPace(totals: PaceTotals | null | undefined): ReaderPace {
  const seconds = finite(totals?.seconds),
    words = finite(totals?.words),
    bookSeconds = finite(totals?.bookSeconds),
    bookWords = finite(totals?.bookWords);
  // At least five minutes of measured reading before anything changes.
  if (seconds < 300 || words < 500) return POPULATION_PACE;
  const overall = shrink(words, seconds, POPULATION_WPM);
  const useBook = bookSeconds >= 300 && bookWords >= 500;
  const wpm = Math.min(
    MAX_WPM,
    Math.max(MIN_WPM, useBook ? shrink(bookWords, bookSeconds, overall) : overall),
  );
  return {
    wordsPerMinute: Math.round(wpm),
    factor: Number((wpm / POPULATION_WPM).toFixed(4)),
    source: useBook ? "this_book" : "recent_reading",
    evidenceSeconds: Math.round(useBook ? bookSeconds : seconds),
  };
}

/** A reading-time estimate at this reader's pace. */
export function atReaderPace(duration: ReadingDuration, pace: ReaderPace): ReadingDuration {
  if (pace.factor === 1) return duration;
  const at = (s: number) => Number((s / pace.factor).toFixed(3));
  return {
    ...duration,
    estimatedSeconds: at(duration.estimatedSeconds),
    rangeSeconds: [
      at(duration.rangeSeconds[0]),
      duration.rangeSeconds[1] === null ? null : at(duration.rangeSeconds[1]),
    ],
    method: duration.method + "+reader_pace",
  };
}

type Db = {
  prepare(sql: string): {
    bind(...v: unknown[]): { first<T>(): Promise<T | null> };
  };
};
/** One indexed read of the reader's last 90 days of reading sessions. */
export async function loadReaderPace(db: Db, userId: string, productId: string, now = Date.now()) {
  const since = new Date(now - 90 * 86400_000).toISOString();
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(active_seconds),0) seconds, COALESCE(SUM(words_read),0) words,
        COALESCE(SUM(CASE WHEN book_id IN (?, COALESCE((SELECT source_external_id FROM products WHERE id=?),'')) THEN active_seconds END),0) bookSeconds,
        COALESCE(SUM(CASE WHEN book_id IN (?, COALESCE((SELECT source_external_id FROM products WHERE id=?),'')) THEN words_read END),0) bookWords
       FROM reading_sessions
       WHERE user_id=? AND started_at>=? AND mode='read' AND active_seconds>=60 AND words_read>0`,
    )
    .bind(productId, productId, productId, productId, userId, since)
    .first<PaceTotals>();
  return readerPace(row);
}
