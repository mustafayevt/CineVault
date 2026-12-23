## ADDED Requirements

### Requirement: Natural language filter suggestions
Spotlight SHALL show a selectable, editable filter query for recognized English requests without replacing title search. It SHALL leave unsupported searches untouched and SHALL generate no external requests to interpret text.

#### Scenario: Select filters
- **WHEN** a person chooses the suggestion for "4k movies after 2010 under 100 minutes"
- **THEN** the library opens movies with the 2160p, year and runtime conditions

#### Scenario: Keep the literal search
- **WHEN** the person submits the same words without selecting the suggestion
- **THEN** the original title search runs
