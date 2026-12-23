## ADDED Requirements

### Requirement: Isolated handoff files
CineVault SHALL pass only complete torrent metadata envelopes to the system handler. Repeated sends SHALL use distinct temporary files while earlier sends remain present.

#### Scenario: Handler rejects a release
- **WHEN** the system handler cannot open a new handoff
- **THEN** CineVault reports the failure, removes the rejected temporary copy and leaves earlier handoffs untouched.

### Requirement: Source health and targeted retry
The release search SHALL offer a compact list of failed sources with actionable reasons and individual retry for transient errors. It SHALL keep releases already found while retrying a single source. The indexer list SHALL distinguish the last check from the most recent locally recorded successful contact.

#### Scenario: One source times out
- **WHEN** another source returns useful releases and one times out
- **THEN** the successful rows stay visible. The user can retry the timed out source alone without restarting the search.

#### Scenario: Successful contact followed by a failed check
- **WHEN** an indexer has a previously observed successful response and then fails
- **THEN** the date of the successful contact remains visible next to the latest status. Partial answers, cancellation and failures do not move that date forward.
