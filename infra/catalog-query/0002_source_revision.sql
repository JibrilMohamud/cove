-- Canonical only. Independent of the popular-page journal. Invalidate even on REPLACE.
CREATE TABLE IF NOT EXISTS cove_query_revision(singleton INTEGER PRIMARY KEY CHECK(singleton=1),epoch TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=0 AND revision<9007199254740991));
INSERT OR IGNORE INTO cove_query_revision VALUES(1,lower(hex(randomblob(16))),0);
CREATE TRIGGER IF NOT EXISTS cove_query_products_insert BEFORE INSERT ON products
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_products_update BEFORE UPDATE ON products
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_products_delete BEFORE DELETE ON products
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_editions_insert BEFORE INSERT ON editions
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_editions_update BEFORE UPDATE ON editions
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_editions_delete BEFORE DELETE ON editions
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_publishers_insert BEFORE INSERT ON publishers
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_publishers_update BEFORE UPDATE ON publishers
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_publishers_delete BEFORE DELETE ON publishers
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_contributors_insert BEFORE INSERT ON contributors
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_contributors_update BEFORE UPDATE ON contributors
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_contributors_delete BEFORE DELETE ON contributors
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_categories_insert BEFORE INSERT ON categories
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_categories_update BEFORE UPDATE ON categories
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_categories_delete BEFORE DELETE ON categories
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_series_insert BEFORE INSERT ON series
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_series_update BEFORE UPDATE ON series
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_series_delete BEFORE DELETE ON series
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_contributors_insert BEFORE INSERT ON edition_contributors
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_contributors_update BEFORE UPDATE ON edition_contributors
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_contributors_delete BEFORE DELETE ON edition_contributors
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_categories_insert BEFORE INSERT ON edition_categories
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_categories_update BEFORE UPDATE ON edition_categories
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_categories_delete BEFORE DELETE ON edition_categories
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_languages_insert BEFORE INSERT ON edition_languages
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_languages_update BEFORE UPDATE ON edition_languages
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_languages_delete BEFORE DELETE ON edition_languages
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_series_memberships_insert BEFORE INSERT ON series_memberships
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_series_memberships_update BEFORE UPDATE ON series_memberships
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_series_memberships_delete BEFORE DELETE ON series_memberships
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomies_insert BEFORE INSERT ON storefront_taxonomies
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomies_update BEFORE UPDATE ON storefront_taxonomies
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomies_delete BEFORE DELETE ON storefront_taxonomies
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomy_nodes_insert BEFORE INSERT ON storefront_taxonomy_nodes
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomy_nodes_update BEFORE UPDATE ON storefront_taxonomy_nodes
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomy_nodes_delete BEFORE DELETE ON storefront_taxonomy_nodes
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomy_node_localizations_insert BEFORE INSERT ON storefront_taxonomy_node_localizations
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomy_node_localizations_update BEFORE UPDATE ON storefront_taxonomy_node_localizations
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_storefront_taxonomy_node_localizations_delete BEFORE DELETE ON storefront_taxonomy_node_localizations
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_taxonomy_nodes_insert BEFORE INSERT ON edition_taxonomy_nodes
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_taxonomy_nodes_update BEFORE UPDATE ON edition_taxonomy_nodes
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_edition_taxonomy_nodes_delete BEFORE DELETE ON edition_taxonomy_nodes
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_digital_assets_insert BEFORE INSERT ON digital_assets
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_digital_assets_update BEFORE UPDATE ON digital_assets
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_digital_assets_delete BEFORE DELETE ON digital_assets
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_asset_versions_insert BEFORE INSERT ON asset_versions
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_asset_versions_update BEFORE UPDATE ON asset_versions
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_asset_versions_delete BEFORE DELETE ON asset_versions
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_catalog_search_documents_insert BEFORE INSERT ON catalog_search_documents
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_catalog_search_documents_update BEFORE UPDATE ON catalog_search_documents
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_query_catalog_search_documents_delete BEFORE DELETE ON catalog_search_documents
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
END;
