## ADDED Requirements
### Requirement: Command palette
The shell SHALL provide a command palette with searchable navigation, pinned library views, settings shortcuts and the theme action. The palette SHALL open with Ctrl+K or Command+K on macOS and SHALL respect metadata-only mode and existing modal dialogs.

#### Scenario: Jump with the keyboard
- **WHEN** the user opens the palette, types part of a destination and presses Enter
- **THEN** CineVault opens the highlighted destination

#### Scenario: Cancel
- **WHEN** the user presses Escape in the palette
- **THEN** it closes without changing the active page or library filters
