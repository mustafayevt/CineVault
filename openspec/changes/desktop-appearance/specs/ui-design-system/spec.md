## ADDED Requirements

### Requirement: Coordinated palettes
Appearance SHALL offer selectable palette previews, including the existing Classic palette. Selection SHALL update the application immediately without changing the theme mode, motion or zoom. Light and dark variants SHALL follow the chosen mode and meet the design system's contrast requirements.

#### Scenario: Existing settings
- **WHEN** a valid palette is stored
- **THEN** the window retains the selected palette, including Classic

#### Scenario: No palette preference
- **WHEN** the user has never selected a palette
- **THEN** the default Premiere palette pairs neutral charcoal surfaces with a gold accent in dark mode and a light neutral canvas with bronze controls in light mode

#### Scenario: Change the system theme
- **WHEN** the system changes from light to dark with system mode selected
- **THEN** the palette retains its identity and changes to its dark variant

#### Scenario: Keyboard operation
- **WHEN** the user selects a palette with the keyboard
- **THEN** it applies immediately and remains selected on restart
