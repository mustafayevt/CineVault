## Decisions
Keep a scoped handle for early callbacks and retire it on success, failure, timeout and cancellation. Attribute a failed task to its original source. Compute contributions under the merge lock. Preserve explicit identity when a supplied link disagrees.

Compare the checked Wishlist entry with the stored row within the same write transaction as the check result and matches. If the user changed the entry, discard the result. Existing manual retries and six-hour intervals still apply. Only a complete bounded metadata envelope is handed to the external app, under a fresh filename. Preserve older temporary files on failure.

## Verification
Use synthetic source tasks, disposable SQLite libraries and loopback-only fixtures. Do not contact public sources.

## Source health
Keep a bounded list of successful response timestamps by source id in local storage. Use the indexer check timestamp only when its state is working. A completed title-search provider response also qualifies, including an empty result. Ignore late replies after cancellation. The existing retry transport targets a specific provider, preserving other results.
