import type { CoveEnv } from "./api.server";

// Resolve the audiobook references in the audio domain, then read only this user's sessions.
export async function readingJourneySessions(
  db: CoveEnv["DB"],
  userId: string,
  started: string,
  finished: string,
  refs: string[],
) {
  const audio = await db
    .prepare(
      "SELECT id FROM audio_editions WHERE book_id IN (SELECT value FROM json_each(?)) OR CAST(gutenberg_id AS TEXT) IN (SELECT value FROM json_each(?))",
    )
    .bind(JSON.stringify(refs), JSON.stringify(refs))
    .all<{ id: string }>();
  const bookIds = [...new Set([...refs, ...audio.results.map((row) => row.id)])];
  return (
    await db
      .prepare(
        "SELECT mode,started_at,active_seconds FROM reading_sessions WHERE user_id=? AND started_at>=? AND started_at<=? AND book_id IN (SELECT value FROM json_each(?)) ORDER BY started_at",
      )
      .bind(userId, started, finished, JSON.stringify(bookIds))
      .all<{ mode: string; started_at: string; active_seconds: number }>()
  ).results;
}
