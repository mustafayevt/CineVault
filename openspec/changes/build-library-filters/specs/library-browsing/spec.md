## ADDED Requirements

### Requirement: Build a filter visually
Library users SHALL be able to combine conditions with AND, OR and NOT, using the fields supported by the current library. The active query SHALL combine these filters with typed search and other chips before sorting, counting and paging. Saved views SHALL retain the groups.

#### Scenario: Two possible years and an exclusion
- **WHEN** the user asks for 1995 or 1998 and excludes 2160p
- **THEN** only titles in those years without that resolution are listed and can be selected

#### Scenario: Cancelling a draft
- **WHEN** a user changes a filter in the editor and cancels
- **THEN** the listing keeps its previous rules
