## ADDED Requirements

### Requirement: Skip current development tools
The fetch helper SHALL skip an already installed current package, including the indexer service, unless the user chooses `--force`. A missing or damaged package SHALL remain eligible for repair.

#### Scenario: Fetch indexer twice
- **WHEN** the development cache already contains the pinned indexer service and the user runs the fetch helper for it
- **THEN** the helper reports the current package without downloading it again
