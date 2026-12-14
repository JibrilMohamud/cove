-- Held during the verified transfer. Once sealed, account erasure remains allowed.
CREATE TABLE cove_reader_source(singleton INTEGER PRIMARY KEY CHECK(singleton=1),target_id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('open','held','sealed')));
INSERT INTO cove_reader_source VALUES(1,'4c970037-20e6-45fb-a117-ee17658c2aab','open');
CREATE TRIGGER cove_reader_source_sync_entity_policies_insert BEFORE INSERT ON sync_entity_policies
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_entity_policies_update BEFORE UPDATE ON sync_entity_policies
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_entity_policies_delete BEFORE DELETE ON sync_entity_policies
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) ='held'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_clients_insert BEFORE INSERT ON sync_clients
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_clients_update BEFORE UPDATE ON sync_clients
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_clients_delete BEFORE DELETE ON sync_clients
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) ='held'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_records_insert BEFORE INSERT ON sync_records
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_records_update BEFORE UPDATE ON sync_records
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_records_delete BEFORE DELETE ON sync_records
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) ='held'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_mutations_insert BEFORE INSERT ON sync_mutations
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_mutations_update BEFORE UPDATE ON sync_mutations
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_mutations_delete BEFORE DELETE ON sync_mutations
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) ='held'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_conflicts_insert BEFORE INSERT ON sync_conflicts
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_conflicts_update BEFORE UPDATE ON sync_conflicts
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_conflicts_delete BEFORE DELETE ON sync_conflicts
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) ='held'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_reader_settings_insert BEFORE INSERT ON reader_settings
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_reader_settings_update BEFORE UPDATE ON reader_settings
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_reader_settings_delete BEFORE DELETE ON reader_settings
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) ='held'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_download_metadata_insert BEFORE INSERT ON sync_download_metadata
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_download_metadata_update BEFORE UPDATE ON sync_download_metadata
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) <>'open'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
CREATE TRIGGER cove_reader_source_sync_download_metadata_delete BEFORE DELETE ON sync_download_metadata
WHEN (SELECT state FROM cove_reader_source WHERE singleton=1) ='held'
BEGIN SELECT RAISE(ABORT,'reader state transferred'); END;
