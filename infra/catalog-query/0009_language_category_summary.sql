-- Independent relational query database only, after 0008; never canonical D1.
-- Exact category facet for a single selected language (including non-content
-- language memberships, matching buildSqlFilters). The existing generation
-- seal and the fresh primary revision fence remain authoritative.
CREATE VIEW cove_query_language_category_build AS
WITH candidate AS MATERIALIZED (
 SELECT d.product_id,e.id edition_id
 FROM catalog_search_documents d CROSS JOIN products p ON p.id=d.product_id
 CROSS JOIN editions e ON e.id=p.edition_id
 WHERE p.storefront_status='active' AND p.source_name<>'upload' AND d.suppressed=0
 AND e.release_status IN ('available','preorder') AND d.availability='available'
 AND p.source_name='gutenberg' AND p.format='ebook' AND e.release_status='available'
 AND p.id>='prd_gutenberg_0' AND p.id<'prd_gutenberg_:'
), members AS MATERIALIZED (
 SELECT DISTINCT x.product_id,x.edition_id,lower(el.language_code) language
 FROM candidate x JOIN edition_languages el ON el.edition_id=x.edition_id
), counts AS (
 SELECT m.language,c.name value,count(DISTINCT m.product_id) count
 FROM members m JOIN edition_categories ec ON ec.edition_id=m.edition_id
 JOIN categories c ON c.id=ec.category_id GROUP BY m.language,c.name
), ranked AS (
 SELECT language,value,count,row_number() OVER(PARTITION BY language ORDER BY count DESC,value) position
 FROM counts
)
SELECT language,json_group_array(json_object('value',value,'count',count) ORDER BY position) categories
FROM ranked WHERE position<=40 GROUP BY language;
CREATE TABLE cove_query_language_categories(
 language TEXT PRIMARY KEY, categories TEXT NOT NULL,
 source_epoch TEXT NOT NULL, source_revision INTEGER NOT NULL
);
-- Bind the initial build to the currently sealed generation. If a later
-- publication races or this migration is only partially installed, the
-- serving lookup cannot use a stale stamp and falls back to exact live SQL.
INSERT INTO cove_query_language_categories(language,categories,source_epoch,source_revision)
SELECT v.language,v.categories,b.source_epoch,b.source_revision
FROM cove_query_language_category_build v CROSS JOIN cove_query_build b
WHERE b.singleton=1 AND b.state='verified' AND b.verified_at>0;
CREATE TRIGGER cove_query_language_categories_seal_insert BEFORE INSERT ON cove_query_language_categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN SELECT RAISE(ABORT,'immutable language category summary'); END;
CREATE TRIGGER cove_query_language_categories_seal_update BEFORE UPDATE ON cove_query_language_categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN SELECT RAISE(ABORT,'immutable language category summary'); END;
CREATE TRIGGER cove_query_language_categories_seal_delete BEFORE DELETE ON cove_query_language_categories
WHEN EXISTS(SELECT 1 FROM cove_query_build WHERE singleton=1 AND state='verified')
BEGIN SELECT RAISE(ABORT,'immutable language category summary'); END;
-- Both incremental delta and full refresh publish through this same atomic
-- build transition. A failed aggregate aborts publication rather than serving
-- a misleading revision. Old owner versions use the identical transition.
CREATE TRIGGER cove_query_language_categories_publish BEFORE UPDATE OF state ON cove_query_build
WHEN OLD.state<>'verified' AND NEW.state='verified' AND NEW.singleton=1
BEGIN
 DELETE FROM cove_query_language_categories;
 INSERT INTO cove_query_language_categories(language,categories,source_epoch,source_revision)
 SELECT language,categories,NEW.source_epoch,NEW.source_revision FROM cove_query_language_category_build;
END;
