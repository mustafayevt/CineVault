## Why

A new scrape, metadata edit or background update can silently replace a sidecar a user edited in another tool. A CineVault header can remain after such an edit.

## What Changes

- Remember the bytes CineVault last read or wrote and stop automatic and manual rewrites on conflicting changes.
- Surface the conflict in preview and manual reports. Offer Read NFO and a separate explicit, undoable replacement of the reviewed version.

## Capabilities

### Modified Capabilities

- `nfo-files` protects external edits and deletions, including files containing multiple episodes.

## Impact

Adds library migration 110, changes NFO read and write services, and extends the existing NFO IPC types, preview and actions. No writer format changes.
