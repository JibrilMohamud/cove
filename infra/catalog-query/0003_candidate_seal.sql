-- Detached generation only. Rebuild in a new database or retire before replacing.
CREATE TRIGGER IF NOT EXISTS cove_query_lock_products_insert BEFORE INSERT ON products
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_products_update BEFORE UPDATE ON products
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_products_delete BEFORE DELETE ON products
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_editions_insert BEFORE INSERT ON editions
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_editions_update BEFORE UPDATE ON editions
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_editions_delete BEFORE DELETE ON editions
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_publishers_insert BEFORE INSERT ON publishers
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_publishers_update BEFORE UPDATE ON publishers
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_publishers_delete BEFORE DELETE ON publishers
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_contributors_insert BEFORE INSERT ON contributors
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_contributors_update BEFORE UPDATE ON contributors
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_contributors_delete BEFORE DELETE ON contributors
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_categories_insert BEFORE INSERT ON categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_categories_update BEFORE UPDATE ON categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_categories_delete BEFORE DELETE ON categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_series_insert BEFORE INSERT ON series
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_series_update BEFORE UPDATE ON series
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_series_delete BEFORE DELETE ON series
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_contributors_insert BEFORE INSERT ON edition_contributors
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_contributors_update BEFORE UPDATE ON edition_contributors
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_contributors_delete BEFORE DELETE ON edition_contributors
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_categories_insert BEFORE INSERT ON edition_categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_categories_update BEFORE UPDATE ON edition_categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_categories_delete BEFORE DELETE ON edition_categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_languages_insert BEFORE INSERT ON edition_languages
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_languages_update BEFORE UPDATE ON edition_languages
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_languages_delete BEFORE DELETE ON edition_languages
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_series_memberships_insert BEFORE INSERT ON series_memberships
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_series_memberships_update BEFORE UPDATE ON series_memberships
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_series_memberships_delete BEFORE DELETE ON series_memberships
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomies_insert BEFORE INSERT ON storefront_taxonomies
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomies_update BEFORE UPDATE ON storefront_taxonomies
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomies_delete BEFORE DELETE ON storefront_taxonomies
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomy_nodes_insert BEFORE INSERT ON storefront_taxonomy_nodes
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomy_nodes_update BEFORE UPDATE ON storefront_taxonomy_nodes
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomy_nodes_delete BEFORE DELETE ON storefront_taxonomy_nodes
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomy_node_localizations_insert BEFORE INSERT ON storefront_taxonomy_node_localizations
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomy_node_localizations_update BEFORE UPDATE ON storefront_taxonomy_node_localizations
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_storefront_taxonomy_node_localizations_delete BEFORE DELETE ON storefront_taxonomy_node_localizations
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_taxonomy_nodes_insert BEFORE INSERT ON edition_taxonomy_nodes
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_taxonomy_nodes_update BEFORE UPDATE ON edition_taxonomy_nodes
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_edition_taxonomy_nodes_delete BEFORE DELETE ON edition_taxonomy_nodes
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_digital_assets_insert BEFORE INSERT ON digital_assets
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_digital_assets_update BEFORE UPDATE ON digital_assets
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_digital_assets_delete BEFORE DELETE ON digital_assets
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_asset_versions_insert BEFORE INSERT ON asset_versions
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_asset_versions_update BEFORE UPDATE ON asset_versions
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_asset_versions_delete BEFORE DELETE ON asset_versions
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_catalog_search_documents_insert BEFORE INSERT ON catalog_search_documents
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_catalog_search_documents_update BEFORE UPDATE ON catalog_search_documents
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
CREATE TRIGGER IF NOT EXISTS cove_query_lock_catalog_search_documents_delete BEFORE DELETE ON catalog_search_documents
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN
 SELECT RAISE(ABORT,'verified catalog generation is immutable');
END;
