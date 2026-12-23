## Context

Repeated outlines compete with the poster grid. The user wants a clear starting point and a consistent visual change across the main workflows.

## Layout study

    CineVault      ‹ ›         Search the library                 Ctrl F
    ──────────────────    ──────────────────────────────────────────────
    Library               Movies 181    TV shows 23    Collections 16   ··· Scan
    Scrape                ━━━━━━
    Rename                Filters   All    New    Scraped    Renamed   Quality ▾
    Missing titles        ┌────────────┐    ┌────────────┐    ┌────────────┐
    Drives                │         ✓  │    │         ✓  │    │         !  │
    Torrents              │  artwork   │    │  artwork   │    │  artwork   │

## Decisions

Use heading switches for major destinations and small segmented controls for local display modes. The same keyboard implementation handles both. Keep a single visible selection cue at each level. Reuse the accent from the chosen palette. Keep filter actions at their current height with quieter edges. Keep the grid and the scroll restoration calculation in sync. Use a 224px desktop sidebar, a 61px header and six medium posters per row at 1440px. Use a generated, signed poster after an image error and retry when the source changes.

Keep movie and show pages complete. The approved exception to the mock-up preserves the original fade into the window, poster, complete rating strip, visible actions, technical details, cast and season navigation. Keep tags visible and label technical summary rows with named icons, leaving every stream and file detail available. Group actions by task, preserve full release filenames and expose actionable state without requiring pointer hover. Compact layouts keep the same action order.

## Risks

Verify long translations, wrapped toolbars, missing art, focus return, full and reduced motion and touch-sized controls. Inspect light and dark modes using disposable data.
