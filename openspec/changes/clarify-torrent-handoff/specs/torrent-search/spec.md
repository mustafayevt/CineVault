## ADDED Requirements

### Requirement: Reliable manual handoff
The app SHALL prevent overlapping handoffs of the same release, allow immediate retry after a failure, and offer to copy the magnet if a browser cannot confirm receipt. The browser SHALL only open magnet links or web addresses appropriate to the selected action.

#### Scenario: Repeated activation
- **WHEN** the person submits a release twice while it is opening
- **THEN** only one request is made to the external application

#### Scenario: A browser request
- **WHEN** the browser asks to open a magnet link
- **THEN** the application asks the person to check their client and leaves the Wishlist entry unsent
