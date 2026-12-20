-- Existing accounts retain their password and permissions.
ALTER TABLE users ADD COLUMN initial_code_hash TEXT NOT NULL DEFAULT '';
