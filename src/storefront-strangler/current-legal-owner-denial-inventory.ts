import type { CatalogDB } from "../features/fore/catalog-model.server";
import type { BaselineStorage } from "./current-legal-owner-capture";
import {
  baselineClock,
  baselineDigest,
  baselineExact,
  hashLegalBaseline,
  sealCurrentLegalBaseline,
} from "./current-legal-owner-baseline";

// A blanket denial does not need to resolve positive rights for every channel.
// Capture every product, including inactive and unrecognized formats. Unknown
// and future products/scopes are denied by the same persisted default.
// This inventory can NEVER be used by the signed positive publication path.
type Capture = {
  id: string;
  cursor: string;
  page_index: number;
  product_count: number;
  rolling_sha: string;
  started_ms: number;
  state: string;
  owner_epoch: number;
  withdrawal_sequence: number;
};
const receipt = (x: Capture) => ({
  captureId: x.id,
  nextIndex: x.page_index,
  productCount: x.product_count,
  inventorySha256: x.rolling_sha,
  complete: x.state === "sealed",
  authorizing: false,
  defaultVerdict: "deny",
});
export async function handleDenialInventory(
  route: string,
  raw: unknown,
  db: CatalogDB,
  storage: BaselineStorage,
  primaryId: string,
  nowMs: number,
) {
  const sql = storage.sql;
  sql.exec(
    "CREATE TABLE IF NOT EXISTS cove_denial_inventory(id TEXT PRIMARY KEY,cursor TEXT NOT NULL,page_index INTEGER NOT NULL,product_count INTEGER NOT NULL,rolling_sha TEXT NOT NULL,started_ms INTEGER NOT NULL,state TEXT NOT NULL,owner_epoch INTEGER NOT NULL,withdrawal_sequence INTEGER NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS cove_denial_inventory_pages(capture_id TEXT NOT NULL,page_index INTEGER NOT NULL,page_sha TEXT NOT NULL,last_id TEXT NOT NULL,row_count INTEGER NOT NULL,PRIMARY KEY(capture_id,page_index)) WITHOUT ROWID",
  );
  const get = (id: string) => {
    if (!baselineDigest(id)) throw Error("denial_capture_id");
    const x = sql.exec<Capture>("SELECT * FROM cove_denial_inventory WHERE id=?", id).toArray()[0];
    if (!x) throw Error("denial_capture_missing");
    return x;
  };
  if (route === "quarantine-capture") {
    if (
      !baselineExact(raw, "challenge") ||
      !baselineDigest((raw as { challenge: string }).challenge)
    )
      throw Error("denial_challenge");
    const clock = baselineClock(sql);
    const id = await hashLegalBaseline({
      kind: "blanket-denial",
      primaryId,
      challenge: (raw as { challenge: string }).challenge,
      ...clock,
    });
    const seed = await hashLegalBaseline({
      schema: "cove.blanket-denial-inventory.v1",
      primaryId,
      defaultVerdict: "deny",
    });
    return storage.transactionSync(() => {
      sql.exec(
        "INSERT OR IGNORE INTO cove_denial_inventory VALUES(?,'',0,0,?,?,'pending',?,?)",
        id,
        seed,
        nowMs,
        clock.ownerEpoch,
        clock.withdrawalSequence,
      );
      return receipt(get(id));
    });
  }
  if (route === "quarantine-capture-next") {
    if (!baselineExact(raw, "captureId|index")) throw Error("denial_page_input");
    const { captureId, index } = raw as { captureId: string; index: number };
    const x = get(captureId);
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index > x.page_index ||
      nowMs < x.started_ms ||
      nowMs - x.started_ms > 86400000
    )
      throw Error("denial_page_index_or_age");
    if (index < x.page_index) {
      const page = sql
        .exec(
          "SELECT page_sha,last_id,row_count FROM cove_denial_inventory_pages WHERE capture_id=? AND page_index=?",
          captureId,
          index,
        )
        .toArray()[0];
      if (!page) throw Error("denial_replay_missing");
      return { ...receipt(x), page, replayed: true };
    }
    if (x.state === "sealed") return receipt(x);
    const result = await db
      .prepare(
        "SELECT id,edition_id,format,storefront_status,source_name,source_external_id FROM products WHERE id>? ORDER BY id LIMIT 512",
      )
      .bind(x.cursor)
      .all<{ id: string }>();
    const rows = result.results;
    if (
      !Array.isArray(rows) ||
      rows.some((r, i) => typeof r.id !== "string" || r.id <= (i ? rows[i - 1].id : x.cursor))
    )
      throw Error("denial_product_page");
    const digest = await hashLegalBaseline({ prior: x.rolling_sha, index, rows });
    return storage.transactionSync(() => {
      const current = get(captureId),
        clock = baselineClock(sql);
      if (
        current.page_index !== x.page_index ||
        current.state !== x.state ||
        current.cursor !== x.cursor ||
        clock.ownerEpoch !== x.owner_epoch ||
        clock.withdrawalSequence !== x.withdrawal_sequence
      )
        throw Error("denial_capture_changed");
      if (x.product_count + rows.length > 1000000) throw Error("denial_catalog_bound");
      if (!rows.length) {
        if (!x.product_count) throw Error("denial_catalog_empty");
        sql.exec("UPDATE cove_denial_inventory SET state='sealed' WHERE id=?", captureId);
      } else {
        sql.exec(
          "INSERT INTO cove_denial_inventory_pages VALUES(?,?,?,?,?)",
          captureId,
          index,
          digest,
          rows.at(-1)!.id,
          rows.length,
        );
        sql.exec(
          "UPDATE cove_denial_inventory SET cursor=?,page_index=page_index+1,product_count=product_count+?,rolling_sha=? WHERE id=?",
          rows.at(-1)!.id,
          rows.length,
          digest,
          captureId,
        );
      }
      return receipt(get(captureId));
    });
  }
  if (route === "quarantine-publish") {
    if (!baselineExact(raw, "captureId")) throw Error("denial_publish_input");
    const x = get((raw as { captureId: string }).captureId),
      clock = baselineClock(sql);
    if (
      x.state !== "sealed" ||
      !x.product_count ||
      nowMs < x.started_ms ||
      nowMs - x.started_ms > 86400000 ||
      clock.ownerEpoch !== x.owner_epoch ||
      clock.withdrawalSequence !== x.withdrawal_sequence
    )
      throw Error("denial_publish_capture");
    const header = {
      schema: "cove.owner-current-baseline.v1",
      primaryId,
      generation: clock.nextGeneration,
      ownerEpoch: clock.ownerEpoch,
      withdrawalSequence: clock.withdrawalSequence,
      inventorySha256: x.rolling_sha,
      productCount: x.product_count,
      scopeCount: 0,
      batchSha256: [],
      observedAtMs: nowMs,
      validUntilMs: nowMs + 900000,
      defaultVerdict: "deny",
    };
    const envelope = { kind: "owner-denial-only", header },
      digest = await hashLegalBaseline(envelope);
    return storage.transactionSync(() => {
      const current = baselineClock(sql);
      if (JSON.stringify(current) !== JSON.stringify(clock)) throw Error("denial_publish_clock");
      sql.exec(
        "INSERT INTO cove_baseline_generations VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending')",
        header.generation,
        clock.ownerEpoch,
        clock.withdrawalSequence,
        x.rolling_sha,
        x.product_count,
        0,
        nowMs,
        header.validUntilMs,
        JSON.stringify(header),
        digest,
        JSON.stringify(envelope),
      );
      return {
        ...sealCurrentLegalBaseline(sql, header.generation, nowMs),
        inventorySha256: x.rolling_sha,
        productCount: x.product_count,
        independentlyAuthorized: 0,
        quarantinedProducts: x.product_count,
        allUnknownScopesDenied: true,
        authorizing: false,
      };
    });
  }
  throw Error("denial_route_unknown");
}
