## Decisions

Use the [OpenSubtitles.com REST API](https://opensubtitles.stoplight.io/docs/opensubtitles-api) with personal credentials, fixed HTTPS API destinations and a validated download origin. Never forward credentials to subtitle links or expose a link to the webview. Only send a search on explicit request. Search by provider ID or library title, episode numbers and language. When possible include the OpenSubtitles video fingerprint computed from the length and the first and last 64 KiB. Let people inspect available releases before selecting one.

New Tauri commands take a library item identifier. The service derives paths from the database and checks the source, the video and its containing directory before writing. Reject ambiguous or unavailable targets. Keep provider filenames display-only. Reject invalid language codes and responses that exceed the size limit or lack valid subtitle cues.

## File safety

Publish a flushed file from the video directory using no-clobber semantics. An interrupted transfer cannot overwrite a subtitle or change video bytes. Interruption before publication can leave an unreferenced temporary file. A published subtitle can be indexed again by Scan. Show the exact saved name so the user can remove that one sidecar in the system file manager without touching the video. After indexing, announce the change to the library. Existing automatic NFO settings govern whether CineVault updates its own NFO to include the track.
