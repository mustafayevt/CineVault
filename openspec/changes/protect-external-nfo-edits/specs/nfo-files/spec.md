## ADDED Requirements

### Requirement: Protect external NFO changes

After a successful read or rewrite CineVault SHALL remember the content of the NFO by path. A later rewrite SHALL leave an externally changed or deleted target alone and report a conflict. A conflict in one name SHALL block replacement and stale-name cleanup for that unit. A file containing several episodes SHALL be protected as one unit. A file without a prior observation SHALL retain the existing ownership and backup rules.

#### Scenario: A protected file is renamed or moved
- **WHEN** CineVault renames or moves an observed NFO or its containing folder, or undoes that move
- **THEN** a rewrite at the new location still detects external changes and leaves unrelated observations alone

#### Scenario: A drive changes location
- **WHEN** a user remaps a source and another editor changes a previously observed NFO at the new path
- **THEN** the next rewrite reports a conflict and keeps the edit, including when the old and new paths use different separators

#### Scenario: Another program edits a sidecar
- **WHEN** a movie NFO was written, a user edits it outside CineVault and a scrape or manual rewrite runs
- **THEN** the edited file is preserved and preview and the rewrite report identify the external change

#### Scenario: An episode file was removed
- **WHEN** two episodes share a file which is deleted after CineVault wrote it and either episode changes
- **THEN** no automatic rewrite recreates that file

### Requirement: Resolve an external change

Read NFO SHALL accept the successfully imported file as the observed content. Explicit replacement SHALL require the same file state as the reviewed conflict, obey ownership checks, preserve an original and allow Undo. A changed version SHALL need fresh approval.

#### Scenario: The file changed after review
- **WHEN** the user requests replacement after a second external edit
- **THEN** the newer version stays intact and the user can review it again

#### Scenario: Accepting the external edit
- **WHEN** the user chooses Read NFO on a changed managed file
- **THEN** values are imported under the usual locks and the unchanged file can be written again

#### Scenario: Undo restores only part of a read
- **WHEN** Read NFO imports two external edits and one title is changed again before Undo
- **THEN** Undo protects the restored title's external edit again and leaves the later title edit and its accepted NFO intact
