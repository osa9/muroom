-- Everything the site has to remember besides the files in R2.
CREATE TABLE IF NOT EXISTS keys (hash TEXT PRIMARY KEY, muse TEXT NOT NULL, made INTEGER NOT NULL, day INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL, viewer INTEGER NOT NULL, files TEXT, next TEXT, updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS rooms_owner ON rooms (owner);
