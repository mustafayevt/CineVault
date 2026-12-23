## Why
The Library, Activity, Drives, Rename and picker pages repeat closely related toolbar and feedback layouts. Their mobile spacing and focus behavior differ. Virtual tables use desktop measurements on touch screens. Movie and TV actions clip or overlap at the minimum desktop size. A phone can hide the selected Settings tab and cut off the Send action in Releases.
## What Changes
Use a shared workspace toolbar, content feedback patterns and existing design tokens. Preserve action order, gestures and desktop button heights. Keep the active Settings section visible, split phone and desktop release column layouts and protect artwork controls against low contrast. Keep actions accessible at narrow widths and when labels are translated. Measure virtualized rows and sticky headers from the same density tokens as other lists.
## Impact
Visual and keyboard improvements only. No changes to saved settings, files or command semantics.
