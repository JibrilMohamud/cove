import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  drainReaderProjection,
  readerProjection,
} from "../src/storefront-strangler/reader-projection.mjs";
const file = (n) => readFileSync("infra/reader-state/" + n, "utf8");
function adapter(db) {
  function prepare(sql, args = []) {
    const s = db.prepare(sql);
    return {
      bind: (...a) => prepare(sql, a),
      async first() {
        return s.get(...args) || null;
      },
      async all() {
        return this.execute();
      },
      async run() {
        return this.execute();
      },
      execute() {
        return { results: s.all(...args) };
      },
    };
  }
  return {
    prepare,
    async batch(items) {
      db.exec("BEGIN");
      try {
        const v = items.map((x) => x.execute());
        db.exec("COMMIT");
        return v;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
test("reader transactions, backfill, stale fallback, crash, concurrent replay, erase and source epoch", async () => {
  const p = new DatabaseSync(":memory:"),
    s = new DatabaseSync(":memory:");
  for (const n of readdirSync("drizzle")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    p.exec(readFileSync("drizzle/" + n, "utf8"));
  const insert =
    "INSERT INTO book_metrics(user_id,book_id,word_count,language,method,updated_at) VALUES('u','b',12,'en','test','now')";
  p.exec(insert);
  p.exec(file("0005_projection_source.sql"));
  s.exec(
    file("0001_target.sql") + file("0003_activity_target.sql") + file("0006_projection_target.sql"),
  );
  s.exec(
    "UPDATE cove_reader_cutover SET state='active',verified_at=1;UPDATE cove_reader_activity_cutover SET state='active',verified_at=1",
  );
  const epoch = p.prepare("SELECT epoch FROM cove_reader_revision").get().epoch;
  s.prepare("INSERT INTO cove_reader_projection VALUES(1,?,0,'candidate')").run(epoch);
  const a = adapter(p),
    b = adapter(s),
    db = readerProjection(a, b);
  const read = () => db.prepare("SELECT * FROM book_metrics WHERE user_id=?").bind("u").first();
  const count = () => p.prepare("SELECT count(*) n FROM cove_reader_outbox").get().n;
  p.exec("BEGIN;UPDATE book_metrics SET word_count=1;ROLLBACK");
  assert.equal(count(), 1);
  assert.equal(await drainReaderProjection(a, b), 1);
  assert.deepEqual(
    s.prepare("SELECT * FROM reader_book_metrics").all(),
    p.prepare("SELECT * FROM book_metrics").all(),
  );
  s.exec("UPDATE reader_book_metrics SET word_count=13");
  assert.equal((await read()).word_count, 12);
  s.exec("UPDATE cove_reader_projection SET state='active'");
  assert.equal((await read()).word_count, 13);
  p.exec("UPDATE book_metrics SET word_count=14");
  assert.equal((await read()).word_count, 14);
  const broken = {
    ...a,
    prepare: (sql) => {
      if (sql.startsWith("DELETE")) throw Error("lost ack");
      return a.prepare(sql);
    },
  };
  await assert.rejects(drainReaderProjection(broken, b), /lost ack/);
  assert.equal(count(), 1);
  assert.equal(await drainReaderProjection(a, b), 0);
  assert.equal(count(), 0);
  p.exec("UPDATE book_metrics SET word_count=15;".repeat(26));
  await Promise.all([drainReaderProjection(a, b), drainReaderProjection(a, b)]);
  assert.equal(count(), 2);
  await drainReaderProjection(a, b);
  assert.equal(count(), 0);
  p.exec("DELETE FROM book_metrics");
  await drainReaderProjection(a, b);
  assert.equal(await read(), null);
  p.exec(insert);
  await drainReaderProjection(a, b);
  p.exec("UPDATE book_metrics SET word_count=19");
  s.exec("INSERT INTO cove_reader_erased VALUES('u','now')");
  await drainReaderProjection(a, b);
  assert.equal(s.prepare("SELECT count(*) n FROM reader_book_metrics").get().n, 0);
  s.exec("UPDATE cove_reader_projection SET epoch='wrong'");
  await assert.rejects(drainReaderProjection(a, b), /epoch/);
});
