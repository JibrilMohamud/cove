import { runCatalogShadow } from "./catalog-metadata-shadow.mjs";
import { readShadowPopular } from "./catalog-shadow-reader.mjs";

export const SOURCE_ID = "4bd657ac-8789-403e-a28c-93aba8d0a989";
export const TARGET_ID = "55b6f6b1-472b-4697-a78d-6dadd1fe49bd";
export const REVISION_SQL =
  "SELECT epoch,revision FROM cove_catalog_shadow_revision WHERE singleton=1";
export const MAX_AGE_MS = 120_000;
const LEASE_MS = 240_000;
const same = (row, prefix, v) =>
  row[prefix + "_epoch"] === v.epoch && row[prefix + "_revision"] === v.revision;

function checkRevision(v) {
  if (!v || !/^[a-f0-9]{32}$/.test(v.epoch) || !Number.isSafeInteger(v.revision) || v.revision < 0)
    throw Error("catalog_shadow_revision_invalid");
  return v;
}

/** Run one bounded, resumable publication tick. The source adapter must read
 * the live primary, not a replica; every relevant canonical change increments
 * the revision transactionally. Target batches must be atomic. Never use this
 * read model to grant access, and do not run a backfill during capacity tests. */
export async function refreshCatalogShadow(request, { account, pages = 20, clock = Date.now }) {
  if (!Number.isInteger(pages) || pages < 1 || pages > 20) throw Error("invalid_refresh_budget");
  const query = async (id, body) => {
    const x = await request({
      method: "POST",
      path: "/accounts/" + account + "/d1/database/" + id + "/query",
      body,
    });
    if (!x.success || !Array.isArray(x.result) || x.result.some((r) => r.success !== true))
      throw Error("catalog_shadow_refresh_query_failed");
    return x.result;
  };
  const read = async (id, sql, params = []) => (await query(id, { sql, params }))[0].results[0];
  const write = async (sql, params = []) =>
    (await query(TARGET_ID, { sql, params }))[0].meta?.changes;
  const token = crypto.randomUUID();
  const began = clock();
  if (
    (await write(
      "UPDATE cove_catalog_shadow_control SET lease_token=?,lease_until=? WHERE singleton=1 AND lease_until<=?",
      [token, began + LEASE_MS, began],
    )) !== 1
  )
    return { state: "busy" };
  const lease = () => [token, clock()];
  const status = () =>
    read(TARGET_ID, "SELECT * FROM cove_catalog_shadow_control WHERE singleton=1");
  const checked = async () => {
    const at = clock();
    return { at, value: checkRevision(await read(SOURCE_ID, REVISION_SQL)) };
  };
  const mutate = async (sql, args = []) => {
    if (
      (await write(sql + " WHERE singleton=1 AND lease_token=? AND lease_until>?", [
        ...args,
        ...lease(),
      ])) !== 1
    )
      throw Error("catalog_shadow_refresh_lease_lost");
  };
  try {
    const before = await checked();
    let row = await status();
    if (row.active_generation && same(row, "active", before.value)) {
      const proof = await read(
        TARGET_ID,
        "SELECT state,copied_rows,verified_rows,verified_at FROM cove_catalog_shadow_progress WHERE generation=?",
        [row.active_generation],
      );
      if (
        !proof ||
        proof.state !== "verified" ||
        proof.copied_rows !== proof.verified_rows ||
        proof.copied_rows <= 0
      )
        throw Error("catalog_shadow_active_proof_invalid");
      await mutate("UPDATE cove_catalog_shadow_control SET checked_at=?", [before.at]);
      return { state: "fresh", generation: row.active_generation, revision: before.value.revision };
    }
    // A detected source change immediately invalidates the previous pointer.
    await mutate("UPDATE cove_catalog_shadow_control SET checked_at=0");
    if (!row.candidate_generation || !same(row, "candidate", before.value)) {
      const generation = "sync-" + crypto.randomUUID();
      const params = [generation, before.value.epoch, before.value.revision, ...lease()];
      const result = await query(TARGET_ID, {
        batch: [
          {
            sql: "INSERT INTO cove_catalog_shadow_progress(generation,state,created_at) SELECT ?,'building',? WHERE EXISTS(SELECT 1 FROM cove_catalog_shadow_control WHERE singleton=1 AND lease_token=? AND lease_until>?)",
            params: [generation, clock(), ...lease()],
          },
          {
            sql: "UPDATE cove_catalog_shadow_control SET candidate_generation=?,candidate_epoch=?,candidate_revision=? WHERE singleton=1 AND lease_token=? AND lease_until>?",
            params,
          },
        ],
      });
      if (result.some((x) => x.meta?.changes !== 1)) throw Error("catalog_shadow_candidate_race");
      row = await status();
    }
    const generation = row.candidate_generation;
    const progress = await read(
      TARGET_ID,
      "SELECT state FROM cove_catalog_shadow_progress WHERE generation=?",
      [generation],
    );
    if (!progress || !["building", "copied", "verified"].includes(progress.state))
      throw Error("catalog_shadow_candidate_missing");
    const result =
      progress.state === "verified"
        ? {
            state: await read(
              TARGET_ID,
              "SELECT * FROM cove_catalog_shadow_progress WHERE generation=?",
              [generation],
            ),
          }
        : await runCatalogShadow(request, {
            account,
            source: SOURCE_ID,
            target: TARGET_ID,
            generation,
            pages,
            mode: progress.state === "building" ? "copy" : "verify",
          });
    const after = await checked();
    if (
      after.value.epoch !== before.value.epoch ||
      after.value.revision !== before.value.revision
    ) {
      await mutate(
        "UPDATE cove_catalog_shadow_control SET checked_at=0,candidate_generation=NULL,candidate_epoch=NULL,candidate_revision=NULL",
      );
      return { state: "source_changed" };
    }
    if (result.state.state !== "verified")
      return { state: result.state.state, generation, revision: after.value.revision };
    if (
      !Number.isSafeInteger(result.state.copied_rows) ||
      result.state.copied_rows <= 0 ||
      result.state.copied_rows !== result.state.verified_rows ||
      !Number.isSafeInteger(result.state.verified_at)
    )
      throw Error("catalog_shadow_candidate_not_verified");
    await mutate(
      "UPDATE cove_catalog_shadow_control SET active_generation=candidate_generation,active_epoch=candidate_epoch,active_revision=candidate_revision,checked_at=?,candidate_generation=NULL,candidate_epoch=NULL,candidate_revision=NULL",
      [after.at],
    );
    return {
      state: "published",
      generation,
      revision: after.value.revision,
      rows: result.state.copied_rows,
    };
  } catch (error) {
    // An unreachable source must never manufacture a fresh heartbeat.
    // Do not erase another invocation's pointer if our lease expired.
    await write(
      "UPDATE cove_catalog_shadow_control SET checked_at=0 WHERE singleton=1 AND lease_token=? AND lease_until>?",
      lease(),
    );
    throw error;
  } finally {
    await write(
      "UPDATE cove_catalog_shadow_control SET lease_token=NULL,lease_until=0 WHERE singleton=1 AND lease_token=?",
      [token],
    );
  }
}

