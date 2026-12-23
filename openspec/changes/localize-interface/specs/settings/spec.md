## MODIFIED Requirements

### Requirement: Settings outside the page
Settings without controls on the page SHALL follow the same storage rules as visible settings. Examples include the sidebar collapse choice (`shell.sidebar`) and whether the first-run setup was finished (`onboarding.completed`).

#### Scenario: Sidebar choice is a setting
- **WHEN** the user collapses the sidebar
- **THEN** `shell.sidebar` is saved in `settings.json`

## ADDED Requirements

### Requirement: Independent language and region preferences
Appearance SHALL offer separate interface language (`general.language`) and regional format (`general.locale`) controls. The interface SHALL default to English and the region to the system's. Changing either SHALL leave metadata and subtitle preferences intact.

#### Scenario: Change only interface language
- **WHEN** the user selects French in Appearance
- **THEN** the settings and shell switch to French, the application remembers the choice and all scraping preferences and the regional format stay unchanged
