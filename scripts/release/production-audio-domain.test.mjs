import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  LEGACY_AUDIO_SOURCE_ID,
  activeLegacyAudioDb,
  partitionLegacyAudioDb,
} from "../../src/storefront-strangler/production-audio-domain.mjs";

function adapter(db) {
  function prepare(sql, args = []) {
    const statement = db.prepare(sql);
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => statement.get(...args) ?? null,
      all: async () => ({ results: statement.all(...args) }),
      run: async () => statement.run(...args),
    };
  }
  return {
    prepare,
    async batch(items) {
      db.exec("BEGIN");
      try {
        const rows = await Promise.all(items.map((item) => item.run()));
        db.exec("COMMIT");
        return rows;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
test("audio partition admits only the active copy and keeps same-domain batches atomic", async () => {
  const primary = new DatabaseSync(":memory:");
  const audio = new DatabaseSync(":memory:");
  primary.exec("CREATE TABLE fixture_business(id TEXT PRIMARY KEY)");
  audio.exec(readFileSync("infra/legacy-audio/0001_audio_domain.sql", "utf8"));
  audio
    .prepare("INSERT INTO cove_legacy_audio_migration VALUES(1,'candidate',?,1,'[]')")
    .run(LEGACY_AUDIO_SOURCE_ID);
  const pending = partitionLegacyAudioDb(adapter(primary), activeLegacyAudioDb(adapter(audio)));
  await assert.rejects(
    pending.prepare("SELECT * FROM audio_jobs").all(),
    /legacy_audio_cutover_not_active/,
  );
  audio.exec("UPDATE cove_legacy_audio_migration SET state='active'");
  const db = partitionLegacyAudioDb(adapter(primary), activeLegacyAudioDb(adapter(audio)));
  await db.prepare("INSERT INTO fixture_business VALUES('p')").run();
  const insert = (id) =>
    db
      .prepare(
        "INSERT INTO audio_jobs(id,kind,payload_json,status,next_attempt_at,updated_at) VALUES(?,'align','{}','queued','1','1')",
      )
      .bind(id);
  await db.batch([insert("one"), insert("two")]);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM audio_jobs").first()).n, 2);
  await assert.rejects(
    async () => db.batch([insert("three"), db.prepare("INSERT INTO fixture_business VALUES('q')")]),
    /legacy_audio_cross_domain_batch/,
  );
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM audio_jobs").first()).n, 2);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM fixture_business").first()).n, 1);
  assert.throws(() => db.prepare("SELECT * FROM audio_jobs JOIN fixture_business ON 1"));
  assert.equal((await db.prepare("SELECT 'audio_jobs' label").first()).label, "audio_jobs");
  await assert.rejects(db.batch([insert("three"), insert("one")]));
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM audio_jobs").first()).n, 2);
});
test("source fence prevents every legacy audio mutation after sealing", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("infra/legacy-audio/0001_audio_domain.sql", "utf8"));
  db.exec(readFileSync("infra/legacy-audio/0002_primary_write_seal.sql", "utf8"));
  db.exec(
    "INSERT INTO audio_jobs(id,kind,payload_json,next_attempt_at,updated_at) VALUES('j','align','{}','1','1')",
  );
  db.exec("UPDATE cove_legacy_audio_cutover SET state='sealed'");
  for (const sql of [
    "UPDATE audio_jobs SET status='done' WHERE id='j'",
    "DELETE FROM audio_jobs WHERE id='j'",
    "INSERT INTO audio_jobs(id,kind,payload_json,next_attempt_at,updated_at) VALUES('k','align','{}','1','1')",
  ])
    assert.throws(() => db.exec(sql), /legacy audio primary sealed/);
});
