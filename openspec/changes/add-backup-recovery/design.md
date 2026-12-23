## Decisions
Use a private working copy for each drill. Verify SQLite integrity, schema, foreign keys and a trial migration there. A report describes the media paths that are missing, inaccessible or have changed size. Discard the drill. Restrict selections to known names of regular files. Manual copies include portable settings in a dedicated table, removed before installing a library. Credentials, sessions, machine commands and media are excluded. Support library and settings separately so restoring preferences does not rewind library data.

Hold the data folder owner lock for offline operations. Accept a restore only with the reviewed digest. Check it again on restart before service initialization. Take a separate verified rescue copy, then use SQLite's online backup API for a transactional replacement including WAL handling. Prevent replay of queued work. The browser cannot choose host paths and must confirm a restore with the owner's password. Keep encrypted exports local to the CLI. Passwords come from a file and never enter process arguments.

## Risks
Snapshot verification does not prove provenance. Only import copies the user trusts. Network media may be offline and the comparison reports availability, not a deletion list. A restore changes the catalogue or preferences and never rewrites media. Recovery needs room for a scratch library plus a safety copy.
