-- Reader signals from Open Library's public data (CC0), built offline by
-- scripts/recommendations/build_open_library_signals.py. One row per book:
--   shelved/finished  Open Library reading-log entries (want/reading/read; read)
--   rating_*          Open Library ratings; rating_bayes is smoothed toward the
--                     global mean so a handful of ratings cannot dominate
--   list_owners       accounts whose public lists include the book
--   neighbors_json    [[productId, score, accounts], ...] books listed together
--                     by at least 3 different accounts
-- No account or reader identifiers are stored.
CREATE TABLE IF NOT EXISTS recommendation_book_signals (
  product_id TEXT PRIMARY KEY NOT NULL,
  source_version TEXT NOT NULL,
  ol_works INTEGER NOT NULL DEFAULT 0,
  shelved INTEGER NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  rating_mean REAL,
  rating_bayes REAL,
  list_owners INTEGER NOT NULL DEFAULT 0,
  neighbors_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recommendation_book_signals_shelved
  ON recommendation_book_signals (shelved DESC);

-- Recommendation reads walk ranked indexes instead of scanning the catalog.
CREATE INDEX IF NOT EXISTS idx_search_recommendation_rank
  ON catalog_search_documents (sales_velocity DESC, download_count DESC);
CREATE INDEX IF NOT EXISTS idx_series_memberships_edition
  ON series_memberships (edition_id, position);
