-- Last NFO content read or written. Shared episode files have one observation per path.
CREATE TABLE nfo_revision (
    path TEXT PRIMARY KEY NOT NULL,
    digest TEXT NOT NULL
) WITHOUT ROWID;
