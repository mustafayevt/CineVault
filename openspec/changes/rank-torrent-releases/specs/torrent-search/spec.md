## ADDED Requirements

### Requirement: Reusable release preferences
Users SHALL be able to save and select device-local release profiles for resolution, source, codec, HDR, audio, size and seeders. Excluded groups SHALL be hidden. The interface SHALL disclose matches, mismatches and unknown values. The current sort SHALL determine the order of ties. With no selected profile, existing result order and handoff behavior SHALL remain unchanged.

#### Scenario: Missing evidence
- **WHEN** a profile requests a codec and a seeder minimum and a release lacks a seeder count
- **THEN** that criterion is shown as unknown and the release is not a full match

#### Scenario: A blocked release group
- **WHEN** the profile excludes a matching group
- **THEN** its releases are hidden until the user clears or changes the profile

#### Scenario: Storage fails
- **WHEN** preferences cannot be saved
- **THEN** the editor preserves the draft and shows the failure
