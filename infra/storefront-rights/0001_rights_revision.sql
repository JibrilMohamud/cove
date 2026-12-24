-- Primary D1 (cove-production). The storefront edge cache keys signed-out
-- pages on this revision: any write to a rights table that decides whether a
-- title may be shown (recoveryFreeSql) moves it, in the same statement. The
-- catalog tables are already covered by cove_query_revision.
-- timed is sticky: once any grant or offer carries a start or end time, a
-- right can change with the clock alone, and the edge cache stays off.
CREATE TABLE IF NOT EXISTS cove_storefront_rights_revision(singleton INTEGER PRIMARY KEY CHECK(singleton=1),epoch TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=0 AND revision<9007199254740991),timed INTEGER NOT NULL CHECK(timed IN (0,1)));
INSERT OR IGNORE INTO cove_storefront_rights_revision VALUES(1,lower(hex(randomblob(16))),0,0);
UPDATE cove_storefront_rights_revision SET timed=1 WHERE singleton=1 AND (EXISTS(SELECT 1 FROM rights_grants WHERE starts_at IS NOT NULL OR ends_at IS NOT NULL) OR EXISTS(SELECT 1 FROM offers WHERE starts_at IS NOT NULL OR ends_at IS NOT NULL));
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_gutenberg_source_cache_insert AFTER INSERT ON gutenberg_source_cache
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_gutenberg_source_cache_update AFTER UPDATE OF id,copyright,ingest_status,source_id,source_item_id,rights_status,rights_territories_json,rights_evidence_id,commercial_use_status,canonicalization_version ON gutenberg_source_cache
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_gutenberg_source_cache_delete AFTER DELETE ON gutenberg_source_cache
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_rights_grants_insert AFTER INSERT ON rights_grants
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1,timed=CASE WHEN NEW.starts_at IS NOT NULL OR NEW.ends_at IS NOT NULL THEN 1 ELSE timed END WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_rights_grants_update AFTER UPDATE ON rights_grants
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1,timed=CASE WHEN NEW.starts_at IS NOT NULL OR NEW.ends_at IS NOT NULL THEN 1 ELSE timed END WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_rights_grants_delete AFTER DELETE ON rights_grants
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_rights_grant_territories_insert AFTER INSERT ON rights_grant_territories
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_rights_grant_territories_update AFTER UPDATE ON rights_grant_territories
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_rights_grant_territories_delete AFTER DELETE ON rights_grant_territories
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_gutenberg_rights_evidence_insert AFTER INSERT ON gutenberg_rights_evidence
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_gutenberg_rights_evidence_update AFTER UPDATE ON gutenberg_rights_evidence
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_gutenberg_rights_evidence_delete AFTER DELETE ON gutenberg_rights_evidence
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_storefront_markets_insert AFTER INSERT ON storefront_markets
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_storefront_markets_update AFTER UPDATE ON storefront_markets
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_storefront_markets_delete AFTER DELETE ON storefront_markets
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_offers_insert AFTER INSERT ON offers
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1,timed=CASE WHEN NEW.starts_at IS NOT NULL OR NEW.ends_at IS NOT NULL THEN 1 ELSE timed END WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_offers_update AFTER UPDATE ON offers
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1,timed=CASE WHEN NEW.starts_at IS NOT NULL OR NEW.ends_at IS NOT NULL THEN 1 ELSE timed END WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_rights_rev_offers_delete AFTER DELETE ON offers
BEGIN
 UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
END;
-- Re-applying this file (for example to restore a lost trigger) moves the
-- revision, so no page cached before the gap is reachable again.
UPDATE cove_storefront_rights_revision SET revision=revision+1 WHERE singleton=1;
