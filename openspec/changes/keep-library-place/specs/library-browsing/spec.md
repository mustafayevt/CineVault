## ADDED Requirements

### Requirement: Return to the active library selection
Returning by Back to the same library history entry and query SHALL recover the selected titles, active title and range anchor still present in the listing. A previously focused grid or table SHALL recover focus unless a different control has taken it. Selection SHALL remain local to this window and SHALL NOT be restored from unresolved rows or from another listing.

#### Scenario: Continue a range
- **WHEN** a user selects two movies with Shift, opens the current movie and goes Back
- **THEN** the current movie is visible, both movies remain selected and Shift extends from the original anchor

#### Scenario: A title was removed
- **WHEN** the library no longer contains a selected title
- **THEN** no other title takes its place in the selection

#### Scenario: Results change order while loading
- **WHEN** a loaded page and its selection index disagree on the ID at the same position, even with the same number of titles
- **THEN** the grid and table stop selection actions and offer a retry instead of acting on a different title

#### Scenario: No active child
- **WHEN** the current poster scrolls outside the rendered rows
- **THEN** the grid does not identify a missing element as its active descendant

### Requirement: Usable narrow library
The Library SHALL fit the type switch above its action row on a 320 px wide phone, keep the actions accessible, and fit two posters across at that width. A generated title SHALL remain readable above its copies badge.

#### Scenario: Narrow phone
- **WHEN** a user views movies on a 320 px wide phone
- **THEN** all three types and Scan are visible and the first two posters are side by side
