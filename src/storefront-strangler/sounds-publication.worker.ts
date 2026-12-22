/* eslint-disable prettier/prettier -- Schema and safety gates are colocated for reviewer audit; normalize after canary. */
import {
  COVE_SOUNDS_STATIONS, stationRecordings, type CoveSoundsRecording,
} from "../features/fore/cove-sounds-stations";
import {
  SOUNDS_SCHEMA, soundsKey, validateSoundsSnapshot, type SoundsSnapshot,
} from "../features/fore/cove-sounds-snapshot.server";
import { canonicalReadonlyD1, type CanonicalReadService } from "../lib/canonical-readonly-d1.server";

type Statement = {
  bind(...args: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
};
type D1 = { prepare(sql: string): Statement };
type Bucket = { put(key: string, value: string, options: { httpMetadata: { contentType: string } }): Promise<unknown> };
type KV = { put(key: string, value: string, options: { expirationTtl: number }): Promise<unknown> };
type Env = {
  // Native production D1 must NEVER be attached to an advisory publisher.
  SOURCE_DB?: unknown;
  COVE_CANONICAL_READONLY_RPC?: string;
  COVE_CANONICAL_READONLY?: CanonicalReadService;
  SOUNDS_PRESENTATION: Bucket;
  SOUNDS_PRESENTATION_KV?: KV;
  COVE_SOUNDS_PUBLICATION_ENABLED: string;
  COVE_SOUNDS_MARKETS?: string;
};
const titleKey = (t: string) =>
  t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const parse = (raw: string, max: number) => {
  let x: unknown;
  try { x = JSON.parse(raw); } catch { return []; }
  return Array.isArray(x) ? x.filter((v): v is string => typeof v === "string" && v.length <= 100).slice(0, max) : [];
};
type Row = {
  id: string; title: string; composer: string; performer: string;
  period: string; instruments_json: string; moods_json: string; energy: number | null;
  has_vocals: number | null; attribution_text: string;
  source_page_url: string; license_statement: string; license_url: string;
  territories_json: string;
};
function present(row: Row): CoveSoundsRecording | null {
  if (!/^(?:cm_[0-9]{1,15}|ex_[0-9a-f-]{36})$/.test(row.id)) return null;
  if (!row.title || !row.composer || !row.performer || !row.license_url ||
      !row.attribution_text || !row.source_page_url) return null;
  return {
    id: row.id,
    title: row.title.slice(0, 300),
    composer: row.composer.slice(0, 300),
    performer: row.performer.slice(0, 300),
    period: row.period,
    instruments: parse(row.instruments_json, 20),
    moods: parse(row.moods_json, 20),
    energy: row.energy,
    hasVocals: row.has_vocals === null ? null : !!row.has_vocals,
    attribution: row.attribution_text,
    license: row.license_statement,
    licenseUrl: row.license_url,
    sourcePage: row.source_page_url,
    audioUrl: "/api/fore/soundtracks/recordings/" + row.id + "/audio",
  };
}
type BookRow = { id: string; title: string; author: string };
/** FTS5 query matching any of the exact title phrases. */
export function titleMatch(titles: string[]) {
  if (!titles.length || titles.some((t) => !t.trim() || t.length > 200))
    throw Error("Invalid Cove Sounds title seeds");
  return titles.map((t) => 'title:"' + t.replace(/"/g, '""') + '"').join(" OR ");
}
/** Every SELECT is an advisory producer hint. Authorization stays at serving time. */
export async function publishCoveSounds(env: Env, at = Date.now()) {
  if (env.COVE_SOUNDS_PUBLICATION_ENABLED !== "1") throw Error("sounds_publication_disabled");
  if (!env.SOUNDS_PRESENTATION || env.SOURCE_DB ||
      env.COVE_CANONICAL_READONLY_RPC !== "1" ||
      typeof env.COVE_CANONICAL_READONLY?.query !== "function")
    throw Error("sounds_publication_readonly_binding_required");
  // Cloudflare provider enforces D1 Read and each result must come from
  // primary. This request-local facade has no D1 Write, raw or exec path.
  const source = canonicalReadonlyD1(env.COVE_CANONICAL_READONLY) as unknown as D1;
  const markets = (env.COVE_SOUNDS_MARKETS || "US").split(",").map((x) => x.trim());
  if (!markets.length || markets.length > 8 || new Set(markets).size !== markets.length ||
      markets.some((x) => !/^[A-Z]{2}$/.test(x))) throw Error("Invalid bounded sounds markets");
  const titles = [...new Set(COVE_SOUNDS_STATIONS.flatMap((s) => s.books.map((b) => b.title)))];
  const publication: { territory: string; stations: number; recordings: number; candidates: number }[] = [];
  for (const territory of markets) {
    const market = await source.prepare(
      "SELECT default_currency currency FROM storefront_markets WHERE country_code=? AND market_status='active'",
    ).bind(territory).all<{ currency: string }>();
    if (market.results.length !== 1 || !/^[A-Z]{3}$/.test(market.results[0].currency))
      throw Error("Cove Sounds market unavailable: " + territory);
    // Shared primary D1 enforces a rolling ten-second resource budget.
    // Three simultaneous candidate scans can exhaust it during live catalog
    // traffic, so run the rights-advisory producer queries one at a time.
    const commons = await
      source.prepare(
        `SELECT id,title,composer,performer,period,instruments_json,moods_json,energy,
           has_vocals,attribution_text,source_page_url,license_statement,license_url,
           allowed_territories_json territories_json
         FROM soundtrack_recordings
         WHERE status='ready' AND quality_status='passed'
           AND storage_key IS NOT NULL AND source_snapshot_key IS NOT NULL
         ORDER BY title,id LIMIT 300`,
      ).all<Row>();
    const external = await source.prepare(
        `SELECT id,title,composer,performer,period,instruments_json,moods_json,energy,
           has_vocals,attribution_text,source_page_url,license_statement,license_url,territories_json
         FROM soundtrack_external_recordings
         WHERE status='ready' AND storage_key IS NOT NULL ORDER BY title,id LIMIT 300`,
      ).all<Row>();
    // Title phrases go through the full-text index, then the exact title,
    // status and author rules below. Without it every run scanned all
    // ~82k products (164k rows, up to 7 s cold) and hit the 8 s read timeout.
    const editions = await source.prepare(
        `WITH hits AS (SELECT product_id FROM catalog_search_fts
           WHERE catalog_search_fts MATCH ? LIMIT 5000)
         SELECT p.id, e.title,
           COALESCE((SELECT group_concat(c.name,' ') FROM edition_contributors ec
             JOIN contributors c ON c.id=ec.contributor_id
             WHERE ec.edition_id=e.id AND ec.role='author'),'') author
         FROM hits h JOIN products p ON p.id=h.product_id
         JOIN editions e ON e.id=p.edition_id
         WHERE p.storefront_status='active' AND p.source_name<>'upload'
           AND e.release_status IN ('available','preorder')
           AND lower(e.title) IN (SELECT lower(value) FROM json_each(?))
         ORDER BY p.id LIMIT 160`,
      ).bind(titleMatch(titles), JSON.stringify(titles)).all<BookRow>();
    const recordings = [...commons.results, ...external.results]
      .filter((row) => parse(row.territories_json, 100).some((x) => x === territory || (x === "*" && row.id.startsWith("cm_"))))
      .map(present).filter((row): row is CoveSoundsRecording => row !== null);
    let count = 0, candidates = 0;
    const validated: { key: string; json: string }[] = [];
    for (const station of COVE_SOUNDS_STATIONS) {
      const matched = station.books.flatMap((seed) => editions.results
        .filter((b) => titleKey(b.title) === titleKey(seed.title) &&
          titleKey(b.author).split(" ").includes(titleKey(seed.author).split(" ").at(-1) || ""))
        .slice(0, 2).map((b) => b.id));
      const document: SoundsSnapshot = {
        schema: SOUNDS_SCHEMA,
        territory,
        slug: station.slug,
        currency: market.results[0].currency,
        generatedAt: at,
        expiresAt: at + 75 * 60_000,
        recordings: stationRecordings(station, recordings),
        candidateProductIds: [...new Set(matched)].slice(0, 12),
      };
      validateSoundsSnapshot(document, territory, station.slug, at);
      const json = JSON.stringify(document);
      if (new TextEncoder().encode(json).byteLength > 96 * 1024)
        throw Error("Oversized Cove Sounds publication");
      validated.push({ key: soundsKey(territory, station.slug), json });
      count += document.recordings.length; candidates += document.candidateProductIds.length;
    }
    // New territories must not be activated as six empty discovery stations.
    // "Ready" here only describes advisory publication; playback and retail
    // still require live per-request canonical legal authorization.
    if (territory !== "US" && validated.some(({ json }) => {
      const station = JSON.parse(json) as SoundsSnapshot;
      return station.recordings.length === 0 || station.candidateProductIds.length === 0;
    })) {
      throw Error("Cove Sounds territory not publication-ready: " + territory);
    }
    // Each object is a complete, validated publication. Write durable private
    // R2 FIRST, then optional KV hot replica. A partial cron never grants rights.
    for (const { key, json } of validated) {
      await env.SOUNDS_PRESENTATION.put(key, json, {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
      });
      if (env.SOUNDS_PRESENTATION_KV)
        await env.SOUNDS_PRESENTATION_KV.put(key, json, { expirationTtl: 3600 });
    }
    publication.push({ territory, stations: validated.length, recordings: count, candidates });
  }
  return publication;
}
// Transient read failures: D1's rolling resource window, the read service's
// 8 s timeout on a cold cache, and upstream 429/5xx. Reads are idempotent.
const TRANSIENT =
  /D1_(?:ERROR|DB).*overloaded|D1 DB is overloaded|Too many resources consumed within a 10 second window|aborted due to timeout|Canonical read unavailable: HTTP (?:429|5[0-9]{2})|Network connection lost/i;
/** Retry only transient read failures (D1 overload, timeout, upstream 5xx).
 * This never retries legal, licensing, publishing or storage validation.
 * Every attempt recomputes the producer hints from fresh primary D1 reads;
 * playback and book purchases ALWAYS reauthorize independently. */
export async function withTransientD1PublicationRetry<T>(
  task: () => Promise<T>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  report: (retry: number) => void = () => {},
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await task(); }
    catch (error) {
      if (attempt === 2 ||
          !(error instanceof Error) ||
          !(TRANSIENT.test(error.message) || error.name === "TimeoutError"))
        throw error;
      report(attempt + 1);
      // Wait past D1's rolling 10s resource window; do not hammer primary.
      await sleep(12_000 + attempt * 3_000);
    }
  }
  throw Error("Unreachable sounds publication retry state");
}
export default {
  async fetch(): Promise<Response> { return new Response(null, { status: 404 }); },
  scheduled(_controller: unknown, env: Env, ctx: { waitUntil(work: Promise<unknown>): void }) {
    ctx.waitUntil(withTransientD1PublicationRetry(
      () => publishCoveSounds(env),
      undefined,
      (retry) => console.warn(JSON.stringify({ event: "sounds_publication_d1_throttled", retry })),
    ).then((publication) =>
      console.info(JSON.stringify({ event: "sounds_publication", publication })),
    ));
  },
};
