import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  LEGACY_AUDIO_DB_ID,
  partitionReaderState,
  READER_STATE_DB_ID,
  eraseReaderState,
  LEGACY_AUDIO_SOURCE_ID,
  eraseIsolatedLegacyAudioPlayback,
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
  db.exec(readFileSync("infra/legacy-audio/0003_playback.sql", "utf8"));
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

test("new audiobook playback retains its FK and erasure fences delayed writes", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  raw.exec(readFileSync("infra/legacy-audio/0001_audio_domain.sql", "utf8"));
  raw.exec(readFileSync("infra/legacy-audio/0003_playback.sql", "utf8"));
  raw
    .prepare("INSERT INTO cove_legacy_audio_migration VALUES(1,'active',?,1,'[]')")
    .run(LEGACY_AUDIO_SOURCE_ID);
  raw.exec(
    "INSERT INTO audio_editions(id,gutenberg_id,title,authors_json,language,narration,source_url,rights,tracks_json,updated_at) VALUES('pg-1','1','Book','[]','en','human','https://www.gutenberg.org/ebooks/1','Public domain in the USA.','[]','1')",
  );
  const audio = adapter(raw);
  const env = {
    COVE_LEGACY_AUDIO_ENABLED: "1",
    COVE_LEGACY_AUDIO_DB_ID: LEGACY_AUDIO_DB_ID,
    LEGACY_AUDIO_DB: audio,
  };
  const primary = new DatabaseSync(":memory:");
  primary.exec("CREATE TABLE fixture_business(id TEXT PRIMARY KEY)");
  const db = partitionLegacyAudioDb(adapter(primary), activeLegacyAudioDb(audio));
  const insert = (user, edition) =>
    db
      .prepare(
        "INSERT INTO playback(user_id,edition_id,track_id,seconds,updated_at) VALUES(?,?,'track',15,'1')",
      )
      .bind(user, edition)
      .run();
  await assert.rejects(insert("u", "unknown"), /FOREIGN KEY/);
  await insert("u", "pg-1");
  await insert("v", "pg-1");
  await eraseIsolatedLegacyAudioPlayback(env, "u");
  await eraseIsolatedLegacyAudioPlayback(env, "u");
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM playback").first()).n, 1);
  await assert.rejects(insert("u", "pg-1"), /audio playback account erased/);
  assert.equal((await db.prepare("SELECT user_id FROM playback").first()).user_id, "v");
});

test("isolated reader sync preserves cursor, refuses mixed commits and fences late updates", async () => {
  const source = new DatabaseSync(":memory:"),
    target = new DatabaseSync(":memory:");
  const schema = readFileSync("infra/reader-state/0001_target.sql", "utf8");
  source.exec(schema);
  target.exec(schema);
  source.exec(readFileSync("infra/reader-state/0002_source.sql", "utf8"));
  source.exec(
    "CREATE TABLE fixture_business(id TEXT PRIMARY KEY); INSERT INTO fixture_business VALUES('a')",
  );
  const db = partitionReaderState(adapter(source), adapter(target));
  const env = { READER_STATE_DB: adapter(target), COVE_READER_STATE_DB_ID: READER_STATE_DB_ID };
  await assert.rejects(db.prepare("SELECT * FROM sync_clients").all(), /cutover_not_active/);
  source.exec("UPDATE cove_reader_source SET state='sealed'");
  assert.throws(
    () => source.exec("INSERT INTO reader_settings VALUES('u','key','1',1,NULL,'now')"),
    /transferred/,
  );
  target.exec("UPDATE cove_reader_cutover SET state='active', verified_at=1");
  const routed = partitionReaderState(adapter(source), adapter(target));
  const insert = (user) =>
    routed.prepare("INSERT INTO reader_settings VALUES(?,'theme','1',1,NULL,'now')").bind(user);
  assert.throws(
    () => routed.batch([insert("u"), routed.prepare("DELETE FROM fixture_business")]),
    /cross_domain_batch/,
  );
  assert.equal((await routed.prepare("SELECT id FROM fixture_business").first()).id, "a");
  await routed.batch([insert("u"), insert("v")]);
  const append = () =>
    routed
      .prepare(
        "INSERT INTO sync_mutations(user_id,entity_type,entity_id,version,operation,payload_json,content_sha256,occurred_at) VALUES('u','reading_position','b',1,'upsert','{}','hash','now')",
      )
      .run();
  await append();
  assert.equal((await routed.prepare("SELECT sequence FROM sync_mutations").first()).sequence, 1);
  await eraseReaderState(env, "u");
  await eraseReaderState(env, "u");
  await assert.rejects(append(), /erased reader/);
  assert.equal((await routed.prepare("SELECT user_id FROM reader_settings").first()).user_id, "v");
  assert.equal((await routed.prepare("SELECT count(*) n FROM sync_mutations").first()).n, 0);
});
