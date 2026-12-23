## Context

The shell resolves light and dark modes independently of its UI colours. Current settings include a motion preference without a dedicated row in Appearance.

## Decisions

Store the palette separately from theme and scale. Retain the original colours for Classic. Apply semantic token overrides at document level and to miniature previews. Support the native keyboard interaction of a radio group. Check each light and dark combination against the common contrast matrix. Retain system motion preference by default.

## Risks

Overlay colours can diverge from the surface underneath. Use document inheritance and test sample overlays. Missing settings and unknown palette names resolve to Premiere. Explicitly saved Classic selections retain the original colours.
