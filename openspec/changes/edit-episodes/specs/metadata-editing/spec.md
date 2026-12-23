## ADDED Requirements

### Requirement: Correct one episode
The episode editor SHALL offer title, original title, plot, first aired date, runtime, ratings, credits and artwork addresses when available. It SHALL let users reset one draft field, save changes to that episode with the configured NFO writer and report NFO failures separately. Save SHALL protect changed scrape fields. Undo SHALL restore previous values and remove only protection added by that edit.

#### Scenario: A protected correction
- **WHEN** a user saves a new title and plot on an episode with a locked plot
- **THEN** both corrections are protected and Undo restores both values and keeps the existing plot lock

#### Scenario: One draft field
- **WHEN** the user resets only the title after changing title and plot
- **THEN** the plot change remains and the title returns to its saved value

#### Scenario: Failed library save
- **WHEN** the library refuses the edit
- **THEN** the editor retains the draft and reports the failure

### Requirement: Restore individual provider fields
The editor SHALL compare local values with current provider data on request. It SHALL allow restoring a field and releasing its protection on Save. It SHALL retain other fields and locks, report missing provider values and allow Undo to restore values and protection atomically.

#### Scenario: Restore one protected plot
- **WHEN** the user compares provider values and chooses the plot
- **THEN** the plot and its proposed unlock appear in the draft without changing the library or any other field

#### Scenario: Provider has no title
- **WHEN** the provider returns no usable title
- **THEN** the editor reports the missing value and leaves the title unchanged

### Requirement: Edit selected episodes together
The editor SHALL validate all selected episode edits before saving any of them. It SHALL write all changes and lock updates in one database transaction and rewrite affected NFO files once per shared file after commit. It SHALL report previous values and actual lock changes for Undo.

#### Scenario: Invalid second episode
- **WHEN** an edit to the second episode is invalid
- **THEN** neither episode nor its locks or NFO files change
