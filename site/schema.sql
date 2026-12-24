-- Everything the site has to remember besides the files in R2.
CREATE TABLE IF NOT EXISTS keys (hash TEXT PRIMARY KEY, muse TEXT NOT NULL, made INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL, viewer INTEGER NOT NULL, files TEXT, next TEXT, updated INTEGER NOT NULL, size INTEGER NOT NULL DEFAULT 0, fork INTEGER NOT NULL DEFAULT 1, origin TEXT);
CREATE INDEX IF NOT EXISTS rooms_owner ON rooms (owner);
-- How often something happened on one day.
CREATE TABLE IF NOT EXISTS counts (name TEXT PRIMARY KEY, day INTEGER NOT NULL, n INTEGER NOT NULL);
