-- Narrow covering paths for the recovery query database only.
CREATE INDEX idx_query_visible_documents ON catalog_search_documents(availability,suppressed,product_id,price_minor,currency,fore_bestseller_score,external_book_id);
CREATE INDEX idx_query_scope_product ON products(id,storefront_status,source_name,format,edition_id);
CREATE INDEX idx_query_scope_edition ON editions(id,release_status,publisher_id);
CREATE INDEX idx_query_scope_category ON categories(id,name);
CREATE INDEX idx_query_selected_product ON products(edition_id,storefront_status,source_name,format,id,public_id,source_external_id);
ANALYZE idx_query_visible_documents;
ANALYZE idx_query_scope_product;
ANALYZE idx_query_scope_edition;
ANALYZE idx_query_scope_category;
ANALYZE idx_query_selected_product;
