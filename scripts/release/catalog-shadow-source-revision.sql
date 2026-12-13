-- Canonical-owner-reviewed migration only. Not a publication-source migration.
-- The revision is part of the same SQLite transaction as each relevant change.
CREATE TABLE IF NOT EXISTS cove_catalog_shadow_revision (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  epoch TEXT NOT NULL CHECK(length(epoch)=32),
  revision INTEGER NOT NULL CHECK(revision>=0 AND revision<9007199254740991)
);
INSERT OR IGNORE INTO cove_catalog_shadow_revision VALUES(1,lower(hex(randomblob(16))),0);
-- Coalesced journal: at most one entry per affected product rowid.
-- A revision is advanced before journaling in the same trigger transaction.
CREATE TABLE IF NOT EXISTS cove_catalog_shadow_changes (
  source_rowid INTEGER PRIMARY KEY,
  revision INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cove_shadow_changes_revision
  ON cove_catalog_shadow_changes(revision,source_rowid);
-- Avoid a full digital-assets scan on asset version ingestion.
CREATE INDEX IF NOT EXISTS cove_shadow_assets_current_version
  ON digital_assets(current_version_id,edition_id);
-- SQLite REPLACE may delete a conflicting row without firing its DELETE
-- trigger (recursive_triggers is not assumed). Journal the old product keys
-- before the statement removes them. Ordinary UPSERT is conservatively dirty.
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_products BEFORE INSERT ON products
WHEN EXISTS(SELECT rowid FROM products WHERE rowid=NEW.rowid OR id=NEW.id OR sku=NEW.sku OR public_id=NEW.public_id OR (source_name=NEW.source_name AND source_external_id=NEW.source_external_id))
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE rowid=NEW.rowid OR id=NEW.id OR sku=NEW.sku OR public_id=NEW.public_id OR (source_name=NEW.source_name AND source_external_id=NEW.source_external_id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_update_products BEFORE UPDATE ON products
WHEN (OLD.rowid IS NOT NEW.rowid OR OLD.id IS NOT NEW.id OR OLD.sku IS NOT NEW.sku OR OLD.public_id IS NOT NEW.public_id OR OLD.source_name IS NOT NEW.source_name OR OLD.source_external_id IS NOT NEW.source_external_id) AND EXISTS(SELECT rowid FROM products WHERE (rowid=NEW.rowid OR id=NEW.id OR sku=NEW.sku OR public_id=NEW.public_id OR (source_name=NEW.source_name AND source_external_id=NEW.source_external_id)) AND rowid<>OLD.rowid)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE rowid=NEW.rowid OR id=NEW.id OR sku=NEW.sku OR public_id=NEW.public_id OR (source_name=NEW.source_name AND source_external_id=NEW.source_external_id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_editions BEFORE INSERT ON editions
WHEN EXISTS(SELECT p.rowid FROM products p JOIN editions e ON e.id=p.edition_id WHERE e.rowid=NEW.rowid OR e.id=NEW.id OR e.public_id=NEW.public_id)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM products p JOIN editions e ON e.id=p.edition_id WHERE e.rowid=NEW.rowid OR e.id=NEW.id OR e.public_id=NEW.public_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_update_editions BEFORE UPDATE ON editions
WHEN (OLD.rowid IS NOT NEW.rowid OR OLD.id IS NOT NEW.id OR OLD.public_id IS NOT NEW.public_id) AND EXISTS(SELECT p.rowid FROM products p JOIN editions e ON e.id=p.edition_id WHERE (e.rowid=NEW.rowid OR e.id=NEW.id OR e.public_id=NEW.public_id) AND e.rowid<>OLD.rowid)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM products p JOIN editions e ON e.id=p.edition_id WHERE e.rowid=NEW.rowid OR e.id=NEW.id OR e.public_id=NEW.public_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_catalog_search_documents BEFORE INSERT ON catalog_search_documents
WHEN EXISTS(SELECT p.rowid FROM products p JOIN catalog_search_documents d ON d.product_id=p.id WHERE d.rowid=NEW.rowid OR d.product_id=NEW.product_id OR d.external_book_id=NEW.external_book_id)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM products p JOIN catalog_search_documents d ON d.product_id=p.id WHERE d.rowid=NEW.rowid OR d.product_id=NEW.product_id OR d.external_book_id=NEW.external_book_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_update_catalog_search_documents BEFORE UPDATE ON catalog_search_documents
WHEN (OLD.rowid IS NOT NEW.rowid OR OLD.product_id IS NOT NEW.product_id OR OLD.external_book_id IS NOT NEW.external_book_id) AND EXISTS(SELECT p.rowid FROM products p JOIN catalog_search_documents d ON d.product_id=p.id WHERE (d.rowid=NEW.rowid OR d.product_id=NEW.product_id OR d.external_book_id=NEW.external_book_id) AND d.rowid<>OLD.rowid)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM products p JOIN catalog_search_documents d ON d.product_id=p.id WHERE d.rowid=NEW.rowid OR d.product_id=NEW.product_id OR d.external_book_id=NEW.external_book_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_digital_assets BEFORE INSERT ON digital_assets
WHEN EXISTS(SELECT p.rowid FROM products p JOIN digital_assets a ON a.edition_id=p.edition_id WHERE a.rowid=NEW.rowid OR a.id=NEW.id OR (a.edition_id=NEW.edition_id AND a.kind=NEW.kind))
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM products p JOIN digital_assets a ON a.edition_id=p.edition_id WHERE a.rowid=NEW.rowid OR a.id=NEW.id OR (a.edition_id=NEW.edition_id AND a.kind=NEW.kind)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_update_digital_assets BEFORE UPDATE ON digital_assets
WHEN (OLD.rowid IS NOT NEW.rowid OR OLD.id IS NOT NEW.id OR OLD.edition_id IS NOT NEW.edition_id OR OLD.kind IS NOT NEW.kind) AND EXISTS(SELECT p.rowid FROM products p JOIN digital_assets a ON a.edition_id=p.edition_id WHERE (a.rowid=NEW.rowid OR a.id=NEW.id OR (a.edition_id=NEW.edition_id AND a.kind=NEW.kind)) AND a.rowid<>OLD.rowid)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM products p JOIN digital_assets a ON a.edition_id=p.edition_id WHERE a.rowid=NEW.rowid OR a.id=NEW.id OR (a.edition_id=NEW.edition_id AND a.kind=NEW.kind)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_asset_versions BEFORE INSERT ON asset_versions
WHEN EXISTS(SELECT p.rowid FROM asset_versions v JOIN digital_assets a ON a.current_version_id=v.id JOIN products p ON p.edition_id=a.edition_id WHERE v.rowid=NEW.rowid OR v.id=NEW.id OR (v.asset_id=NEW.asset_id AND v.version_number=NEW.version_number))
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM asset_versions v JOIN digital_assets a ON a.current_version_id=v.id JOIN products p ON p.edition_id=a.edition_id WHERE v.rowid=NEW.rowid OR v.id=NEW.id OR (v.asset_id=NEW.asset_id AND v.version_number=NEW.version_number)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_update_asset_versions BEFORE UPDATE ON asset_versions
WHEN (OLD.rowid IS NOT NEW.rowid OR OLD.id IS NOT NEW.id OR OLD.asset_id IS NOT NEW.asset_id OR OLD.version_number IS NOT NEW.version_number) AND EXISTS(SELECT p.rowid FROM asset_versions v JOIN digital_assets a ON a.current_version_id=v.id JOIN products p ON p.edition_id=a.edition_id WHERE (v.rowid=NEW.rowid OR v.id=NEW.id OR (v.asset_id=NEW.asset_id AND v.version_number=NEW.version_number)) AND v.rowid<>OLD.rowid)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM asset_versions v JOIN digital_assets a ON a.current_version_id=v.id JOIN products p ON p.edition_id=a.edition_id WHERE v.rowid=NEW.rowid OR v.id=NEW.id OR (v.asset_id=NEW.asset_id AND v.version_number=NEW.version_number)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_contributors BEFORE INSERT ON contributors
WHEN EXISTS(SELECT p.rowid FROM contributors c JOIN edition_contributors ec ON ec.contributor_id=c.id JOIN products p ON p.edition_id=ec.edition_id WHERE c.rowid=NEW.rowid OR c.id=NEW.id OR (NEW.slug<>'' AND c.slug=NEW.slug))
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM contributors c JOIN edition_contributors ec ON ec.contributor_id=c.id JOIN products p ON p.edition_id=ec.edition_id WHERE c.rowid=NEW.rowid OR c.id=NEW.id OR (NEW.slug<>'' AND c.slug=NEW.slug)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_replace_update_contributors BEFORE UPDATE ON contributors
WHEN (OLD.rowid IS NOT NEW.rowid OR OLD.id IS NOT NEW.id OR OLD.slug IS NOT NEW.slug) AND EXISTS(SELECT p.rowid FROM contributors c JOIN edition_contributors ec ON ec.contributor_id=c.id JOIN products p ON p.edition_id=ec.edition_id WHERE (c.rowid=NEW.rowid OR c.id=NEW.id OR (NEW.slug<>'' AND c.slug=NEW.slug)) AND c.rowid<>OLD.rowid)
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid FROM contributors c JOIN edition_contributors ec ON ec.contributor_id=c.id JOIN products p ON p.edition_id=ec.edition_id WHERE c.rowid=NEW.rowid OR c.id=NEW.id OR (NEW.slug<>'' AND c.slug=NEW.slug)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_products_insert AFTER INSERT ON products
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT NEW.rowid AS rowid) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_products_update AFTER UPDATE ON products
WHEN OLD.rowid IS NOT NEW.rowid OR OLD.id IS NOT NEW.id OR OLD.public_id IS NOT NEW.public_id OR OLD.source_name IS NOT NEW.source_name OR OLD.format IS NOT NEW.format OR OLD.storefront_status IS NOT NEW.storefront_status OR OLD.edition_id IS NOT NEW.edition_id OR OLD.source_external_id IS NOT NEW.source_external_id
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT OLD.rowid AS rowid UNION SELECT NEW.rowid) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_products_delete AFTER DELETE ON products
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT OLD.rowid AS rowid) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_editions_insert AFTER INSERT ON editions
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id=NEW.id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_editions_update AFTER UPDATE ON editions
WHEN OLD.id IS NOT NEW.id OR OLD.public_id IS NOT NEW.public_id OR OLD.title IS NOT NEW.title OR OLD.language IS NOT NEW.language OR OLD.release_status IS NOT NEW.release_status
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id IN (OLD.id,NEW.id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_editions_delete AFTER DELETE ON editions
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id=OLD.id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_catalog_search_documents_insert AFTER INSERT ON catalog_search_documents
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE id=NEW.product_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_catalog_search_documents_update AFTER UPDATE ON catalog_search_documents
WHEN OLD.product_id IS NOT NEW.product_id OR OLD.suppressed IS NOT NEW.suppressed OR OLD.availability IS NOT NEW.availability OR OLD.fore_bestseller_score IS NOT NEW.fore_bestseller_score OR OLD.external_book_id IS NOT NEW.external_book_id
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE id IN (OLD.product_id,NEW.product_id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_catalog_search_documents_delete AFTER DELETE ON catalog_search_documents
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE id=OLD.product_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_digital_assets_insert AFTER INSERT ON digital_assets
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id=NEW.edition_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_digital_assets_update AFTER UPDATE ON digital_assets
WHEN OLD.edition_id IS NOT NEW.edition_id OR OLD.kind IS NOT NEW.kind OR OLD.current_version_id IS NOT NEW.current_version_id
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id IN (OLD.edition_id,NEW.edition_id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_digital_assets_delete AFTER DELETE ON digital_assets
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id=OLD.edition_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_asset_versions_insert AFTER INSERT ON asset_versions
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid AS rowid FROM products p JOIN digital_assets a ON a.edition_id=p.edition_id WHERE a.current_version_id=NEW.id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_asset_versions_update AFTER UPDATE ON asset_versions
WHEN OLD.id IS NOT NEW.id OR OLD.source_url IS NOT NEW.source_url
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid AS rowid FROM products p JOIN digital_assets a ON a.edition_id=p.edition_id WHERE a.current_version_id IN (OLD.id,NEW.id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_asset_versions_delete AFTER DELETE ON asset_versions
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid AS rowid FROM products p JOIN digital_assets a ON a.edition_id=p.edition_id WHERE a.current_version_id=OLD.id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_edition_contributors_insert AFTER INSERT ON edition_contributors
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id=NEW.edition_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_edition_contributors_update AFTER UPDATE ON edition_contributors
WHEN OLD.edition_id IS NOT NEW.edition_id OR OLD.contributor_id IS NOT NEW.contributor_id OR OLD.role IS NOT NEW.role
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id IN (OLD.edition_id,NEW.edition_id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_edition_contributors_delete AFTER DELETE ON edition_contributors
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT rowid FROM products WHERE edition_id=OLD.edition_id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_contributors_insert AFTER INSERT ON contributors
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid AS rowid FROM products p JOIN edition_contributors c ON c.edition_id=p.edition_id WHERE c.contributor_id=NEW.id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_contributors_update AFTER UPDATE ON contributors
WHEN OLD.id IS NOT NEW.id OR OLD.name IS NOT NEW.name
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid AS rowid FROM products p JOIN edition_contributors c ON c.edition_id=p.edition_id WHERE c.contributor_id IN (OLD.id,NEW.id)) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER IF NOT EXISTS cove_shadow_revision_contributors_delete AFTER DELETE ON contributors
BEGIN
  UPDATE cove_catalog_shadow_revision SET revision=revision+1 WHERE singleton=1;
  INSERT INTO cove_catalog_shadow_changes(source_rowid,revision)
  SELECT dirty.rowid,r.revision FROM (SELECT p.rowid AS rowid FROM products p JOIN edition_contributors c ON c.edition_id=p.edition_id WHERE c.contributor_id=OLD.id) dirty
  CROSS JOIN cove_catalog_shadow_revision r WHERE r.singleton=1
  ON CONFLICT(source_rowid) DO UPDATE SET revision=excluded.revision;
END;
