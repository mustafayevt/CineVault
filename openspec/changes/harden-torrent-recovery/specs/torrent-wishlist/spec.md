## ADDED Requirements

### Requirement: A check commits to the original entry
CineVault SHALL save each check and its matches together only when the entry still has the scope and criteria the check searched for.

#### Scenario: Edited while searching
- **WHEN** the user changes or removes an entry during a check
- **THEN** the old response cannot mark the new entry checked or add obsolete matches.

#### Scenario: Write failure
- **WHEN** a match cannot be saved
- **THEN** the check timestamp remains unchanged, allowing another check.

#### Scenario: A check returns incomplete details
- **WHEN** a check returns a release already saved without its size or one of its links
- **THEN** the known values are retained and the Sent or Dismissed state is preserved. The user can retry failed checks manually before the next scheduled check.
