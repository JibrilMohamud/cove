import type { CoveEnv } from "../features/fore/api.server";
import { PROFILE_POLICY } from "../features/fore/literary-profile";
import { seedLiteraryPreparationHandoff, type HandoffEnv } from "./literary-prepare-outbox.server";

type D1 = CoveEnv["DB"];

/**
 * Paid literary overviews run only for books readers actually open, unless an
 * operator sets cove_runtime_config literary_demand_only='0'. A missing key
 * means demand-only.
 */
export async function literaryDemandOnly(db: D1) {
  const row = await db
    .prepare("SELECT value FROM cove_runtime_config WHERE key='literary_demand_only'")
    .first<{ value: string }>();
  return row?.value !== "0";
}

/** Storefront only: one conditional upsert per book per UTC day, no reader identity. */
export async function recordLiteraryDemand(db: D1, productId: string, editionId: string) {
  if (!/^[\w:-]{1,150}$/.test(productId) || !/^[\w:-]{1,150}$/.test(editionId)) return;
  const now = new Date().toISOString();
  try {
    await db
      .prepare(
        "INSERT INTO literary_demand(product_id,edition_id,first_requested_at,last_requested_day)" +
          " VALUES(?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET" +
          " request_days=request_days+1,last_requested_day=excluded.last_requested_day," +
          "edition_id=excluded.edition_id" +
          " WHERE literary_demand.last_requested_day<excluded.last_requested_day",
      )
      .bind(productId, editionId, now, now.slice(0, 10))
      .run();
  } catch {
    // Before migration 0096 nothing is recorded, so nothing is analyzed.
  }
}

export type DemandedBook = { product_id: string; edition_id: string; first_requested_at: string };

/**
 * The next demanded book that still has only a provisional profile, in
 * first-requested order. The cursor lives in the isolated database; at the end
 * it wraps, so books waiting for preparation are revisited.
 */
export async function nextDemandedBook(
  primary: D1,
  isolated: D1,
  frontier: 1 | 2,
  minimumDays: number,
): Promise<DemandedBook | null> {
  const cursor = await isolated
    .prepare("SELECT after_requested_at,after_product_id FROM literary_demand_frontier WHERE id=?")
    .bind(frontier)
    .first<{ after_requested_at: string; after_product_id: string }>();
  if (!cursor) throw Error("literary_demand_frontier_not_migrated");
  const book = await primary
    .prepare(
      "SELECT d.product_id,d.edition_id,d.first_requested_at FROM literary_demand d" +
        " JOIN literary_profiles lp ON lp.product_id=d.product_id" +
        " AND lp.status='provisional' AND lp.policy_version=?" +
        " WHERE d.request_days>=?" +
        " AND (d.first_requested_at>? OR (d.first_requested_at=? AND d.product_id>?))" +
        " ORDER BY d.first_requested_at,d.product_id LIMIT 1",
    )
    .bind(
      PROFILE_POLICY,
      minimumDays,
      cursor.after_requested_at,
      cursor.after_requested_at,
      cursor.after_product_id,
    )
    .first<DemandedBook>();
  await isolated
    .prepare(
      "UPDATE literary_demand_frontier SET after_requested_at=?,after_product_id=? WHERE id=?",
    )
    .bind(book?.first_requested_at ?? "", book?.product_id ?? "", frontier)
    .run();
  return book;
}

export async function demandMinimumDays(db: D1) {
  const row = await db
    .prepare("SELECT value FROM cove_runtime_config WHERE key='literary_demand_min_days'")
    .first<{ value: string }>();
  const n = Number(row?.value ?? 1);
  return Number.isSafeInteger(n) ? Math.max(1, Math.min(30, n)) : 1;
}

/**
 * Workers AI price, in neurons per million tokens, for each model the overview
 * pipeline may call. A model missing here cannot be run: its cost is unknown.
 * Source: Cloudflare Workers AI pricing (USD 0.011 per 1,000 neurons).
 */
