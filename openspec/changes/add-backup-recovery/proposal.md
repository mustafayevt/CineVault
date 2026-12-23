## Why
A daily library snapshot already exists. People need to know whether a copy is usable, how it differs from their current files, and how to recover without hand-editing a live SQLite library.

## What Changes
- Add a Backups section with a retention policy, manual copies, verification and a restart-based restore wizard.
- Add offline CLI recovery and portable, optionally encrypted exports.
- Keep current daily defaults and the offline recovery procedure.

## Impact
- Affected specs include data-storage.
- Affected code includes the backup service, database, startup, CLI, IPC, desktop, browser and Settings. No schema migration.
