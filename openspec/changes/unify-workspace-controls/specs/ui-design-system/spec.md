## ADDED Requirements

### Requirement: Consistent workspace controls
Related workspaces SHALL share the same toolbar insets, minimum height, section divider, text scale and control spacing. Actions SHALL remain accessible at the minimum desktop size and on touch screens. A virtual table SHALL use the current row and header dimensions, preserving a taller row for multi-line content.

#### Scenario: Using a touch browser
- **WHEN** a browser switches its primary pointer to touch
- **THEN** shared tables show rows at least 48px high with a 36px sticky header, without overlapping adjacent rows

#### Scenario: Movie details in a narrow desktop window
- **WHEN** a movie is viewed at 1100 by 680 pixels
- **THEN** the actions and More menu fit without horizontal page scrolling

#### Scenario: Touch actions on the Releases table
- **WHEN** a user visits the release search or feed on a phone
- **THEN** the complete Send icon and any Details icon are visible in their row and each has a 40 pixel touch target

#### Scenario: Standalone episode navigation
- **WHEN** a user opens an episode from a link on a phone
- **THEN** its playback and navigation targets use the shared button height and secondary links use at least the small button height

### Requirement: Consistent workspace feedback
Empty pages SHALL present a heading, explanation and relevant next action when available. Inline list failures SHALL expose an alert with readable detail and the existing recovery action. Loading placeholders SHALL identify their region as busy and keep the layout of the expected content.

#### Scenario: A list could not be read
- **WHEN** loading a list fails and Retry is available
- **THEN** the affected surface shows an alert with the standard Retry control and keeps unrelated workspaces usable

### Requirement: Visible settings index
On a narrow pane, the horizontal section index SHALL reveal the active entry when a user opens a deep link, changes section or resizes the window. Only the index may scroll in response to this reveal.

#### Scenario: Opening Appearance directly on a phone
- **WHEN** the settings page opens on the Appearance section on a touch screen
- **THEN** the current Appearance entry is visible in the index and the section remains at the requested reading position

### Requirement: Shared release filters
The feed and search SHALL present the same quality filters, touch targets and count formatting. Narrow panes SHALL retain access to every quality and SHALL NOT require horizontal page scrolling.

#### Scenario: A 320 pixel phone
- **WHEN** all five quality controls have counts
- **THEN** the strip fits inside the pane, wrapping long labels or large counts as needed
