## ADDED Requirements

### Requirement: Verify and restore a selected backup
CineVault SHALL check selected snapshots on an isolated copy before restoring and SHALL require explicit confirmation bound to the reviewed bytes. Recovery SHALL run only with exclusive ownership before the live library services start, keep a checked safety copy and leave media alone.

#### Scenario: Restore drill
- **WHEN** an owner verifies a backup
- **THEN** CineVault tests SQLite integrity and a migration to its own schema, compares recorded paths with disk and reports the result without changing the live library or the source snapshot.

#### Scenario: Confirmation is stale
- **WHEN** the selected snapshot changes after verification
- **THEN** the restore is refused and current data remains in place.

#### Scenario: Restore preferences only
- **WHEN** an owner restores the portable settings in a manual copy
- **THEN** CineVault keeps the current library and machine-specific settings, including executable paths, and restores only the supported preferences.

#### Scenario: Restore language preferences
- **WHEN** an owner restores portable preferences
- **THEN** the interface language, regional format, subtitle language, forced dialogue and hearing-impaired preferences follow the copy while provider credentials stay on the host

### Requirement: Backup policy and portability
The owner SHALL be able to select the frequency and retention of daily copies and a private host destination. A manual backup SHALL be independently portable and support optional encryption for transfer.

#### Scenario: Disconnected destination
- **WHEN** a configured backup drive is disconnected
- **THEN** the owner sees an unavailable warning and can cancel a pending restore or select a new destination without creating a replacement folder on the wrong drive

#### Scenario: Private snapshot
- **WHEN** a library backup or recovery file is created on a Unix file system with standard permissions
- **THEN** the new copy is readable only by the owner

#### Scenario: Default policy
- **WHEN** the owner has not changed the policy
- **THEN** the existing daily schedule and seven-copy retention apply, without pruning manual copies.

#### Scenario: Protected transfer
- **WHEN** a local operator supplies the wrong passphrase or a damaged encrypted copy
- **THEN** no portable backup is imported and no library data changes.

## MODIFIED Requirements

### Requirement: Daily library backup
While the desktop app or the server holds the data folder, it SHALL check a minute after start-up and then every hour whether the newest daily backup in the configured directory (default `backups` under the data folder) is older than the chosen interval (default 24 hours) or missing, and if so SHALL write a copy of `library.db` there as `library-YYYY-MM-DD.db` (the local date). The command line SHALL NOT write daily backups.

#### Scenario: First start after the update
- **WHEN** CineVault starts with a library and no daily backup
- **THEN** about a minute later `backups/library-2026-11-02.db` exists on 2 November 2026

#### Scenario: Backup is recent
- **WHEN** CineVault starts and the default schedule is active and the newest daily backup is 5 hours old
- **THEN** no backup is written until it is more than 24 hours old

#### Scenario: Server running for days
- **WHEN** the server runs on the default schedule for three days without a restart
- **THEN** a new daily backup is written each day

### Requirement: Seven daily backups kept
After a verified backup is written, CineVault SHALL keep the configured number of newest `library-YYYY-MM-DD.db` copies (seven by default) and preserve any additional copy selected for an upcoming restore. The pre-migration snapshots and every other file or folder in `backups` SHALL never be removed by this rule.

#### Scenario: Eighth backup
- **WHEN** an eighth daily backup is written with default settings and no pending restore
- **THEN** the oldest daily backup is removed and the newest seven remain

#### Scenario: Pre-migration snapshots untouched
- **WHEN** daily backups are pruned while `backups/pre-migration/` holds three snapshots
- **THEN** the three snapshots are still there

#### Scenario: Backup fails, nothing pruned
- **WHEN** a backup fails
- **THEN** no earlier daily backup is removed

#### Scenario: Late restart
- **WHEN** a scheduled restore has not yet run and a new daily copy is due
- **THEN** the reviewed copy survives retention and backups continue.
