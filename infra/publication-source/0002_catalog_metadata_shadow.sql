-- Non-authoritative public bibliographic shadow. No rights, asset storage keys,
-- accounts, payments or entitlement data. No serving pointer is created.
CREATE TABLE IF NOT EXISTS cove_catalog_shadow_progress (
  generation TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK(state IN ('building','copied','verified')),
  cursor INTEGER NOT NULL DEFAULT 0,
  copied_rows INTEGER NOT NULL DEFAULT 0,
  verify_cursor INTEGER NOT NULL DEFAULT 0,
  verified_rows INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  verified_at INTEGER
);
CREATE TABLE IF NOT EXISTS cove_catalog_shadow_rows (
  generation TEXT NOT NULL,
  source_rowid INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  market TEXT NOT NULL CHECK(market IN ('US','AU','OTHER')),
  visible INTEGER NOT NULL CHECK(visible IN (0,1)),
  title TEXT NOT NULL,
  language TEXT NOT NULL,
  popularity REAL NOT NULL,
  external_id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(generation,source_rowid),
  UNIQUE(generation,product_id)
);
CREATE INDEX IF NOT EXISTS cove_catalog_shadow_popular
  ON cove_catalog_shadow_rows(generation,market,visible,popularity DESC,external_id,product_id);
CREATE INDEX IF NOT EXISTS cove_catalog_shadow_language
  ON cove_catalog_shadow_rows(generation,market,visible,language,title,product_id);
