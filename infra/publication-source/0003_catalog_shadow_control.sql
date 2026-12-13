-- Generation pointers, verified heartbeat and serialized refresh lease.
-- A legacy verified generation has no revision receipt and cannot become active.
CREATE TABLE IF NOT EXISTS cove_catalog_shadow_control (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  active_generation TEXT,
  active_epoch TEXT,
  active_revision INTEGER,
  checked_at INTEGER NOT NULL DEFAULT 0,
  candidate_generation TEXT,
  candidate_epoch TEXT,
  candidate_revision INTEGER,
  lease_token TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO cove_catalog_shadow_control(singleton) VALUES(1);
