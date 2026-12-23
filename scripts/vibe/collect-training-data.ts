/**
 * Rebuild the literary-vibe training set from PUBLIC endpoints only.
 *
 * Labels: the literary profiles Cove already paid for (book overviews and the
 * chapter analyses that exist). Text: the exact EPUB a reader receives, split by
 * the same extractor the analysis used, so each label is paired with the text
 * the model saw. No new model calls; no private data; reads only.
 *
 *   npx tsx scripts/vibe/collect-training-data.ts ids.txt chapter-ids.txt out.jsonl
 *
 * ids.txt: Gutenberg ids of analyzed books (comma or newline separated).
 * chapter-ids.txt: the subset that also has analyzed chapters.
 *
 * LABELS=labels.txt (optional): compact training targets exported from the
 * stored analyses (see scripts/vibe/README.md). Books listed there are labelled
 * from it, which also covers analyses the public endpoint hides as "pending"
 * after a catalog change; their text still comes from the public EPUB.
 */
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { extractLiterarySections } from "../../src/features/fore/literary-extract.server";

const ORIGIN = process.env.COVE_ORIGIN || "https://www.covereads.com";
const [idsFile, chapterIdsFile, outFile] = process.argv.slice(2);
if (!idsFile || !chapterIdsFile || !outFile) throw new Error("usage: ids chapter-ids out.jsonl");
const list = (file: string) =>
  readFileSync(file, "utf8")
    .split(/[\s,]+/)
    .filter((v) => /^\d+$/.test(v));
const ids = list(idsFile);
const labels = new Map(
  process.env.LABELS
    ? readFileSync(process.env.LABELS, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => [line.split("|")[0], line] as const)
    : [],
);
const chapterIds = new Set(list(chapterIdsFile));
const done = new Set(
  existsSync(outFile)
    ? readFileSync(outFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => String(JSON.parse(line).id))
    : [],
);

async function get(path: string, binary = false): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(ORIGIN + path, {
      headers: { "user-agent": "cove-vibe-training/1" },
      signal: AbortSignal.timeout(90_000),
    });
    if (response.ok) return binary ? new Uint8Array(await response.arrayBuffer()) : response.json();
    if (response.status === 404 || attempt >= 3) throw new Error(`${response.status} ${path}`);
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
  }
}

type Profile = Record<string, { value: unknown; confidence: number }>;
async function collect(id: string) {
  const product = "prd_gutenberg_" + id;
  const base = "/api/fore/books/" + product;
  const detail = (await get(base)) as Record<string, unknown>;
  const compact = labels.get(id);
  const literary = compact
    ? {
        status: "analyzed",
        profile: {} as Profile,
        coverage: { mode: compact.split("|")[1] === "1" ? "isolated_samples" : "legacy" },
      }
    : ((await get(base + "/literary-profile")) as {
        status: string;
        profile: Profile;
        coverage?: { mode?: string };
      });
  if (literary.status !== "analyzed" && literary.status !== "partial") return null;
  const epub = (await get(base + "/epub", true)) as Uint8Array;
  const { sections } = await extractLiterarySections(epub);
  if (!sections.length) return null;
  // Reproduce the evidence the paid analysis saw: early, middle and late
  // sections, 4,000 characters in the isolated lane, 2,200 in the legacy lane.
  const isolated = literary.coverage?.mode === "isolated_samples";
  const width = isolated ? 4000 : 2200;
  const excerpts = [...new Set([0, Math.floor(sections.length / 2), sections.length - 1])].map(
    (i) => ({
      id: sections[i].id,
      spine: sections[i].spineIndex,
      text: sections[i].text.slice(0, width),
    }),
  );
  const chapters: { id: string; spine: number; text: string; profile: Profile }[] = [];
  if (chapterIds.has(id)) {
    const reply = (await get(base + "/literary-profile/chapters")) as {
      chapters: { section_id: string; profile: Profile | null }[];
    };
    const text = new Map(sections.map((s) => [s.id, s]));
    for (const chapter of reply.chapters) {
      const section = text.get(chapter.section_id);
      if (chapter.profile && section)
        chapters.push({
          id: section.id,
          spine: section.spineIndex,
          text: section.text,
          profile: chapter.profile,
        });
    }
  }
  return {
    id,
    language: detail.languages,
    subjects: detail.subjects ?? [],
    bookshelves: detail.bookshelves ?? [],
    summaries: detail.summaries ?? [],
    lane: isolated ? "isolated_samples" : (literary.coverage?.mode ?? "legacy"),
    profile: literary.profile,
    ...(compact ? { compactTargets: compact } : {}),
    excerpts,
    chapters,
    sectionCount: sections.length,
  };
}

const queue = ids.filter((id) => !done.has(id));
let failures = 0;
const workers = Array.from({ length: Number(process.env.CONCURRENCY || 6) }, async () => {
  for (let id = queue.shift(); id; id = queue.shift()) {
    try {
      const row = await collect(id);
      if (row) appendFileSync(outFile, JSON.stringify(row) + "\n");
    } catch (error) {
      failures++;
      console.warn("skip", id, String(error).slice(0, 120));
    }
  }
});
await Promise.all(workers);
writeFileSync(outFile + ".summary.json", JSON.stringify({ requested: ids.length, failures }));
console.log("done", { requested: ids.length, failures });
