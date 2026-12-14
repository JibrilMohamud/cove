-- Canonical D1 only. Install open, never hold until the coordinated
-- release preflight confirms both tables empty and target candidate ready.
CREATE TABLE cove_reader_activity_source(singleton INTEGER PRIMARY KEY CHECK(singleton=1),state TEXT NOT NULL CHECK(state IN ('open','held','sealed')));
INSERT INTO cove_reader_activity_source VALUES(1,'open');
CREATE TRIGGER cove_reader_activity_source_transition BEFORE UPDATE ON cove_reader_activity_source
WHEN NOT ((OLD.state='open' AND NEW.state='held') OR (OLD.state='held' AND NEW.state IN ('open','sealed')))
 OR (NEW.state IN ('held','sealed') AND (EXISTS(SELECT 1 FROM reading_goals) OR EXISTS(SELECT 1 FROM reading_sessions)))
BEGIN SELECT RAISE(ABORT,'activity empty source cutover not proven'); END;
CREATE TRIGGER cove_reader_activity_source_reading_goals_insert BEFORE INSERT ON reading_goals
WHEN (SELECT state FROM cove_reader_activity_source WHERE singleton=1)<>'open'
BEGIN SELECT RAISE(ABORT,'activity source transferred'); END;
CREATE TRIGGER cove_reader_activity_source_reading_goals_update BEFORE UPDATE ON reading_goals
WHEN (SELECT state FROM cove_reader_activity_source WHERE singleton=1)<>'open'
BEGIN SELECT RAISE(ABORT,'activity source transferred'); END;
CREATE TRIGGER cove_reader_activity_source_reading_goals_delete BEFORE DELETE ON reading_goals
WHEN (SELECT state FROM cove_reader_activity_source WHERE singleton=1)='held'
BEGIN SELECT RAISE(ABORT,'activity source transferred'); END;
CREATE TRIGGER cove_reader_activity_source_reading_sessions_insert BEFORE INSERT ON reading_sessions
WHEN (SELECT state FROM cove_reader_activity_source WHERE singleton=1)<>'open'
BEGIN SELECT RAISE(ABORT,'activity source transferred'); END;
CREATE TRIGGER cove_reader_activity_source_reading_sessions_update BEFORE UPDATE ON reading_sessions
WHEN (SELECT state FROM cove_reader_activity_source WHERE singleton=1)<>'open'
BEGIN SELECT RAISE(ABORT,'activity source transferred'); END;
CREATE TRIGGER cove_reader_activity_source_reading_sessions_delete BEFORE DELETE ON reading_sessions
WHEN (SELECT state FROM cove_reader_activity_source WHERE singleton=1)='held'
BEGIN SELECT RAISE(ABORT,'activity source transferred'); END;
