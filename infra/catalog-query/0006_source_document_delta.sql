-- Canonical D1 only. Install using the reviewed exclusive-owner migration process.
-- The existing revision counter remains authoritative. A missing revision in
-- this bounded journal means a structural change or expired history, requiring
-- the existing full verified rebuild. No private content is copied here.
CREATE TABLE cove_query_document_delta(
 revision INTEGER PRIMARY KEY CHECK(revision>0),
 product_id TEXT NOT NULL
);
DROP TRIGGER cove_query_catalog_search_documents_update;
CREATE TRIGGER cove_query_catalog_search_documents_update BEFORE UPDATE ON catalog_search_documents
BEGIN
 UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1;
 INSERT INTO cove_query_document_delta(revision,product_id)
 SELECT revision,OLD.product_id FROM cove_query_revision
 WHERE singleton=1 AND OLD.rowid IS NEW.rowid AND OLD.product_id IS NEW.product_id
 AND OLD.external_book_id IS NEW.external_book_id;
 DELETE FROM cove_query_document_delta WHERE revision <= (SELECT revision-4096 FROM cove_query_revision WHERE singleton=1);
END;
