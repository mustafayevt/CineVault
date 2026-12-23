## ADDED Requirements

### Requirement: Workspace hierarchy
Library and Torrents SHALL distinguish their main destinations from local display options using a shared heading switch. A selected destination SHALL have an underline as well as a text colour change. Each destination SHALL retain its accessible name. Local filters SHALL remain keyboard accessible and show a distinct active state.

#### Scenario: Navigate between destinations
- **WHEN** the user moves a heading switch with arrows, Home or End
- **THEN** the requested view is selected, the corresponding control receives focus while mounted and only the active option participates in tab navigation

#### Scenario: Desktop and compact title pages
- **WHEN** a user opens a movie or show
- **THEN** the existing backdrop fades into the page and the poster, ratings, metadata, action group and all movie or season details remain available at every width

### Requirement: Unavailable grid artwork
A failed grid image SHALL give way to generated artwork for the current title. A changed image key SHALL retry delivery. This fallback SHALL NOT change the saved artwork, duplicate the accessible title or move the selected row.

#### Scenario: A drive returns with new artwork
- **WHEN** a previously failed poster is replaced by a different cached image
- **THEN** the new artwork loads in the same frame

### Requirement: Technical summaries and keyboard actions
Title pages SHALL retain all available tags and expose technical categories with accessible names on their icons. The movie summary SHALL keep video, audio, subtitle and file information visible at standard desktop sizes. Complete technical values SHALL be available on expansion. Title and selection toolbars SHALL offer one tab stop with Left, Right, Home and End movement.

#### Scenario: Browse title actions by keyboard
- **WHEN** focus is on the first toolbar action and the user presses End
- **THEN** the last available control receives focus and its action is not invoked

#### Scenario: Inspect an audio track
- **WHEN** the user expands the technical card
- **THEN** every available track remains accessible even if the summary lists only the first tracks

## MODIFIED Requirements

### Requirement: Radius scale with nesting
Radii SHALL come from the scale 4 (badges, tags, checkboxes, segments, key caps, small thumbnails), 6 (buttons, fields, toolbar filter chips, nav and menu items), 10 (cards, posters, menus, toasts), 14 (navigation drawer, selection bar, dialogs, preview panels) and 999 (pills and round controls). A shape nested in another SHALL have a radius no larger than the outer radius minus the padding between them.

#### Scenario: Progress card in the panel
- **WHEN** the progress card sits 8px inside the 14px navigation drawer
- **THEN** its radius is at most 6px

### Requirement: Gold only where it guides
The one accent, champagne gold, SHALL be used only for the brand mark's frame and tittle, the active page indicator, rating stars, progress bars, primary buttons, the selection (selected rows, checks, the current row's left mark, the selected destination's underline and navigation marker) and a focused field's border. Links, the New marker, drive bars, chips and segments SHALL NOT be gold; an active chip and the sidebar count pills SHALL use the gold tint. Each screen SHALL have at most one primary button.

#### Scenario: Scrape page buttons
- **WHEN** the Scrape page shows "Scrape with this" next to a bulk accept button
- **THEN** only "Scrape with this" is gold and the other is a raised default button

### Requirement: Component sizes are fixed
Components SHALL keep fixed sizes from the size tokens: buttons 28px (small 24, large 32 for the dialog and commit steps only), icon buttons 28×28, fields 30px (34 for the main search), local mode segments 24px in a 2px-padded track, primary heading switches at least 36px tall, chips 24px, tags and badges 18px, nav items 32px, table rows 34px with 30px headers, and menu items 28px. Chips and buttons on one row SHALL share a centre line. On a touch screen in the browser version the touch sizes of "Touch targets" SHALL replace these.

#### Scenario: Toolbar row
- **WHEN** the Library toolbar shows chips and a button on one row
- **THEN** the chips are 24px, the button 28px, and their centres line up

### Requirement: Surface ladder
The UI SHALL use one ladder of coordinated surfaces per palette and theme: window (page and title bar), card (cards, fields, docked panes), raised (default buttons), active (hover, selected segment, active nav item), pressed, and floating (everything that floats, with its own hover step), plus a well colour for fields inside a floating surface. The floating surface SHALL be the lightest in the light theme, and a card and a docked pane SHALL use the same step.

#### Scenario: Card and docked pane
- **WHEN** a card and the Scrape page's candidate pane are shown together
- **THEN** both use the card surface

#### Scenario: Field inside a dialog
- **WHEN** the permanent-delete dialog shows its title list and its confirmation field
- **THEN** both use the well colour

### Requirement: One floating recipe
Everything that floats (navigation drawer, menus, popovers, selection bar, tooltips, toasts, the dialog, artwork previews) SHALL use the floating surface, a 1px edge and the one floating shadow from the tokens. The desktop sidebar, page content and docked panes SHALL stay flat, with no shadow and no radius against the window. Overlays SHALL stay distinct from the underlying page.

#### Scenario: Menu and selection bar
- **WHEN** the Move to… menu opens above the selection bar
- **THEN** both have the same surface, edge and shadow
