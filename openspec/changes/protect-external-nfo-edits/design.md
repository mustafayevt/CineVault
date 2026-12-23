## Context

Movie, show, season, set and episode writers share the target writer. An episode video may carry several episodes in one document. Names dropped from settings may be moved to trash.

## Goals / Non-Goals

Protect observed external edits at the shared writer and preserve foreign-file rules. No file watcher or change to exported XML is required.

## Decisions

- Store SHA-256 of the actual bytes by platform-normalized path. A size or timestamp alone can miss an edit. Record successfully parsed input with its database update and record successful writes using the bytes written. Older libraries initially have no observations. Keep the existing first-write policy, including a recoverable original and foreign-file protection.
- Carry observations with the library when it moves a file or folder, including Undo and folder moves identified on rescan. Use the same normalized keys as the reader and keep both observations if the destination already has one.
- Record which imported items each NFO supplied. Undo restores metadata and matching observations in one transaction. If any episode from a shared file is restored, protect that file again. For older undo records without item links, restore matching observations conservatively if any item is restored.
- Check the whole set of targets before changing any name. The replacement approval identifies the reviewed paths and on-disk versions. A later edit invalidates it. A shared episode file is one review unit.
- Explain the conflict inline and in action reports. Offer a deliberate replacement via the existing action toast. Reuse the undo journal and preserve the external original on disk. Read NFO imports file values under existing lock rules.

## Risks / Trade-offs

File replacement and updates to the database cannot be one transaction. A lost observation can require another review. An external rename the library cannot identify starts untracked. No cross-process filesystem lock can exclude a simultaneous third-party writer.
