-- Book profiles built offline from public catalog data
-- (scripts/recommendations/build_book_profiles.py). One row per book:
--   neighbors_json  [[productId, score], ...] most similar books, best first
--   facets_json     {y: year, ys: year source, f: form, m: distinctive moods,
--                    s: subject terms, l: language} used to explain similarity
--   vector          base64 int8 text vector for reader taste profiles
-- No reader data is stored here.
CREATE TABLE IF NOT EXISTS recommendation_book_profiles (
  product_id TEXT PRIMARY KEY NOT NULL,
  model_version TEXT NOT NULL,
  neighbors_json TEXT NOT NULL DEFAULT '[]',
  facets_json TEXT NOT NULL DEFAULT '{}',
  vector TEXT,
  updated_at TEXT NOT NULL
);
