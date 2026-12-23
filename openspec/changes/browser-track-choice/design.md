## Context

A native video element exposes different track lists across browsers. Recorded MediaInfo labels may lack a profile, level or complete codec identifier.

## Decisions

Keep original direct playback and let the browser report selectable tracks. Observe track changes and rebuild the controls with each part. Treat codec probes as guidance. Only show an explicit decode failure when the player reports an error. Use the existing signed-in media routes and provide no file paths in the playlist.

## Risks

Do not infer the index of a native track from a scanned stream. Browsers may omit unsupported tracks and expose metadata tracks separately. Keep descriptive and metadata tracks untouched. Do not equate support for a container with support for the streams it holds.
