# Backup and recovery

## Choose what to keep

Open **Settings → Backups → Manage backups**. The default schedule keeps seven daily library copies while the desktop app or server runs. You can choose an interval of 1–30 days and retain 1–90 scheduled copies. After startup CineVault checks once a minute has passed and again every hour. Missed intervals result in one fresh snapshot.

**Back up now** makes a separate manual copy with preferences. Manual, imported, pre-migration and safety copies are outside scheduled retention. Review them periodically. The desktop owner can choose a new parent folder. CineVault creates its own subfolder there. Earlier backups stay in place. On a headless server use the local command line to change folders.

| Scope | What is restored |
| --- | --- |
| Library and metadata | Catalogue, sources, metadata, History and Undo as of the snapshot. Unfinished jobs are canceled to prevent replay. |
| Portable preferences and profiles | Naming, artwork naming, selected metadata, language and appearance preferences. The library and host paths stay in place. |
| Naming profiles and rules | Rename profiles and rules, naming options and artwork filenames. Other preferences stay in place. |

Daily copies contain only the library. Manual and safety copies support all three choices. Restore one scope at a time. The backups contain private information including media paths and History. Keep them somewhere private. They exclude the media files, external NFO files, artwork files, system credentials, provider secret stores, sign-in files and server sessions.

## Test a restore

1. Choose a snapshot. Only use backups from a source you trust. A database integrity check cannot establish provenance.
2. Choose **Verify and compare**. A disposable copy is migrated to this version, compared with a fresh schema and checked for SQLite and foreign key errors. The report compares the recorded filenames and known sizes against disk. Disconnected drives can show as missing or inaccessible. This check cannot detect an edit that keeps the same size.
3. Stop here for a drill. To restore, choose a scope, confirm the review and select **Restore on next restart**. The browser requires the current owner password. Finish or stop running tasks before restarting. Use **Cancel restore** if you change your mind.
4. Restart the desktop app or server. CineVault checks the selected bytes again under the exclusive library lock. It writes and verifies a separate rescue copy before changing live data. If the selection changed, verification fails or there is no space for that copy, recovery stops. Check Activity after startup. To reverse a successful restore, repeat the process using its rescue copy and the same scope.

A library restore rewinds the catalogue, including changes made after scheduling the restore. It leaves media files where they are. Check library folders before scanning, especially on a new machine. The restored History cannot undo file operations performed after the original backup.

## Local commands and portable transfers

Stop the app and server first. The CLI uses the resolved CineVault data folder and refuses to compete with a running instance. It prints JSON. Use the exact name from `list` or `create`.

```sh
cinevault backup list
cinevault backup configure --interval-days 2 --keep 10 --destination /mnt/private-backups
cinevault backup create
cinevault backup verify "$name"
cinevault backup restore "$name" --scope library --confirm-digest "$digest"
```

Read the report and set `digest` to its full SHA-256 value before restoring. The CLI restores immediately. Choose `library`, `settings` or `profiles`. Run `cinevault backup cancel` to cancel an existing restart request first.

To transfer a backup, create a private passphrase file on each computer using a secure editor. Keep it separate from the backup. Use a random passphrase of 12–4096 bytes. One trailing newline is ignored. Losing the passphrase makes recovery of that encrypted export impossible.

```sh
cinevault backup export "$name" /mnt/transfer/library.cvenc --password-file /private/passphrase
cinevault backup import /mnt/transfer/library.cvenc --password-file /private/passphrase
```

The import creates a new local copy. Verify the returned name before restoring. For a trusted plaintext snapshot use `cinevault backup import /path/to/copy.db`. Do not copy an open library by hand. Its newest changes may still be in SQLite's write-ahead log.

Encrypted exports use Argon2id and XChaCha20-Poly1305. They authenticate the complete snapshot in memory, so they support up to 256 MiB. Encryption applies only to the exported file. Scheduled copies, local manual copies, imported copies and working files are plaintext. Use encrypted storage for those. Verification and manual recovery support library files up to 16 GiB, settings up to 4 MiB and schema versions from 100 through this build. Allow room for scratch databases and a rescue copy. If the current library cannot be read to create a rescue copy, preserve the data folder and follow the [manual daily recovery procedure](../README.md#backups).
