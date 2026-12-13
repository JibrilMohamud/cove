import { runCatalogShadow, sourceSql, projectCatalogRow } from "./catalog-metadata-shadow.mjs";
import { decodeShadowBook, PINNED_POPULAR_SQL } from "./catalog-shadow-reader.mjs";

export const SOURCE_ID = "4bd657ac-8789-403e-a28c-93aba8d0a989";
export const TARGET_ID = "55b6f6b1-472b-4697-a78d-6dadd1fe49bd";
export const REVISION_SQL =
  "SELECT epoch,revision FROM cove_catalog_shadow_revision WHERE singleton=1";
// A single primary snapshot contains the journal keys, current projections and
// deletion tombstones. Limit + 1 detects a batch that cannot safely publish.
export const DELTA_SQL = sourceSql
  .replace(
    "SELECT p.rowid source_rowid",
    "SELECT dirty.source_rowid dirty_rowid,CASE WHEN e.id IS NOT NULL AND d.product_id IS NOT NULL THEN p.rowid END source_rowid",
  )
  .replace(
    "FROM products p NOT INDEXED CROSS JOIN editions e ON e.id=p.edition_id CROSS JOIN catalog_search_documents d ON d.product_id=p.id",
    "FROM (SELECT source_rowid FROM cove_catalog_shadow_changes WHERE revision>? ORDER BY revision,source_rowid LIMIT 501) dirty LEFT JOIN products p ON p.rowid=dirty.source_rowid AND p.source_name='gutenberg' AND p.format='ebook' LEFT JOIN editions e ON e.id=p.edition_id LEFT JOIN catalog_search_documents d ON d.product_id=p.id",
  )
  .replace(
    "WHERE p.rowid>? AND p.source_name='gutenberg' AND p.format='ebook' ORDER BY p.rowid LIMIT ?",
    "ORDER BY dirty.source_rowid",
  );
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
export async function refreshCatalogShadow(
  request,
  { account, pages = 20, clock = Date.now, deltaEnabled = false },
) {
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
      // Retire only abandoned automatic generations, never the active or
      // candidate pointer or a manually verified comparison snapshot.
      const retired = await read(
        TARGET_ID,
        "SELECT generation FROM cove_catalog_shadow_progress WHERE generation LIKE 'sync-%' AND COALESCE(verified_at,created_at)<? AND generation NOT IN (SELECT active_generation FROM cove_catalog_shadow_control WHERE active_generation IS NOT NULL UNION SELECT candidate_generation FROM cove_catalog_shadow_control WHERE candidate_generation IS NOT NULL) ORDER BY created_at LIMIT 1",
        [clock() - 86_400_000],
      );
      if (retired) {
        const guard =
          "EXISTS(SELECT 1 FROM cove_catalog_shadow_control WHERE singleton=1 AND lease_token=? AND lease_until>? AND active_generation IS NOT ? AND candidate_generation IS NOT ?)";
        const args = [...lease(), retired.generation, retired.generation];
        await query(TARGET_ID, {
          batch: [
            {
              sql:
                "DELETE FROM cove_catalog_shadow_rows WHERE generation=? AND source_rowid IN (SELECT source_rowid FROM cove_catalog_shadow_rows WHERE generation=? ORDER BY source_rowid LIMIT 1000) AND " +
                guard,
              params: [retired.generation, retired.generation, ...args],
            },
            {
              sql:
                "DELETE FROM cove_catalog_shadow_progress WHERE generation=? AND NOT EXISTS(SELECT 1 FROM cove_catalog_shadow_rows WHERE generation=?) AND " +
                guard,
              params: [retired.generation, retired.generation, ...args],
            },
          ],
        });
      }
      return { state: "fresh", generation: row.active_generation, revision: before.value.revision };
    }
    // A detected source change immediately invalidates the previous pointer.
    await mutate("UPDATE cove_catalog_shadow_control SET checked_at=0");
    // Small, coalesced mutations need not trigger another 82k-row copy.
    // The current generation is unreadable until the atomic patch and its
    // verified revision are published together. Large bursts rebuild instead.
    if (
      deltaEnabled &&
      row.active_generation &&
      row.active_epoch === before.value.epoch &&
      Number.isSafeInteger(row.active_revision) &&
      row.active_revision < before.value.revision
    ) {
      const dirty = (await query(SOURCE_ID, { sql: DELTA_SQL, params: [row.active_revision] }))[0]
        .results;
      if (dirty.length <= 500) {
        const ids = dirty.map((x) => x.dirty_rowid);
        if (ids.some((id, i) => !Number.isSafeInteger(id) || id <= (ids[i - 1] || 0)))
          throw Error("catalog_shadow_delta_invalid_keys");
        const records = dirty
          .filter((x) => x.source_rowid !== null)
          .map((x) => {
            if (x.source_rowid !== x.dirty_rowid) throw Error("catalog_shadow_delta_invalid_row");
            return projectCatalogRow(x);
          });
        const after = await checked();
        if (
          after.value.epoch !== before.value.epoch ||
          after.value.revision !== before.value.revision
        )
          return { state: "source_changed" };
        const generation = row.active_generation;
        const guard =
          "EXISTS(SELECT 1 FROM cove_catalog_shadow_control WHERE singleton=1 AND active_generation=? AND active_revision=? AND lease_token=? AND lease_until>?)";
        const fence = [generation, row.active_revision, ...lease()];
        const batch = [
          {
            sql:
              "DELETE FROM cove_catalog_shadow_rows WHERE generation=? AND source_rowid IN (SELECT value FROM json_each(?)) AND " +
              guard,
            params: [generation, JSON.stringify(ids), ...fence],
          },
        ];
        // Individual JSON chunks are bounded below D1's value size limit.
        let chunk = [];
        const flush = () => {
          if (!chunk.length) return;
          batch.push({
            sql:
              "INSERT INTO cove_catalog_shadow_rows(generation,source_rowid,product_id,market,visible,title,language,popularity,external_id,payload) SELECT ?,json_extract(value,'$.source_rowid'),json_extract(value,'$.product_id'),json_extract(value,'$.market'),json_extract(value,'$.visible'),json_extract(value,'$.title'),json_extract(value,'$.language'),json_extract(value,'$.popularity'),json_extract(value,'$.external_id'),value FROM json_each(?) WHERE " +
              guard,
            params: [generation, JSON.stringify(chunk), ...fence],
          });
          chunk = [];
        };
        for (const record of records) {
          if (new TextEncoder().encode(JSON.stringify([...chunk, record])).length > 60_000) flush();
          if (new TextEncoder().encode(JSON.stringify([record])).length > 60_000)
            throw Error("catalog_shadow_delta_row_too_large");
          chunk.push(record);
        }
        flush();
        batch.push(
          {
            sql:
              "UPDATE cove_catalog_shadow_progress SET copied_rows=(SELECT COUNT(*) FROM cove_catalog_shadow_rows WHERE generation=?),verified_rows=(SELECT COUNT(*) FROM cove_catalog_shadow_rows WHERE generation=?),verified_at=? WHERE generation=? AND state='verified' AND " +
              guard,
            params: [generation, generation, after.at, generation, ...fence],
          },
          {
            sql:
              "UPDATE cove_catalog_shadow_control SET active_revision=?,checked_at=?,candidate_generation=NULL,candidate_epoch=NULL,candidate_revision=NULL WHERE singleton=1 AND " +
              guard,
            params: [after.value.revision, after.at, ...fence],
          },
        );
        const wrote = await query(TARGET_ID, { batch });
        if (wrote.at(-2).meta?.changes !== 1 || wrote.at(-1).meta?.changes !== 1)
          throw Error("catalog_shadow_delta_fence_lost");
        return { state: "patched", generation, revision: after.value.revision, rows: ids.length };
      }
    }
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
      // D1 may include trigger side effects in the INSERT change count.
      if (!(result[0].meta?.changes >= 1) || result[1].meta?.changes !== 1)
        throw Error("catalog_shadow_candidate_race");
      row = await status();
      if (row.candidate_generation !== generation || !same(row, "candidate", before.value))
        throw Error("catalog_shadow_candidate_race");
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
export function readFreshShadowPopular(db, market, page, limit, clock = Date.now) {
  return readPinnedShadowPopular(db, market, page, limit, clock, true);
}

