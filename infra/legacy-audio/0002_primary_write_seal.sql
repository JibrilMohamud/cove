-- Freeze old physical audio writes only after a verified copy is ready.
-- Administrative cutover must compare every row under this fence.
CREATE TABLE IF NOT EXISTS cove_legacy_audio_cutover (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  state TEXT NOT NULL CHECK(state IN ('primary','sealed')),
  target_id TEXT NOT NULL CHECK(target_id='5010a8f5-2e84-4691-89e0-5af6cb8825a6')
);
INSERT OR IGNORE INTO cove_legacy_audio_cutover VALUES(1,'primary','5010a8f5-2e84-4691-89e0-5af6cb8825a6');
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_editions_insert
BEFORE INSERT ON audio_editions
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_editions_update
BEFORE UPDATE ON audio_editions
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_editions_delete
BEFORE DELETE ON audio_editions
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_jobs_insert
BEFORE INSERT ON audio_jobs
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_jobs_update
BEFORE UPDATE ON audio_jobs
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_jobs_delete
BEFORE DELETE ON audio_jobs
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_timing_insert
BEFORE INSERT ON audio_timing
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_timing_update
BEFORE UPDATE ON audio_timing
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_timing_delete
BEFORE DELETE ON audio_timing
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_media_checks_insert
BEFORE INSERT ON audio_media_checks
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_media_checks_update
BEFORE UPDATE ON audio_media_checks
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_media_checks_delete
BEFORE DELETE ON audio_media_checks
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_compute_budgets_insert
BEFORE INSERT ON audio_compute_budgets
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_compute_budgets_update
BEFORE UPDATE ON audio_compute_budgets
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_audio_compute_budgets_delete
BEFORE DELETE ON audio_compute_budgets
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;

-- The source may still delete legacy positions during account erasure. No
-- new positions or updates can be written to the retired physical source.
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_playback_insert
BEFORE INSERT ON playback
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
CREATE TRIGGER IF NOT EXISTS cove_legacy_audio_seal_playback_update
BEFORE UPDATE ON playback
WHEN (SELECT state FROM cove_legacy_audio_cutover WHERE singleton=1)='sealed'
BEGIN
  SELECT RAISE(ABORT,'legacy audio primary sealed');
END;
