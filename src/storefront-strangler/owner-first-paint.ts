import { withRequestFirstPaintReadBatch } from "../features/fore/storefront-request-read-batch";
import type { CatalogDB } from "../features/fore/catalog-model.server";
import type { CoveEnv } from "../features/fore/api.server";
import { logD1Receipt } from "./d1-resource-receipt";
import { bootstrapFailureKind } from "./failure";
import { serveLeanAnonymousBootstrap } from "../features/fore/storefront-anonymous-bootstrap.server";

export const OWNER_FIRST_PAINT_PRIMARY = "4bd657ac-8789-403e-a28c-93aba8d0a989";
export const OWNER_FIRST_PAINT_SCHEMA = "cove.owner-first-paint.v1";
export type OwnerFirstPaintInput = {
  nonce: string;
  country: string;
  language: string;
  ip: string;
};
type NativeDb = CatalogDB & { withSession(mode: "first-primary"): CatalogDB };
export type OwnerFirstPaintEnv = {
  PRIMARY_DB?: NativeDb;
  COVE_RIGHTS_OWNER_PRIMARY_ID?: string;
  COVE_PRODUCTION_STOREFRONT_READ_ENABLED?: string;
  COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT?: string;
  FORE_ENVIRONMENT?: string;
  COVE_STOREFRONT_READ_LIMITER?: CoveEnv["COVE_STOREFRONT_READ_LIMITER"];
};
export function checkedOwnerFirstPaintInput(raw: unknown): OwnerFirstPaintInput {
  const x = raw as OwnerFirstPaintInput;
  if (
    !x ||
    typeof x !== "object" ||
    Array.isArray(x) ||
    Object.keys(x).sort().join("|") !== "country|ip|language|nonce" ||
    typeof x.nonce !== "string" ||
    !/^[a-f0-9]{32}$/.test(x.nonce) ||
    typeof x.country !== "string" ||
    !/^[A-Z]{2}$/.test(x.country) ||
    x.country === "XX" ||
    typeof x.language !== "string" ||
    x.language.length > 512 ||
    !/^[A-Za-z0-9,;=*. _-]*$/.test(x.language) ||
    typeof x.ip !== "string" ||
    x.ip.length > 64 ||
    !/^[a-f0-9:.]{3,64}$/i.test(x.ip)
  )
    throw Error("owner_first_paint_input_denied");
  return x;
}
/** This facade is private to the closed, source-controlled bootstrap. No
 * caller-supplied SQL, D1 handle, account identity or generic query RPC exists.
 * Each request batches its two initial reads in one first-primary session.
 * Later fallback statements open fresh first-primary sessions. Verify every native
 * D1 primary receipt. Accidental cache/telemetry writes fail before prepare. */
