-- Per-reader listening adaptation (skips, stops, completions) for signed-in
-- readers. Guests keep theirs on the device; nothing is stored for them.
-- Account erasure removes rows through the profiles foreign key cascade.
CREATE TABLE IF NOT EXISTS matching_adaptation (
 user_id TEXT PRIMARY KEY REFERENCES profiles(user_id) ON DELETE CASCADE,
 state_json TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
