-- Apply only to the existing isolated reader-state DB.
CREATE TABLE reading_goals(user_id TEXT NOT NULL,year INTEGER NOT NULL,books INTEGER NOT NULL,PRIMARY KEY(user_id,year));
CREATE TABLE reading_sessions(id TEXT NOT NULL,user_id TEXT NOT NULL,book_id TEXT NOT NULL,mode TEXT NOT NULL,started_at TEXT NOT NULL,ended_at TEXT NOT NULL,active_seconds INTEGER NOT NULL,words_read INTEGER DEFAULT 0 NOT NULL,PRIMARY KEY(user_id,id));
CREATE INDEX idx_sessions_user_date ON reading_sessions(user_id,started_at);
CREATE TABLE cove_reader_activity_cutover(singleton INTEGER PRIMARY KEY CHECK(singleton=1),source_id TEXT NOT NULL CHECK(source_id='4bd657ac-8789-403e-a28c-93aba8d0a989'),state TEXT NOT NULL CHECK(state IN ('candidate','active')),verified_at INTEGER);
INSERT INTO cove_reader_activity_cutover VALUES(1,'4bd657ac-8789-403e-a28c-93aba8d0a989','candidate',NULL);
CREATE TRIGGER cove_reader_activity_activate BEFORE UPDATE ON cove_reader_activity_cutover
WHEN OLD.state<>'candidate' OR NEW.state<>'active' OR NEW.verified_at IS NULL OR NEW.verified_at<=0
 OR EXISTS(SELECT 1 FROM reading_goals) OR EXISTS(SELECT 1 FROM reading_sessions)
BEGIN SELECT RAISE(ABORT,'activity empty cutover not proven'); END;
CREATE TRIGGER cove_reader_activity_reading_goals_insert BEFORE INSERT ON reading_goals
WHEN (SELECT state FROM cove_reader_activity_cutover WHERE singleton=1)<>'active'
 OR EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'activity not active or erased'); END;
CREATE TRIGGER cove_reader_activity_reading_goals_update BEFORE UPDATE ON reading_goals
WHEN (SELECT state FROM cove_reader_activity_cutover WHERE singleton=1)<>'active'
 OR EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'activity not active or erased'); END;
CREATE TRIGGER cove_reader_activity_reading_sessions_insert BEFORE INSERT ON reading_sessions
WHEN (SELECT state FROM cove_reader_activity_cutover WHERE singleton=1)<>'active'
 OR EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'activity not active or erased'); END;
CREATE TRIGGER cove_reader_activity_reading_sessions_update BEFORE UPDATE ON reading_sessions
WHEN (SELECT state FROM cove_reader_activity_cutover WHERE singleton=1)<>'active'
 OR EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'activity not active or erased'); END;
-- Even an old owner that inserts the existing tombstone erases activity.
CREATE TRIGGER cove_reader_activity_erasure AFTER INSERT ON cove_reader_erased
BEGIN
 DELETE FROM reading_goals WHERE user_id=NEW.user_id;
 DELETE FROM reading_sessions WHERE user_id=NEW.user_id;
END;
