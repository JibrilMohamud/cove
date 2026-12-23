-- CONTENT_DB ONLY. Install after 0001 (ledger) and 0006 (inference jobs).
-- Daily Workers AI neuron ledger. Each call reserves its worst case (maximum
-- output) before running and is settled down to the observed or estimated
-- usage afterwards. Inference refuses to run while this table is missing.
CREATE TABLE IF NOT EXISTS literary_neuron_budget (
  day TEXT PRIMARY KEY NOT NULL CHECK(length(day)=10),
  reserved_neurons REAL NOT NULL DEFAULT 0 CHECK(reserved_neurons>=0),
  calls INTEGER NOT NULL DEFAULT 0 CHECK(calls>=0)
);
-- Fairness cursors over the primary literary_demand table, kept here so the
-- isolated Workers never write the primary database for scheduling.
-- 1 = inference seeding, 2 = preparation handoff.
CREATE TABLE IF NOT EXISTS literary_demand_frontier (
  id INTEGER PRIMARY KEY CHECK(id IN (1,2)),
  after_requested_at TEXT NOT NULL DEFAULT '',
  after_product_id TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO literary_demand_frontier(id,after_requested_at,after_product_id)
VALUES(1,'',''),(2,'','');
