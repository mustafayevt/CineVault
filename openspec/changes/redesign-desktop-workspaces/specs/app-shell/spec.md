## MODIFIED Requirements

### Requirement: Custom window chrome
In the desktop app, the main window SHALL draw its own 61px title bar over the content column, with Back and Forward at the leading edge, the library search in its centre and a command palette button and the "Ctrl F" hint ("⌘ F" on macOS). On Windows and Linux the window SHALL have no native frame and SHALL draw minimize, maximize and close at the top right, with the native snap-layout flyout on maximize on Windows 11; on macOS the native traffic lights SHALL sit in the sidebar panel's top row. Dragging empty title-bar space SHALL move the window, dragging a window edge SHALL resize it, and the window SHALL NOT shrink below 1100×680. A browser has no app window; its shell follows the web-server capability's "Browser shell" and shows no window controls.

#### Scenario: Windows snap layouts
- **WHEN** the user hovers the maximize button on Windows 11
- **THEN** the native snap-layout flyout appears

#### Scenario: Linux caption buttons
- **WHEN** CineVault runs on a Linux desktop
- **THEN** no system title bar is shown, and the window's own minimize, maximize and close buttons work

#### Scenario: Search from the title bar
- **WHEN** the user types "example" into the title-bar search on the Drives page and presses Enter
- **THEN** the Library opens filtered by that text, and Esc or the clear button empties the search

#### Scenario: Minimum size
- **WHEN** the user drags the window edge to make it 800px wide
- **THEN** the window stops at 1100px wide

#### Scenario: Browser chrome
- **WHEN** the interface is served to a browser
- **THEN** the title-bar search and page header are shown without minimize, maximize or close controls

### Requirement: Sidebar destinations and counts
The sidebar SHALL group Library, Torrents and Drives above the organizer actions Scrape and Rename. Smart views SHALL include Missing titles and the pinned library views. The expanded desktop header SHALL display the brand and collapse control. Drives SHALL show free space. Settings, Activity and Theme SHALL remain in the footer under the progress card.

Scrape and Rename SHALL show waiting counts, Drives SHALL show a low-space warning, Torrents SHALL show the number of new Wishlist matches, and zero counts SHALL be hidden. Activity SHALL identify outstanding problems visually and in its accessible name. Title and picker pages SHALL keep Library selected.

#### Scenario: Counts on the nav
- **WHEN** 12 titles wait to be scraped and 71 renames are pending
- **THEN** Scrape shows "12" and Rename shows "71"

#### Scenario: New Wishlist matches
- **WHEN** a Wishlist check found 3 new matches that have not been looked at
- **THEN** Torrents shows "3", and the count goes once the Wishlist is opened

#### Scenario: Something needs attention
- **WHEN** a move did not finish
- **THEN** the Activity icon shows a warning dot and is named "Activity, 1 thing needs attention", and the dot goes once the move is resumed or rolled back

#### Scenario: Active page
- **WHEN** the user is on the Rename page
- **THEN** only the Rename item has the active fill and the gold icon

#### Scenario: A movie page belongs to the Library
- **WHEN** the user opens a movie from the grid
- **THEN** the Library item stays active

### Requirement: Floating sidebar panel
The desktop sidebar SHALL occupy 224px at the leading edge of the window, extend from top to bottom and use a section divider against the flat content column. A compact browser SHALL show a floating navigation drawer with labels instead of a permanent sidebar.

#### Scenario: Gutters
- **WHEN** the library opens with navigation expanded
- **THEN** the panel touches the window edges, its brand row aligns with the title bar and the first navigation group begins underneath it

### Requirement: Sidebar collapses to icons
The collapse button SHALL switch the sidebar between the full panel and an icon-only panel (68px wide, 76px on macOS), and the choice SHALL be kept in the `shell.sidebar` setting across restarts. Collapsed, each destination SHALL show its icon with its name and count as a tooltip, drives SHALL show as small meters and the progress card SHALL become a ring.

#### Scenario: Collapse and restart
- **WHEN** the user collapses the sidebar and restarts the app
- **THEN** the sidebar opens collapsed, and hovering the Scrape icon shows its name and count

### Requirement: Back and forward
The Back and Forward buttons in the desktop title bar SHALL move through the pages and picker pages the user visited. Going back or forward to a page SHALL return to its scroll position, while a new page SHALL open at its top. Alt+Left, Alt+Right, the keyboard's browser back and forward keys and the mouse's back and forward buttons SHALL do the same; Alt with an arrow SHALL stay with a focused text field.

#### Scenario: Back to the scrolled grid
- **WHEN** the user scrolls the Library grid, opens a movie and presses Back
- **THEN** the grid shows at the same scroll position with the same filters

#### Scenario: Nothing to go back to
- **WHEN** the app has just started on the Library
- **THEN** the Back button is disabled
