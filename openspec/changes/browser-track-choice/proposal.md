## Why

Some movies have several languages, subtitles or versions. A browser may decode just one audio track or fail to play the file. People need to see what their current browser can select and keep access to the original.

## What Changes

- Offer native audio and caption track choices for each playing part.
- Show a short compatibility hint using the recorded format and this browser's capabilities.
- Keep signed-in stream and download links available for each part.

## Capabilities

### Modified Capabilities

- `playback` gains per-part browser track selection and compatibility hints.

## Impact

The existing playlist response includes per-part media summaries. This requires no additional media scan, provider access, background processing or file writes.
