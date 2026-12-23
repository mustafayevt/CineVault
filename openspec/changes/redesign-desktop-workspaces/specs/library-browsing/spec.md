## MODIFIED Requirements

### Requirement: Poster grid layout and states
At medium size on desktop, posters SHALL be at least 164px wide with 18px between them, so a 1440px-wide window with the sidebar open shows six across. Other sizes SHALL remain selectable, and phones SHALL retain two readable columns at 320px. On hover a poster SHALL lift and brighten slightly and show no action buttons. A selected poster SHALL show an accent outline and check. The current poster while moving with the arrow keys SHALL show the keyboard focus ring. The arrow keys SHALL move one poster sideways and one row up or down.

#### Scenario: Select two posters
- **WHEN** the user clicks one poster and Ctrl-clicks another
- **THEN** both show the selection outline and check, and the selection bar says "2 selected"

#### Scenario: Ratings and warnings
- **WHEN** a rated title has a problem that needs attention
- **THEN** the warning takes priority over the rating on its poster caption
