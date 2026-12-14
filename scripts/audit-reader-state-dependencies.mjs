import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const terms =
  /\b(?:reading_sessions|reading_goals|readingSessions|readingGoals|reading_states|reading_progress_events|completion_events|text_bookmarks|wishlist_items|wishlist_events|reading_journeys|annotations|definitions|book_metrics|biosync_positions)\b/g;

function scan(root) {
  const results = [];
  for (const item of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, item.name);
    if (item.isDirectory()) results.push(...scan(path));
    else if (/\.(?:ts|tsx|mjs|sql)$/.test(path)) {
      const lines = readFileSync(path, "utf8").split("\n");
      const hits = lines.flatMap((line, index) => {
        const names = [...new Set(line.match(terms) || [])];
        return names.length ? [{ line: index + 1, names }] : [];
      });
      if (hits.length) results.push({ path, hits });
    }
  }
  return results;
}

const evidence = [...scan("src"), ...scan("db"), ...scan("drizzle")];
console.log(
  JSON.stringify({
    schema: "cove.reader-state-dependency-inventory.v1",
    activityReferences: evidence
      .map(({ path, hits }) => ({
        path,
        hits: hits.filter(({ names }) =>
          names.some((name) =>
            /^(reading_sessions|reading_goals|readingSessions|readingGoals)$/.test(name),
          ),
        ),
      }))
      .filter(({ hits }) => hits.length),
    residualFiles: evidence.map(({ path, hits }) => ({ path, references: hits.length })),
    limitation:
      "Lexical inventory only; not a transaction, authorization, or physical cutover proof.",
  }),
);