// The caller of this private projection MUST compare the returned epoch and
// revision to the live primary before returning customer metadata. An old
// positive heartbeat is not current evidence, but does not invalidate a
// verified generation whose revision still matches the live source.
export function readRevisionShadowPopular(db, market, page, limit, clock = Date.now) {
  return readPinnedShadowPopular(db, market, page, limit, clock, false);
}

async function readPinnedShadowPopular(db, market, page, limit, clock, requireFreshHeartbeat) {
  const offset = (page - 1) * limit;
  if (
    !["US", "AU"].includes(market) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 60 ||
    offset >= 100_000
  )
    throw Error("shadow_invalid_request");
  // A single SQL snapshot pins the generation, proof, count and page. The
  // owner independently verifies the exact source revision after this read.
  const data = await db.prepare(PINNED_POPULAR_SQL).bind(market, market, limit, offset).all();
  const head = data.results?.[0];
  const age = clock() - Number(head?.checked_at);
  if (
    !head ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(head.generation || "") ||
    !/^[a-f0-9]{32}$/.test(head.source_epoch || "") ||
    !Number.isSafeInteger(head.source_revision) ||
    head.source_revision < 0 ||
    !Number.isSafeInteger(head.verified_at) ||
    head.verified_at <= 0 ||
    !Number.isSafeInteger(head.checked_at) ||
    head.checked_at <= 0 ||
    age < 0 ||
    (requireFreshHeartbeat && age > MAX_AGE_MS)
  )
    throw Error("catalog_shadow_stale");
  if (!Number.isSafeInteger(head.total) || head.total < 0)
    throw Error("shadow_invalid_receipt");
  const rows = data.results.filter((row) => row.payload !== null);
  if (rows.length !== Math.min(limit, Math.max(0, head.total - offset)))
    throw Error("shadow_invalid_receipt");
  return {
    generation: head.generation,
    verifiedAt: head.verified_at,
    count: head.total,
    next: offset + limit < head.total ? page + 1 : null,
    results: rows.map(({ payload }) => decodeShadowBook(payload, market)),
    sourceEpoch: head.source_epoch,
    sourceRevision: head.source_revision,
    checkedAt: head.checked_at,
  };
}
