## Why

Episode owners need to correct a title or description without losing their work on the next Scrape (#121). A persistent address also lets them review each episode, including those sharing one file.

## What Changes

- Keep the inline episode panel and add links to an episode page and Edit details.
- Reuse the existing editor, validation, field locks, NFO writer and Undo for individual episodes.
- Explain manual protection and shared files, and report failed writes.
- Preview current provider values without writing and let users restore individual fields.

## Capabilities

### Modified Capabilities

- `title-pages` gains an episode page with adjacent episode links.
- `metadata-editing` supports editing one episode and protecting its corrections.

## Impact

The episode editor uses a read-only provider preview and an atomic episode save for values and locks. Episode edits keep the library's configured NFO format. Other episodes and watched state stay unchanged.
