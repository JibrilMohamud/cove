-- Nullable receipt: existing sessions must be freshly verified by Supabase
-- before local JWT verification is admitted. No session or grant is created.
ALTER TABLE account_sessions ADD COLUMN provider_verified_at TEXT;
