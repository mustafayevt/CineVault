## ADDED Requirements

### Requirement: Review library health
The library SHALL offer an on-demand health review for all titles of the current type. It SHALL identify missing files, unmatched titles, missing artwork, plot or title, missing subtitles and open movie copies. Selecting an issue SHALL replace the current search and filters with the matching titles. Counts SHALL NOT imply that the same title is counted only once across different issues.

#### Scenario: Missing poster
- **WHEN** an owner opens the health review from a filtered library and chooses missing posters
- **THEN** the full list of titles without posters opens for that library type

#### Scenario: Failed check
- **WHEN** a check fails to load
- **THEN** the review offers a retry without claiming that the library is healthy

#### Scenario: Inspect related problems
- **WHEN** the user opens Library health
- **THEN** file and matching issues, artwork, and details and subtitles appear in separate groups and a zero count is distinguishable from a failed check
