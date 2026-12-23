## Decisions
Use an inset hairline, a 48px desktop minimum header, an adaptive narrow inset and wrapping for wide action groups. Keep lean single-row picker variants and separate content hierarchy for detail pages. Share typographic treatments for full-page and inline states. Use semantic alert and status roles and the existing button and skeleton components.

The virtualizer must receive numeric row and header heights. Read the current CSS variables once on mount and after a change of the root touch attribute. Respect explicitly taller rows. Keep artwork legible over dark or light backgrounds, and verify minimum desktop and touch layouts.

## Alternatives
A global style overriding arbitrary headings, buttons and flex boxes would also affect unrelated controls. Shared components provide a smaller and more testable boundary.

## Verification
The screenshot harness measures actual browser geometry for toolbar insets, menu reachability, active Settings entries and touch-sized rows. Observe index and active-entry widths to handle both resizing and translations. Reveal only the clipped portion of the active index entry, leaving page scroll and keyboard focus untouched.