export type OwnerReadMetrics = {
  calls: number;
  statements: number;
  bindingMs: number;
  sqlMs: number;
  rowsRead?: number;
  rowsWritten?: number;
};
export function ownerFirstPaintReadDb(
  primary: NativeDb,
  metrics?: OwnerReadMetrics,
  groupInitialReads = true,
  workload: "first-paint" | "localization" | "homepage-authority" = "first-paint",
  correlation?: string,
): CatalogDB {
  // One physical primary attempt per binding call. Never hedge/retry the
  // same serial database, especially while it is shedding work.
  const trace = /^[a-f0-9]{32}$/.test(correlation || "") ? correlation : undefined;
  const descriptions = new WeakMap<object, { sql: string; values: unknown[] }>();
  const verify = (result: unknown) => {
    const receipt = result as {
      success?: boolean;
      results?: unknown[];
      meta?: {
        served_by_primary?: boolean;
        changes?: number;
        rows_read?: number;
        rows_written?: number;
        served_by_region?: string;
        duration?: number;
        timings?: { sql_duration_ms?: number };
      };
    };
    if (
      receipt?.success !== true ||
      !Array.isArray(receipt.results) ||
      receipt.meta?.served_by_primary !== true ||
      (receipt.meta.changes !== undefined && receipt.meta.changes !== 0) ||
      (receipt.meta.rows_written !== undefined && receipt.meta.rows_written !== 0)
    )
      throw Error("owner_first_paint_primary_unverified");
    const sqlMs = receipt.meta.timings?.sql_duration_ms ?? receipt.meta.duration;
    if (metrics && typeof sqlMs === "number" && Number.isFinite(sqlMs) && sqlMs >= 0)
      metrics.sqlMs += sqlMs;
    if (metrics) {
      if (typeof receipt.meta.rows_read === "number")
        metrics.rowsRead = (metrics.rowsRead || 0) + receipt.meta.rows_read;
      if (typeof receipt.meta.rows_written === "number")
        metrics.rowsWritten = (metrics.rowsWritten || 0) + receipt.meta.rows_written;
    }
  };
  const measure = async <T>(queries: string[], run: () => Promise<T>) => {
    const began = performance.now();
    if (metrics) {
      metrics.calls++;
      metrics.statements += queries.length;
    }
    let outcome = "ok";
    let receipts: unknown[] = [];
    try {
      const result = await run();
      receipts = Array.isArray(result) ? result : [result];
      if (receipts.length !== queries.length) throw Error("owner_first_paint_batch_incomplete");
      receipts.forEach(verify);
      return result;
    } catch (error) {
      outcome = bootstrapFailureKind(error);
      if (error instanceof Error && error.message === "owner_first_paint_primary_unverified")
        outcome = "primary-unverified";
      if (error instanceof Error && error.message === "owner_first_paint_batch_incomplete")
        outcome = "batch-incomplete";
      throw error;
    } finally {
      const bindingMs = performance.now() - began;
      if (metrics) metrics.bindingMs += bindingMs;
      await logD1Receipt(
        { binding: "PRIMARY_DB", workload, trace },
        queries,
        receipts,
        bindingMs,
        outcome,
        queries.length === 1 ? "read" : "batch",
      );
    }
  };
  const prepared = (sql: string, values: unknown[] = []) => {
    if (
      typeof sql !== "string" ||
      sql.length > 32_768 ||
      !/^\s*(SELECT|WITH)\b/i.test(sql) ||
      sql.includes(String.fromCharCode(0)) ||
      /;|--|\/\*/.test(sql) ||
      /\b(?:INSERT|UPDATE|DELETE|UPSERT|CREATE|ALTER|DROP|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|ANALYZE|TRIGGER|LOAD_EXTENSION)\b/i.test(
        sql,
      )
    )
      throw Error("owner_first_paint_source_write_denied");
    const all = async <T>() => {
      const result = await measure([sql], () =>
        primary
          .withSession("first-primary")
          .prepare(sql)
          .bind(...values)
          .all<T>(),
      );
      return result;
    };
    // Internal methods stay configurable for the request-owned batch proxy.
    // This object never crosses the private intent boundary.
    const statement = {
      bind: (...next: unknown[]) => prepared(sql, next),
      all,
      first: async <T>() => (await all<T>()).results[0] ?? null,
      run: async () => {
        throw Error("owner_first_paint_write_denied");
      },
    };
    descriptions.set(statement, { sql, values });
    return statement;
  };
  const batch = async (statements: object[]) => {
    if (!Array.isArray(statements) || statements.length < 1 || statements.length > 16)
      throw Error("owner_first_paint_batch_bound");
    const queries = statements.map((statement) => {
      const description = descriptions.get(statement);
      if (!description) throw Error("owner_first_paint_foreign_statement");
      return description;
    });
    const execute = async () => {
      // Each attempt obtains an independent first-primary session. The only
      // replayable inputs are the exact source-admitted read statements.
      const session = primary.withSession("first-primary");
      return session.batch(queries.map(({ sql, values }) => session.prepare(sql).bind(...values)));
    };
    const results = await measure(
      queries.map(({ sql }) => sql),
      execute,
    );
    if (!Array.isArray(results)) throw Error("owner_first_paint_batch_incomplete");
    return results;
  };
  const base = { prepare: (sql: string) => prepared(sql), batch };
  const grouped = groupInitialReads ? withRequestFirstPaintReadBatch(base, batch) : base;
  return Object.freeze({
    prepare: (sql: string) => grouped.prepare(sql),
    // Cookie-based localization has a second, explicit read batch. Admit only
    // statements prepared by this request's read-only facade, with the same
    // primary/zero-change receipts as automatic first-paint batching.
    batch,
  });
}
export async function readOwnerFirstPaint(
  env: OwnerFirstPaintEnv,
  raw: unknown,
  includeUiMessages = true,
) {
  const input = checkedOwnerFirstPaintInput(raw);
  if (
    env.COVE_PRODUCTION_STOREFRONT_READ_ENABLED !== "1" ||
    env.FORE_ENVIRONMENT !== "production" ||
    env.COVE_RIGHTS_OWNER_PRIMARY_ID !== OWNER_FIRST_PAINT_PRIMARY ||
    typeof env.PRIMARY_DB?.withSession !== "function" ||
    typeof env.COVE_STOREFRONT_READ_LIMITER?.limit !== "function"
  )
    throw Error("owner_first_paint_not_enrolled");
  const request = new Request("https://owner.internal/api/fore/storefront/bootstrap", {
    headers: {
      "x-cove-client-country": input.country,
      "cf-connecting-ip": input.ip,
      "accept-language": input.language,
    },
  });
  if (
    (env as OwnerFirstPaintEnv & { COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED?: string })
      .COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED === "1"
  ) {
    const { productionRecoveryFirstPaint } = await import("./production-recovery-first-paint");
    const result = await productionRecoveryFirstPaint(request, env, includeUiMessages, input.nonce);
    return {
      schema: OWNER_FIRST_PAINT_SCHEMA,
      nonce: input.nonce,
      country: input.country,
      primaryId: OWNER_FIRST_PAINT_PRIMARY,
      body: JSON.stringify(result.bootstrap),
      timing: result.timing,
      metrics: result.metrics,
    };
  }
  // Reuse the exact current market, taxonomy, source/contract/DRM rights,
  // offer and public DTO implementation. The owner independently admits the
  // rate limit; there is no positive grant, snapshot or legal flag change.
  const metrics: OwnerReadMetrics = { calls: 0, statements: 0, bindingMs: 0, sqlMs: 0 };
  const result = await serveLeanAnonymousBootstrap(
    request,
    {
      DB: ownerFirstPaintReadDb(env.PRIMARY_DB, metrics, true, "first-paint", input.nonce),
      FORE_ENVIRONMENT: "production",
      FORE_DEFAULT_TERRITORY: "US",
      COVE_STOREFRONT_READ_LIMITER: env.COVE_STOREFRONT_READ_LIMITER,
    } as CoveEnv,
    undefined,
    undefined,
    includeUiMessages,
  );
  if (result.status !== 200) throw Error("owner_first_paint_unavailable");
  const body = await result.text();
  if (new TextEncoder().encode(body).byteLength > 1_048_576)
    throw Error("owner_first_paint_oversized");
  return {
    schema: OWNER_FIRST_PAINT_SCHEMA,
    nonce: input.nonce,
    country: input.country,
    primaryId: OWNER_FIRST_PAINT_PRIMARY,
    body,
    timing:
      (result.headers.get("server-timing") || "") +
      `, cove_owner_d1;dur=${metrics.bindingMs.toFixed(1)}, cove_owner_sql;dur=${metrics.sqlMs.toFixed(1)}, cove_owner_calls;dur=${metrics.calls}, cove_owner_statements;dur=${metrics.statements}`,
    metrics,
  };
}
