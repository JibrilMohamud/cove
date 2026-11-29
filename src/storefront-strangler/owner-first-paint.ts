import type { CatalogDB } from "../features/fore/catalog-model.server";
import type { CoveEnv } from "../features/fore/api.server";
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
 * Every statement opens its own first-primary session and verifies the native
 * D1 primary receipt. Accidental cache/telemetry writes fail before prepare. */
export function ownerFirstPaintReadDb(primary: NativeDb): CatalogDB {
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
      const result = await primary
        .withSession("first-primary")
        .prepare(sql)
        .bind(...values)
        .all<T>();
      const receipt = result as typeof result & {
        success?: boolean;
        meta?: { served_by_primary?: boolean; changes?: number };
      };
      if (
        receipt.success !== true ||
        receipt.meta?.served_by_primary !== true ||
        (receipt.meta.changes !== undefined && receipt.meta.changes !== 0)
      )
        throw Error("owner_first_paint_primary_unverified");
      return result;
    };
    return Object.freeze({
      bind: (...next: unknown[]) => prepared(sql, next),
      all,
      first: async <T>() => (await all<T>()).results[0] ?? null,
      run: async () => {
        throw Error("owner_first_paint_write_denied");
      },
    });
  };
  return Object.freeze({
    prepare: (sql: string) => prepared(sql),
    batch: async () => {
      throw Error("owner_first_paint_batch_denied");
    },
  });
}
export async function readOwnerFirstPaint(env: OwnerFirstPaintEnv, raw: unknown) {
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
  // Reuse the exact current market, taxonomy, source/contract/DRM rights,
  // offer and public DTO implementation. The owner independently admits the
  // rate limit; there is no positive grant, snapshot or legal flag change.
  const result = await serveLeanAnonymousBootstrap(request, {
    DB: ownerFirstPaintReadDb(env.PRIMARY_DB),
    FORE_ENVIRONMENT: "production",
    FORE_DEFAULT_TERRITORY: "US",
    COVE_STOREFRONT_READ_LIMITER: env.COVE_STOREFRONT_READ_LIMITER,
  } as CoveEnv);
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
    timing: result.headers.get("server-timing") || "",
  };
}
