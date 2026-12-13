-- Detached public catalog query projection. No private, rights, commerce,
-- credential, R2 object-key, or account tables are admitted here.
CREATE TABLE products(id TEXT PRIMARY KEY,edition_id TEXT NOT NULL,format TEXT NOT NULL,storefront_status TEXT NOT NULL,source_name TEXT NOT NULL,source_external_id TEXT NOT NULL,public_id TEXT);
CREATE INDEX idx_products_edition ON products(edition_id);
CREATE TABLE editions(id TEXT PRIMARY KEY,public_id TEXT,title TEXT NOT NULL,language TEXT NOT NULL,release_status TEXT NOT NULL,publisher_id TEXT,imprint_id TEXT,publication_date TEXT,release_date TEXT,preorder_date TEXT);
CREATE TABLE publishers(id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE contributors(id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE categories(id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE series(id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE edition_contributors(edition_id TEXT NOT NULL,contributor_id TEXT NOT NULL,role TEXT NOT NULL,position INTEGER NOT NULL,PRIMARY KEY(edition_id,contributor_id,role));
CREATE INDEX idx_edition_contributors_person ON edition_contributors(contributor_id,role);
CREATE TABLE edition_categories(edition_id TEXT NOT NULL,category_id TEXT NOT NULL,position INTEGER NOT NULL,PRIMARY KEY(edition_id,category_id));
CREATE INDEX idx_edition_categories_category ON edition_categories(category_id,edition_id);
CREATE TABLE edition_languages(edition_id TEXT NOT NULL,language_code TEXT NOT NULL,kind TEXT NOT NULL,PRIMARY KEY(edition_id,language_code,kind));
CREATE INDEX idx_edition_languages_language ON edition_languages(language_code,edition_id);
CREATE INDEX idx_query_edition_languages_lower ON edition_languages(lower(language_code),edition_id);
CREATE TABLE series_memberships(series_id TEXT NOT NULL,edition_id TEXT NOT NULL,PRIMARY KEY(series_id,edition_id));
CREATE INDEX idx_query_series_edition ON series_memberships(edition_id,series_id);
CREATE TABLE storefront_taxonomies(id TEXT PRIMARY KEY,name TEXT NOT NULL,version TEXT NOT NULL,is_default INTEGER NOT NULL,status TEXT NOT NULL);
CREATE TABLE storefront_taxonomy_nodes(id TEXT PRIMARY KEY,taxonomy_id TEXT NOT NULL,parent_id TEXT,slug TEXT NOT NULL,path TEXT NOT NULL,name TEXT NOT NULL,description TEXT NOT NULL,depth INTEGER NOT NULL,sort_order INTEGER NOT NULL,visible INTEGER NOT NULL,featured INTEGER NOT NULL,seo_title TEXT NOT NULL,seo_description TEXT NOT NULL);
CREATE INDEX idx_query_taxonomy_path ON storefront_taxonomy_nodes(path);
CREATE TABLE storefront_taxonomy_node_localizations(taxonomy_node_id TEXT NOT NULL,locale TEXT NOT NULL,name TEXT NOT NULL,description TEXT NOT NULL,seo_title TEXT NOT NULL,seo_description TEXT NOT NULL,PRIMARY KEY(taxonomy_node_id,locale));
CREATE TABLE edition_taxonomy_nodes(edition_id TEXT NOT NULL,taxonomy_node_id TEXT NOT NULL,PRIMARY KEY(edition_id,taxonomy_node_id));
CREATE INDEX idx_edition_taxonomy_node ON edition_taxonomy_nodes(taxonomy_node_id,edition_id);
CREATE TABLE digital_assets(id TEXT PRIMARY KEY,edition_id TEXT NOT NULL,kind TEXT NOT NULL,current_version_id TEXT);
CREATE UNIQUE INDEX idx_query_cover_edition ON digital_assets(edition_id,kind);
CREATE TABLE asset_versions(id TEXT PRIMARY KEY,source_url TEXT);
CREATE TABLE catalog_search_documents(
 product_id TEXT PRIMARY KEY,external_book_id TEXT NOT NULL,title TEXT NOT NULL,
 subtitle TEXT NOT NULL,contributors_text TEXT NOT NULL,series_text TEXT NOT NULL,
 publisher_text TEXT NOT NULL,isbn13 TEXT NOT NULL,categories_text TEXT NOT NULL,
 keywords_text TEXT NOT NULL,description TEXT NOT NULL,
 availability TEXT NOT NULL,suppressed INTEGER NOT NULL,currency TEXT NOT NULL,
 price_minor INTEGER NOT NULL,average_rating REAL NOT NULL,review_count INTEGER NOT NULL,
 first_ingested_at TEXT NOT NULL,updated_at TEXT NOT NULL,product_created_at TEXT,product_updated_at TEXT,
 fore_bestseller_score REAL NOT NULL,fore_trending_score REAL NOT NULL,
 fore_read_score REAL NOT NULL,fore_wishlist_score REAL NOT NULL,
 fore_rating_score REAL NOT NULL,fore_noteworthy_score REAL NOT NULL
);
CREATE UNIQUE INDEX idx_search_external_book ON catalog_search_documents(external_book_id);
CREATE INDEX idx_search_popular_stable ON catalog_search_documents(fore_bestseller_score DESC,external_book_id,product_id);
CREATE INDEX idx_search_added_effective_stable ON catalog_search_documents(COALESCE(product_created_at,first_ingested_at) DESC,external_book_id DESC,product_id);
CREATE INDEX idx_search_fore_trending ON catalog_search_documents(fore_trending_score DESC);
CREATE INDEX idx_search_fore_read ON catalog_search_documents(fore_read_score DESC);
CREATE INDEX idx_search_fore_wishlist ON catalog_search_documents(fore_wishlist_score DESC);
CREATE INDEX idx_search_fore_rating ON catalog_search_documents(fore_rating_score DESC);
CREATE INDEX idx_query_title ON catalog_search_documents(title COLLATE NOCASE,product_id);
CREATE VIRTUAL TABLE catalog_search_fts USING fts5(
 product_id UNINDEXED,external_book_id,title,subtitle,contributors_text,series_text,
 publisher_text,isbn13,categories_text,keywords_text,description,
 tokenize='unicode61 remove_diacritics 2',prefix='2 3 4'
);
-- Initial build only. A copied candidate is never a serving authorization.
CREATE TRIGGER cove_query_fts_insert AFTER INSERT ON catalog_search_documents
WHEN NEW.suppressed=0
BEGIN
 INSERT INTO catalog_search_fts(product_id,external_book_id,title,subtitle,contributors_text,series_text,publisher_text,isbn13,categories_text,keywords_text,description)
 VALUES(NEW.product_id,NEW.external_book_id,NEW.title,NEW.subtitle,NEW.contributors_text,NEW.series_text,NEW.publisher_text,NEW.isbn13,NEW.categories_text,NEW.keywords_text,NEW.description);
END;
CREATE TABLE cove_query_build(singleton INTEGER PRIMARY KEY CHECK(singleton=1),state TEXT NOT NULL CHECK(state IN ('building','copied','verified')),source_snapshot TEXT NOT NULL,source_epoch TEXT,source_revision INTEGER,verified_at INTEGER,lease_token TEXT,lease_until INTEGER NOT NULL DEFAULT 0);
INSERT INTO cove_query_build(singleton,state,source_snapshot) VALUES(1,'building','15ce2ea3-17f8-4d99-9015-a78a6a3af05d');
CREATE TABLE cove_query_copy_progress(table_name TEXT PRIMARY KEY,cursor_json TEXT NOT NULL DEFAULT 'null',rows_copied INTEGER NOT NULL DEFAULT 0,complete INTEGER NOT NULL DEFAULT 0 CHECK(complete IN(0,1)));
-- An invalid or expired import lease aborts the entire batch before data.
CREATE TABLE cove_query_copy_guard(token TEXT NOT NULL,table_name TEXT NOT NULL,cursor_json TEXT NOT NULL,at_ms INTEGER NOT NULL);
CREATE TRIGGER cove_query_guard_insert BEFORE INSERT ON cove_query_copy_guard
WHEN NOT EXISTS(SELECT 1 FROM cove_query_build b JOIN cove_query_copy_progress p ON p.table_name=NEW.table_name WHERE b.singleton=1 AND b.state='building' AND b.lease_token=NEW.token AND b.lease_until>NEW.at_ms AND p.complete=0 AND p.cursor_json=NEW.cursor_json)
BEGIN
 SELECT RAISE(ABORT,'catalog query candidate lease lost');
END;
CREATE TRIGGER cove_query_guard_cleanup AFTER INSERT ON cove_query_copy_guard
BEGIN
 DELETE FROM cove_query_copy_guard;
END;
