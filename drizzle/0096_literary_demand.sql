-- Books readers actually open the soundtrack for, while only an estimate
-- exists. Paid overviews are seeded from here instead of the whole catalog.
-- No reader identity is stored: one row per book, counted once per UTC day.
CREATE TABLE IF NOT EXISTS literary_demand (
 product_id TEXT PRIMARY KEY,
 edition_id TEXT NOT NULL,
 first_requested_at TEXT NOT NULL,
 last_requested_day TEXT NOT NULL,
 request_days INTEGER NOT NULL DEFAULT 1 CHECK(request_days>=1)
);
CREATE INDEX IF NOT EXISTS literary_demand_order
 ON literary_demand(first_requested_at, product_id);
