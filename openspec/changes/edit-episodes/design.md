## Context

The TV reader already supplies episode identity, media, neighbouring links and shared-file state. The edit service maps field keys to scrape locks and rewrites NFO files in the selected format.

## Decisions

Use the existing episode URL, validate its show against the loaded episode, and keep the inline panel. Reuse the existing Save bar and navigation guard. Only changed fields with a lock key need new protection. Preserve pre-existing locks and remove only new protection when Undo succeeds. Keep NFO failures visible independently of a successful library save. The shared-video NFO writer remains responsible for grouping siblings.

## Risks

Save values and protection changes in one transaction. Use the actual lock deltas for Undo. Surface any failure and preserve the draft when a save fails. Provider comparisons must be read-only before Save. Only an explicit provider reset removes a lock. Typing a correction afterwards restores manual protection. Never replace a field with unavailable provider data.
