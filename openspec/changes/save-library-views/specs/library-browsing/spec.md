## ADDED Requirements

### Requirement: Named dynamic library views
A user SHALL be able to save, update and remove named views, pin or unpin them, and reopen a saved search from the library or sidebar. Each view SHALL retain its library type, search, filters, sort keys, grid or table, poster size and column choices. Reopening SHALL query the current library. Removing a view SHALL leave titles unchanged.

#### Scenario: Reuse a table
- **WHEN** a user opens a saved movie table after using a different TV layout
- **THEN** the movie filters, search, visible columns and multi-sort return and the TV layout is preserved

#### Scenario: A changing library
- **WHEN** a newly scanned title fits a pinned view
- **THEN** the title appears the next time that view is opened

#### Scenario: Local storage refuses changes
- **WHEN** the device cannot save the view
- **THEN** the user sees the failure and the last successfully saved list is preserved
