ALTER TABLE hosts ADD COLUMN local_boot TEXT NOT NULL DEFAULT ''
    CHECK (local_boot IN ('', 'windows', 'ubuntu'));
