## ADDED Requirements

### Requirement: Collection gaps workspace
The user SHALL be able to open a list of shows and film collections with owned and missing counts, see season and episode counts for shows, inspect individual gaps, and filter the list by title. Releases with a known date after the local day SHALL appear separately from missing releases. The page SHALL work from library data without contacting providers or modifying files.

#### Scenario: Upcoming releases
- **WHEN** a show lacks one episode dated yesterday and one dated tomorrow
- **THEN** the missing list counts the first and the upcoming list shows the second with its date

#### Scenario: Missing film
- **WHEN** one film in a set of three is missing
- **THEN** the list shows two owned films and one gap, and selecting the set reveals the missing film

#### Scenario: Search a gap
- **WHEN** the user picks a missing episode with a known TMDB show and matching aired numbering
- **THEN** the user can open a scoped search or a prefilled Wishlist editor without automatically submitting anything

#### Scenario: Incomplete information
- **WHEN** an entry has no reliable provider identifier
- **THEN** the workspace does not guess the identifier or silently add a Wishlist entry

#### Scenario: Failed review
- **WHEN** the library query fails
- **THEN** a retry is offered instead of reporting an empty library
