## Why

A German library may store Bärenbrüder (2003) as Baerenbrueder (2003). A provider that only accepts the German spelling returns no candidates for this folder (#115).

## What Changes

- Try German spelling alternatives when a German metadata search returns no results.
- Rank hits using the successful spelling and include it in the title evidence.

## Capabilities

### Modified Capabilities

- `title-matching` gains a bounded spelling fallback for German metadata searches.

## Impact

The shared interactive and batch provider search, query helpers and saved review explanations change. The Scrape page shows the successful spelling beside the score explanation. No new setting or database migration is required.
