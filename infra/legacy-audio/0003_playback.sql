-- Keep the listening-position foreign key in the same physical database as
-- its parent. The user id is used only for authenticated playback and erasure.
CREATE TABLE playback (
  user_id TEXT NOT NULL,
  edition_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  seconds REAL NOT NULL,
  speed REAL NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,edition_id),
  FOREIGN KEY(edition_id) REFERENCES audio_editions(id) ON DELETE CASCADE
);
-- Minimal denial tombstone, not a customer profile. The legal owner disables
-- account access first, then atomically deletes positions and fences delayed
-- requests before it acknowledges the primary database erasure phase.
CREATE TABLE cove_audio_playback_erased_users (
  user_id TEXT PRIMARY KEY NOT NULL,
  erased_at TEXT NOT NULL
);
CREATE TRIGGER cove_audio_playback_erased_insert BEFORE INSERT ON playback
WHEN EXISTS(SELECT 1 FROM cove_audio_playback_erased_users WHERE user_id=NEW.user_id)
BEGIN
  SELECT RAISE(ABORT,'audio playback account erased');
END;
CREATE TRIGGER cove_audio_playback_erased_update BEFORE UPDATE ON playback
WHEN EXISTS(SELECT 1 FROM cove_audio_playback_erased_users WHERE user_id=NEW.user_id)
BEGIN
  SELECT RAISE(ABORT,'audio playback account erased');
END;