/** Private non-authorizing diagnostic reader. An explicit legacy generation,
 * timestamp alone, expired heartbeat or changed pointer is insufficient. */
export async function readFreshShadowPopular(db, market, page, limit, clock = Date.now) {
  const head = () =>
    db
      .prepare(
        "SELECT active_generation,active_epoch,active_revision,checked_at FROM cove_catalog_shadow_control WHERE singleton=1",
      )
      .bind()
      .first();
  const validate = (row) => {
    const age = clock() - Number(row?.checked_at);
    if (
      !row?.active_generation ||
      !/^[a-f0-9]{32}$/.test(row.active_epoch) ||
      !Number.isSafeInteger(row.active_revision) ||
      row.active_revision < 0 ||
      !Number.isSafeInteger(row.checked_at) ||
      row.checked_at <= 0 ||
      age < 0 ||
      age > MAX_AGE_MS
    )
      throw Error("catalog_shadow_stale");
  };
  const before = await head();
  validate(before);
  const result = await readShadowPopular(db, before.active_generation, market, page, limit);
  const after = await head();
  validate(after);
  if (
    after.active_generation !== before.active_generation ||
    after.active_epoch !== before.active_epoch ||
    after.active_revision !== before.active_revision
  )
    throw Error("catalog_shadow_pointer_changed");
  return { ...result, sourceRevision: after.active_revision, checkedAt: after.checked_at };
}
