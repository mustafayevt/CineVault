## Why
A source can finish after its page was canceled, fail halfway through a feed, or return incomplete information. A Wishlist check can also outlive a changed entry. The interface needs to keep valid results, retry failures and hand the chosen release to the external app safely.

## What Changes
- End each source's ability to publish partial results when its request ends. Isolate failed tasks and count new feed items per source.
- Keep completed records from incomplete feeds and reject unusable results. Preserve known release identity when providers disagree.
- Commit each Wishlist check atomically against its original entry and keep known links on sparse updates.
- Validate the complete torrent metadata envelope and avoid overwriting pending handoffs.
- Surface actionable source failures and individual retries, and show the most recent successful contact observed on this device.

## Impact
Affected capabilities include torrent-sources, torrent-search and torrent-wishlist. Existing interfaces and the one-time responsibility notice stay in place. No schema changes.
