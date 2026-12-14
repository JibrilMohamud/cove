-- Apply only to the already enrolled relational query database, never primary.
-- A verified build remains sealed. Refresh invalidates it before any data change.
CREATE TABLE cove_query_refresh(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 phase TEXT NOT NULL CHECK(phase IN ('idle','clear','copy','verify','publish')),
 table_idx INTEGER NOT NULL DEFAULT 0 CHECK(table_idx>=0),
 cursor_json TEXT NOT NULL DEFAULT 'null',
 source_epoch TEXT,
 source_revision INTEGER,
 lease_token TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT INTO cove_query_refresh(singleton,phase) VALUES(1,'idle');
CREATE TABLE cove_query_refresh_guard(token TEXT NOT NULL,phase TEXT NOT NULL,table_idx INTEGER NOT NULL,cursor_json TEXT NOT NULL,at_ms INTEGER NOT NULL);
CREATE TRIGGER cove_query_refresh_guard_check BEFORE INSERT ON cove_query_refresh_guard
WHEN NOT EXISTS(SELECT 1 FROM cove_query_refresh r WHERE r.singleton=1 AND r.lease_token=NEW.token AND r.lease_until>NEW.at_ms AND r.phase=NEW.phase AND r.table_idx=NEW.table_idx AND r.cursor_json=NEW.cursor_json)
BEGIN SELECT RAISE(ABORT,'catalog refresh lease or checkpoint lost'); END;
CREATE TRIGGER cove_query_refresh_guard_cleanup AFTER INSERT ON cove_query_refresh_guard
BEGIN DELETE FROM cove_query_refresh_guard; END;
-- Replace only the always-immutable summary guards. The relational seal
-- still rejects writes while verified; summary is rebuilt before publication.
DROP TRIGGER cove_query_summary_insert;
DROP TRIGGER cove_query_summary_update;
DROP TRIGGER cove_query_summary_delete;
CREATE TRIGGER cove_query_summary_insert BEFORE INSERT ON cove_query_summary
WHEN (SELECT state FROM cove_query_build WHERE singleton=1) <> 'building'
BEGIN SELECT RAISE(ABORT,'immutable summary'); END;
CREATE TRIGGER cove_query_summary_update BEFORE UPDATE ON cove_query_summary
WHEN (SELECT state FROM cove_query_build WHERE singleton=1) <> 'building'
BEGIN SELECT RAISE(ABORT,'immutable summary'); END;
CREATE TRIGGER cove_query_summary_delete BEFORE DELETE ON cove_query_summary
WHEN (SELECT state FROM cove_query_build WHERE singleton=1) <> 'building'
BEGIN SELECT RAISE(ABORT,'immutable summary'); END;
