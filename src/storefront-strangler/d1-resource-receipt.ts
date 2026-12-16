import type { CatalogDB } from "../features/fore/catalog-model.server";
import { bootstrapFailureKind } from "./failure";

export type D1ReceiptScope = {
  binding: "PRIMARY_DB" | "READER_STATE_DB" | "LEGACY_AUDIO_DB" | "LITERARY_CONTENT_DB";
  workload: string;
  trace?: string;
};
const fingerprints = new Map<string, Promise<string>>();
function fingerprint(query: string) {
  let value = fingerprints.get(query);
  if (!value) {
    value = crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(query))
      .then((hash) =>
        Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(""),
      );
    if (fingerprints.size >= 256) fingerprints.delete(fingerprints.keys().next().value!);
    if (query.length <= 32768) fingerprints.set(query, value);
  }
  return value;
}
const number = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
export async function logD1Receipt(
  scope: D1ReceiptScope,
  queries: string[],
  receipts: unknown[],
  bindingMs: number,
  outcome: string,
  operation: string,
) {
  try {
    const statements = await Promise.all(
      queries.map(async (query, i) => {
        const meta = (receipts[i] as { meta?: Record<string, unknown> } | undefined)?.meta;
        return {
          fingerprint: await fingerprint(query),
          servedByPrimary:
            typeof meta?.served_by_primary === "boolean" ? meta.served_by_primary : null,
          region:
            typeof meta?.served_by_region === "string" && /^[A-Z]{2,8}$/.test(meta.served_by_region)
              ? meta.served_by_region
              : null,
          rowsRead: number(meta?.rows_read),
          rowsWritten: number(meta?.rows_written),
          sqlMs: number(
            (meta?.timings as { sql_duration_ms?: number } | undefined)?.sql_duration_ms ??
              meta?.duration,
          ),
        };
      }),
    );
    console.info(
      JSON.stringify({
        event: "cove_d1_receipt_v1",
        binding: scope.binding,
        workload: scope.workload,
        trace: /^[a-f0-9]{32}$/.test(scope.trace || "") ? scope.trace : undefined,
        operation,
        bindingMs,
        attempts: 1,
        hedgeAttempts: 0,
        outcome,
        statements,
      }),
    );
  } catch {
    /* Diagnostics cannot change the query result or error. */
  }
}

/** Wrap already-admitted physical statements only. Preserve execution method,
 * binding, return value, errors and batch atomicity. In particular first()
 * does not expose D1 meta: record null, never change it to an unbounded all().
 * No extra DB call, retries, query text or bound parameters in telemetry. */
export function observedD1(db: CatalogDB, scope: D1ReceiptScope): CatalogDB {
  type Statement = ReturnType<CatalogDB["prepare"]>;
  const issued = new WeakMap<Statement, { native: Statement; query: string }>();
  const measure = async <T>(
    queries: string[],
    operation: string,
    run: () => Promise<T>,
  ): Promise<T> => {
    const began = performance.now();
    let receipts: unknown[] = [],
      outcome = "ok";
    try {
      const result = await run();
      if (operation !== "first") {
        receipts = Array.isArray(result) ? result : [result];
        if (receipts.some((x) => (x as { success?: boolean } | null)?.success === false))
          outcome = "database";
      }
      return result;
    } catch (error) {
      outcome = bootstrapFailureKind(error);
      throw error;
    } finally {
      await logD1Receipt(scope, queries, receipts, performance.now() - began, outcome, operation);
    }
  };
  const wrap = (native: Statement, query: string): Statement => {
    const statement: Statement = {
      bind: (...args) => wrap(native.bind(...args), query),
      first: <T>() => measure([query], "first", () => native.first<T>()),
      all: <T>() => measure([query], "all", () => native.all<T>()),
      run: () => measure([query], "run", () => native.run()),
    };
    issued.set(statement, { native, query });
    return Object.freeze(statement);
  };
  const sessions = db as CatalogDB & {
    withSession?: (mode: "first-primary" | "first-unconstrained") => CatalogDB;
  };
  return Object.freeze({
    prepare: (query: string) => wrap(db.prepare(query), query),
    batch: (statements: Statement[]) => {
      const entries = statements.map((s) => {
        const x = issued.get(s);
        if (!x) throw Error("observed_d1_foreign_statement");
        return x;
      });
      return measure(
        entries.map((x) => x.query),
        "batch",
        () => db.batch(entries.map((x) => x.native)),
      );
    },
    ...(typeof sessions.withSession === "function"
      ? {
          withSession: (mode: "first-primary" | "first-unconstrained") =>
            observedD1(sessions.withSession!(mode), scope),
        }
      : {}),
  });
}