export const LITERARY_MODEL_NEURONS: Record<string, { input: number; output: number }> = {
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { input: 26668, output: 204805 },
};
/** Stays inside the 10,000 neurons/day free allocation. */
export const LITERARY_NEURON_HARD_CAP = 9000;
// Conservative: English prose is ~4 characters per token, JSON closer to 3.
const tokensFor = (characters: number) => Math.ceil(Math.max(0, characters) / 3);

export function literaryNeurons(
  model: string,
  input: { characters?: number; tokens?: number | null },
  output: { characters?: number; tokens?: number | null },
) {
  const rate = LITERARY_MODEL_NEURONS[model];
  if (!rate) throw Error("literary_model_price_unknown");
  const inTokens = input.tokens ?? tokensFor(input.characters ?? 0);
  const outTokens = output.tokens ?? tokensFor(output.characters ?? 0);
  return Number(((inTokens * rate.input + outTokens * rate.output) / 1e6).toFixed(3));
}

export async function dailyNeuronCap(primary: D1) {
  const row = await primary
    .prepare("SELECT value FROM cove_runtime_config WHERE key='literary_daily_neurons'")
    .first<{ value: string }>();
  const n = Number(row?.value ?? LITERARY_NEURON_HARD_CAP);
  return Number.isFinite(n) ? Math.max(0, Math.min(LITERARY_NEURON_HARD_CAP, n)) : 0;
}

/** Atomic reserve; null when the day's cap would be exceeded. Throws if not migrated. */
export async function reserveLiteraryNeurons(
  ledger: D1,
  day: string,
  neurons: number,
  cap: number,
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(neurons >= 0) || !(cap >= 0))
    throw Error("invalid_literary_neuron_reservation");
  return ledger
    .prepare(
      "INSERT INTO literary_neuron_budget(day,reserved_neurons,calls) SELECT ?,?,1 WHERE ?<=?" +
        " ON CONFLICT(day) DO UPDATE SET reserved_neurons=reserved_neurons+excluded.reserved_neurons," +
        "calls=calls+1 WHERE reserved_neurons+excluded.reserved_neurons<=?" +
        " RETURNING reserved_neurons",
    )
    .bind(day, neurons, neurons, cap, cap)
    .first<{ reserved_neurons: number }>();
}

/** Returns the unused part of a reservation; never below zero. */
export async function refundLiteraryNeurons(ledger: D1, day: string, neurons: number) {
  if (!(neurons > 0)) return;
  await ledger
    .prepare(
      "UPDATE literary_neuron_budget SET reserved_neurons=MAX(0,reserved_neurons-?) WHERE day=?",
    )
    .bind(neurons, day)
    .run();
}

/**
 * Handoff role: give the next demanded book prepared evidence if it has none.
 * The outbox write re-checks rights and is idempotent per source version.
 */
export async function seedDemandedLiteraryPreparation(
  env: HandoffEnv,
  seed: typeof seedLiteraryPreparationHandoff = seedLiteraryPreparationHandoff,
) {
  if (!env.CONTENT_DB || env.CONTENT_DB === env.DB) throw Error("literary_demand_not_isolated");
  let book;
  try {
    book = await nextDemandedBook(env.DB, env.CONTENT_DB, 2, await demandMinimumDays(env.DB));
  } catch (err) {
    if (/no such table|not_migrated/.test(String(err))) return { skipped: "demand_not_migrated" };
    throw err;
  }
  if (!book) return { skipped: "no_demanded_books" };
  const prepared = await env.CONTENT_DB.prepare(
    "SELECT 1 FROM literary_prepare_jobs WHERE product_id=? AND edition_id=?" +
      " AND status IN ('queued','running','done') LIMIT 1",
  )
    .bind(book.product_id, book.edition_id)
    .first();
  if (prepared) return { skipped: "already_prepared", productId: book.product_id };
  return seed(env, book.product_id, book.edition_id, "isolated");
}
