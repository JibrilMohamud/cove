-- Exact market totals maintained in the same transaction as the projection.
CREATE TABLE IF NOT EXISTS cove_catalog_shadow_totals (
  generation TEXT NOT NULL,
  market TEXT NOT NULL CHECK(market IN ('US','AU','OTHER')),
  total INTEGER NOT NULL CHECK(total>=0),
  PRIMARY KEY(generation,market)
);
INSERT INTO cove_catalog_shadow_totals(generation,market,total)
SELECT p.generation,m.market,COUNT(r.source_rowid)
FROM cove_catalog_shadow_progress p
CROSS JOIN (SELECT 'US' market UNION ALL SELECT 'AU' UNION ALL SELECT 'OTHER') m
LEFT JOIN cove_catalog_shadow_rows r
  ON r.generation=p.generation AND r.market=m.market AND r.visible=1
GROUP BY p.generation,m.market
ON CONFLICT(generation,market) DO UPDATE SET total=excluded.total;
CREATE TRIGGER IF NOT EXISTS cove_shadow_totals_generation_insert
AFTER INSERT ON cove_catalog_shadow_progress
BEGIN
  INSERT INTO cove_catalog_shadow_totals VALUES(NEW.generation,'US',0),(NEW.generation,'AU',0),(NEW.generation,'OTHER',0);
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_totals_generation_delete
AFTER DELETE ON cove_catalog_shadow_progress
BEGIN
  SELECT CASE WHEN EXISTS(SELECT 1 FROM cove_catalog_shadow_rows WHERE generation=OLD.generation)
    THEN RAISE(ABORT,'shadow generation not empty') END;
  DELETE FROM cove_catalog_shadow_totals WHERE generation=OLD.generation;
END;
-- Replacement semantics can suppress DELETE triggers. The publisher uses
-- explicit DELETE then INSERT; reject replacements or key changes instead.
CREATE TRIGGER IF NOT EXISTS cove_shadow_totals_no_replace
BEFORE INSERT ON cove_catalog_shadow_rows
WHEN EXISTS(SELECT 1 FROM cove_catalog_shadow_rows WHERE generation=NEW.generation AND (source_rowid=NEW.source_rowid OR product_id=NEW.product_id))
BEGIN
  SELECT RAISE(ABORT,'shadow row replacement denied');
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_totals_immutable_keys
BEFORE UPDATE ON cove_catalog_shadow_rows
WHEN OLD.generation IS NOT NEW.generation OR OLD.source_rowid IS NOT NEW.source_rowid OR OLD.product_id IS NOT NEW.product_id
BEGIN
  SELECT RAISE(ABORT,'shadow row identity change denied');
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_totals_insert
AFTER INSERT ON cove_catalog_shadow_rows WHEN NEW.visible=1
BEGIN
  UPDATE cove_catalog_shadow_totals SET total=total+1 WHERE generation=NEW.generation AND market=NEW.market;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'shadow total missing') END;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_totals_delete
AFTER DELETE ON cove_catalog_shadow_rows WHEN OLD.visible=1
BEGIN
  UPDATE cove_catalog_shadow_totals SET total=total-1 WHERE generation=OLD.generation AND market=OLD.market;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'shadow total missing') END;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_totals_update
AFTER UPDATE OF visible,market ON cove_catalog_shadow_rows
WHEN OLD.visible IS NOT NEW.visible OR OLD.market IS NOT NEW.market
BEGIN
  UPDATE cove_catalog_shadow_totals SET total=total-1 WHERE generation=OLD.generation AND market=OLD.market AND OLD.visible=1;
  SELECT CASE WHEN OLD.visible=1 AND changes()<>1 THEN RAISE(ABORT,'shadow total missing') END;
  UPDATE cove_catalog_shadow_totals SET total=total+1 WHERE generation=NEW.generation AND market=NEW.market AND NEW.visible=1;
  SELECT CASE WHEN NEW.visible=1 AND changes()<>1 THEN RAISE(ABORT,'shadow total missing') END;
END;
