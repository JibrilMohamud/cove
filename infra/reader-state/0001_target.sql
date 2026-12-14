-- Device download state carries no grant. Check product identity on the owner before upsert.
CREATE TABLE sync_clients (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  client_key_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL DEFAULT '',
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  last_cursor INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  UNIQUE(user_id,client_key_hash)
);
CREATE TABLE sync_entity_policies (
  entity_type TEXT PRIMARY KEY NOT NULL,
  merge_policy TEXT NOT NULL CHECK(merge_policy IN ('optimistic','orset','field_optimistic','device_scoped','append_only')),
  conflict_behavior TEXT NOT NULL CHECK(conflict_behavior IN ('reject_and_return_both','preserve_both','reject','insert_only')),
  tombstone_retention_days INTEGER NOT NULL DEFAULT 90 CHECK(tombstone_retention_days BETWEEN 7 AND 3650),
  description TEXT NOT NULL
);
CREATE TABLE sync_records (
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL REFERENCES sync_entity_policies(entity_type) ON DELETE RESTRICT,
  entity_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  payload_json TEXT NOT NULL,
  tombstone INTEGER NOT NULL DEFAULT 0 CHECK(tombstone IN (0,1)),
  content_sha256 TEXT NOT NULL,
  updated_by_client_id TEXT REFERENCES sync_clients(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,entity_type,entity_id)
);
CREATE TABLE sync_mutations (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('upsert','delete')),
  payload_json TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  client_id TEXT REFERENCES sync_clients(id) ON DELETE SET NULL,
  mutation_id TEXT,
  occurred_at TEXT NOT NULL,
  UNIQUE(user_id,client_id,mutation_id)
);
CREATE TABLE sync_conflicts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  client_id TEXT REFERENCES sync_clients(id) ON DELETE SET NULL,
  mutation_id TEXT,
  expected_version INTEGER NOT NULL,
  server_version INTEGER NOT NULL,
  incoming_operation TEXT NOT NULL DEFAULT 'upsert' CHECK(incoming_operation IN ('upsert','delete')),
  incoming_payload_json TEXT NOT NULL,
  server_payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved_keep_server','resolved_accept_client','resolved_merged','dismissed')),
  resolution_payload_json TEXT,
  resolved_by_client_id TEXT REFERENCES sync_clients(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE TABLE reader_settings (
  user_id TEXT NOT NULL,
  setting_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  updated_by_client_id TEXT REFERENCES sync_clients(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,setting_key)
);
CREATE TABLE sync_download_metadata (
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES sync_clients(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  asset_sha256 TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK(state IN ('queued','downloading','available','stale','removed','failed')),
  bytes_downloaded INTEGER NOT NULL DEFAULT 0 CHECK(bytes_downloaded>=0),
  total_bytes INTEGER,
  offline_license_expires_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,client_id,product_id)
);
CREATE INDEX idx_sync_clients_user ON sync_clients(user_id,status,last_seen_at DESC);
CREATE INDEX idx_sync_records_user_type ON sync_records(user_id,entity_type,updated_at DESC);
CREATE INDEX idx_sync_mutations_pull ON sync_mutations(user_id,sequence);
CREATE INDEX idx_sync_mutations_entity ON sync_mutations(user_id,entity_type,entity_id,sequence DESC);
CREATE INDEX idx_sync_conflicts_user_open ON sync_conflicts(user_id,status,created_at DESC);
CREATE TABLE cove_reader_cutover(singleton INTEGER PRIMARY KEY CHECK(singleton=1),source_id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('candidate','active')),verified_at INTEGER);
INSERT INTO cove_reader_cutover VALUES(1,'4bd657ac-8789-403e-a28c-93aba8d0a989','candidate',NULL);
CREATE TABLE cove_reader_erased(user_id TEXT PRIMARY KEY NOT NULL,erased_at TEXT NOT NULL);
CREATE TRIGGER cove_reader_sync_clients_insert BEFORE INSERT ON sync_clients
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_clients_update BEFORE UPDATE ON sync_clients
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_records_insert BEFORE INSERT ON sync_records
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_records_update BEFORE UPDATE ON sync_records
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_mutations_insert BEFORE INSERT ON sync_mutations
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_mutations_update BEFORE UPDATE ON sync_mutations
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_conflicts_insert BEFORE INSERT ON sync_conflicts
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_conflicts_update BEFORE UPDATE ON sync_conflicts
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_reader_settings_insert BEFORE INSERT ON reader_settings
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_reader_settings_update BEFORE UPDATE ON reader_settings
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_download_metadata_insert BEFORE INSERT ON sync_download_metadata
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
CREATE TRIGGER cove_reader_sync_download_metadata_update BEFORE UPDATE ON sync_download_metadata
WHEN EXISTS(SELECT 1 FROM cove_reader_erased WHERE user_id=NEW.user_id)
BEGIN SELECT RAISE(ABORT,'erased reader'); END;
