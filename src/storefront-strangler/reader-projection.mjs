const keys = Object.freeze({
  reading_states: "product_id",
  reading_progress_events: "id",
  completion_events: "id",
  text_bookmarks: "id",
  wishlist_items: "product_id",
  wishlist_events: "id",
  reading_journeys: "id",
  annotations: "id",
  definitions: "id",
  book_metrics: "book_id",
  biosync_positions: "book_id",
});
const cursor =
  "SELECT epoch,rev,state FROM cove_reader_projection WHERE singleton=1 AND EXISTS(SELECT 1 FROM cove_reader_activity_cutover WHERE singleton=1 AND state='active' AND verified_at>0 AND source_id='4bd657ac-8789-403e-a28c-93aba8d0a989') AND EXISTS(SELECT 1 FROM cove_reader_cutover WHERE singleton=1 AND state='active' AND verified_at>0)";
const revision = "SELECT epoch,rev FROM cove_reader_revision WHERE singleton=1";
const guard =
  "EXISTS(SELECT 1 FROM cove_reader_projection WHERE singleton=1 AND epoch=? AND rev=?)";

// Only the elected owner's scheduled invocation drains. Two invocations can race:
// every target write and the cursor CAS share one transaction. A lost source
// acknowledgement is recovered from the committed cursor on the next tick.
export async function drainReaderProjection(source, target) {
  const [head, start] = await Promise.all([
    source.prepare(revision).first(),
    target.prepare(cursor).first(),
  ]);
  if (!head || !start || head.epoch !== start.epoch || start.rev > head.rev)
    throw Error("reader_projection_epoch");
  const { epoch, rev } = start;
  const events = (
    await source
      .prepare("SELECT seq,kind,user_id,entity FROM cove_reader_outbox ORDER BY seq LIMIT 24")
      .all()
  ).results;
  if (!events.length && head.rev === rev) return 0;
  if (events.length && events[0].seq <= rev) {
    await source
      .prepare(
        "DELETE FROM cove_reader_outbox WHERE seq<=? AND EXISTS(SELECT 1 FROM cove_reader_revision WHERE epoch=?)",
      )
      .bind(rev, epoch)
      .run();
    return 0;
  }
  if (!events.length) {
    const current = await target.prepare(cursor).first();
    if (current?.epoch === epoch && current.rev >= head.rev) return 0;
    throw Error("reader_projection_gap");
  }
  if (events.some((item, index) => item.seq !== rev + index + 1)) {
    const current = await target.prepare(cursor).first();
    if (current?.epoch === epoch && current.rev > rev) return 0;
    throw Error("reader_projection_gap");
  }
  // Read current values only. A superseding commit advances the primary
  // revision, so no intermediate copy is eligible to serve reads.
  const rows = await source.batch(
    events.map(({ kind, user_id, entity }) => {
      if (!Object.hasOwn(keys, kind)) throw Error("reader_projection_kind");
      return source
        .prepare("SELECT * FROM " + kind + " WHERE user_id=? AND " + keys[kind] + "=?")
        .bind(user_id, entity);
    }),
  );
  const writes = [];
  for (const [i, { kind, user_id, entity }] of events.entries()) {
    const row = rows[i].results[0];
    const table = "reader_" + kind;
    writes.push(
      target
        .prepare("DELETE FROM " + table + " WHERE user_id=? AND " + keys[kind] + "=? AND " + guard)
        .bind(user_id, entity, epoch, rev),
    );
    if (row) {
      const columns = Object.keys(row);
      if (columns.some((c) => !/^\w+$/.test(c))) throw Error("reader_projection_column");
      const values = Object.values(row);
      writes.push(
        target
          .prepare(
            "INSERT INTO " +
              table +
              "(" +
              columns.join(",") +
              ") SELECT " +
              values.map(() => "?").join(",") +
              " WHERE " +
              guard +
              " AND NOT EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=?)",
          )
          .bind(...values, epoch, rev, user_id),
      );
    }
  }
  const end = events.at(-1).seq;
  writes.push(
    target
      .prepare(
        "UPDATE cove_reader_projection SET rev=? WHERE singleton=1 AND epoch=? AND rev=? RETURNING rev",
      )
      .bind(end, epoch, rev),
  );
  const result = await target.batch(writes);
  if (result.at(-1).results[0]?.rev !== end) return 0;
  await source
    .prepare(
      "DELETE FROM cove_reader_outbox WHERE seq<=? AND EXISTS(SELECT 1 FROM cove_reader_revision WHERE epoch=?)",
    )
    .bind(end, epoch)
    .run();
  return events.length;
}

// Only single-user, single-table SELECTs qualify. Joins, authorization,
// sessions, writes and explicit transaction batches keep their native owner.
function projectedSql(sql) {
  const match =
    /^\s*SELECT\s+([\w*,. ()]+?)\s+FROM\s+(\w+)\s+WHERE\s+user_id\s*=\s*\?(?=\s|$)/i.exec(sql);
  if (
    !match ||
    !Object.hasOwn(keys, match[2]) ||
    /\b(select|join|union|intersect|except|or|from|returning|rowid)\b|;|--|\/\*/i.test(
      match[1] + sql.slice(match[0].length),
    )
  )
    return null;
  return sql.replace(/\bFROM\s+/i, "FROM reader_");
}
export function readerProjection(primary, target) {
  const originals = new WeakMap();
  function wrap(stmt, sql, args) {
    async function read(method, params) {
      if (typeof args[0] === "string" && !params.length) {
        try {
          const [source, [receipt, data]] = await Promise.all([
            primary.prepare(revision).first(),
            target.batch([target.prepare(cursor), target.prepare(sql).bind(...args)]),
          ]);
          const current = receipt.results[0];
          if (
            source &&
            current?.state === "active" &&
            current.epoch === source.epoch &&
            current.rev === source.rev
          )
            return method === "first" ? (data.results[0] ?? null) : data;
        } catch {
          console.warn("reader_projection_unavailable");
        }
      }
      return stmt[method](...params);
    }
    const proxy = {
      bind: (...v) => wrap(stmt.bind(...v), sql, v),
      first: (...p) => read("first", p),
      all: (...p) => read("all", p),
      run: (...p) => stmt.run(...p),
    };
    originals.set(proxy, stmt);
    return proxy;
  }
  return {
    prepare(sql) {
      const stmt = primary.prepare(sql),
        mapped = projectedSql(sql);
      return mapped ? wrap(stmt, mapped, []) : stmt;
    },
    batch(items) {
      return primary.batch(items.map((x) => originals.get(x) ?? x));
    },
    ...(typeof primary.withSession === "function"
      ? { withSession: (mode) => primary.withSession(mode) }
      : {}),
  };
}
