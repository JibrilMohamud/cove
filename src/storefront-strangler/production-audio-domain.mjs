// The application supplies source-controlled SQL, never caller SQL. Route
// legacy audio tables as one physical domain. A mixed SQL statement fails on
// the isolated schema; a mixed batch is denied BEFORE either DB executes.
export const LEGACY_AUDIO_DB_ID = "5010a8f5-2e84-4691-89e0-5af6cb8825a6";
export const LEGACY_AUDIO_SOURCE_ID = "4bd657ac-8789-403e-a28c-93aba8d0a989";
const tables =
  /\b(?:audio_editions|audio_jobs|audio_timing|audio_media_checks|audio_compute_budgets|playback|cove_audio_playback_erased_users)\b/i;
function audioStatement(sql) {
  const code = sql.replace(/'(?:''|[^'])*'|--[^\n]*|\/\*[\s\S]*?\*\//g, " ");
  return tables.test(code);
}
export function partitionLegacyAudioDb(primary, audio) {
  const statements = new WeakMap();
  function wrap(db, stmt) {
    const out = Object.freeze({
      bind: (...args) => wrap(db, stmt.bind(...args)),
      first: (...args) => stmt.first(...args),
      all: (...args) => stmt.all(...args),
      run: (...args) => stmt.run(...args),
    });
    statements.set(out, { db, stmt });
    return out;
  }
  return Object.freeze({
    prepare(sql) {
      const db = audioStatement(sql) ? audio : primary;
      return wrap(db, db.prepare(sql));
    },
    batch(items) {
      if (!Array.isArray(items) || !items.length) throw Error("legacy_audio_empty_batch");
      const rows = items.map((item) => statements.get(item));
      if (rows.some((row) => !row || row.db !== rows[0]?.db))
        throw Error("legacy_audio_cross_domain_batch");
      return rows[0].db.batch(rows.map((row) => row.stmt));
    },
    ...(typeof primary.withSession === "function" && typeof audio.withSession === "function"
      ? {
          withSession(mode) {
            return partitionLegacyAudioDb(primary.withSession(mode), audio.withSession(mode));
          },
        }
      : {}),
  });
}
// A candidate DB cannot be used merely because a binding exists. Each
// request-created facade confirms the independently activated receipt.
export function activeLegacyAudioDb(db) {
  let admitted;
  const ready = () =>
    (admitted ||= db
      .prepare(
        "SELECT source_id,verified_at FROM cove_legacy_audio_migration WHERE singleton=1 AND state='active'",
      )
      .first()
      .then((row) => {
        if (row?.source_id !== LEGACY_AUDIO_SOURCE_ID || !(row.verified_at > 0))
          throw Error("legacy_audio_cutover_not_active");
      }));
  const issued = new WeakMap();
  const wrap = (stmt) => {
    const out = Object.freeze({
      bind: (...args) => wrap(stmt.bind(...args)),
      first: async (...args) => {
        await ready();
        return stmt.first(...args);
      },
      all: async (...args) => {
        await ready();
        return stmt.all(...args);
      },
      run: async (...args) => {
        await ready();
        return stmt.run(...args);
      },
    });
    issued.set(out, stmt);
    return out;
  };
  return Object.freeze({
    prepare(sql) {
      if (!audioStatement(sql)) throw Error("legacy_audio_statement_denied");
      return wrap(db.prepare(sql));
    },
    async batch(items) {
      if (!Array.isArray(items) || !items.length || items.some((item) => !issued.has(item)))
        throw Error("legacy_audio_foreign_batch");
      await ready();
      return db.batch(items.map((item) => issued.get(item)));
    },
    ...(typeof db.withSession === "function"
      ? { withSession: (mode) => activeLegacyAudioDb(db.withSession(mode)) }
      : {}),
  });
}
export function legacyAudioOwnerDb(env) {
  if (env.COVE_LEGACY_AUDIO_ENABLED === "1") {
    if (env.COVE_LEGACY_AUDIO_DB_ID !== LEGACY_AUDIO_DB_ID || !env.LEGACY_AUDIO_DB)
      throw Error("legacy_audio_binding_missing");
    return activeLegacyAudioDb(env.LEGACY_AUDIO_DB);
  }
  if (!env.PRIMARY_DB) throw Error("legacy_audio_primary_missing");
  return env.PRIMARY_DB;
}

/** Called only after the existing private owner has denied account access.
 * Retry is safe and no primary erasure acknowledgement precedes this batch.
 */
export async function eraseIsolatedLegacyAudioPlayback(env, userId) {
  if (env.COVE_LEGACY_AUDIO_ENABLED !== "1") return;
  if (typeof userId !== "string" || !userId || userId.length > 160)
    throw Error("legacy_audio_erasure_user_invalid");
  const db = legacyAudioOwnerDb(env);
  await db.batch([
    db
      .prepare(
        "INSERT INTO cove_audio_playback_erased_users(user_id,erased_at) VALUES(?,?) ON CONFLICT(user_id) DO NOTHING",
      )
      .bind(userId, new Date().toISOString()),
    db.prepare("DELETE FROM playback WHERE user_id=?").bind(userId),
  ]);
  const remaining = await db
    .prepare("SELECT 1 FROM playback WHERE user_id=? LIMIT 1")
    .bind(userId)
    .first();
  if (remaining) throw Error("legacy_audio_erasure_unconfirmed");
}
