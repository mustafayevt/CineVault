## ADDED Requirements

### Requirement: Source completion closes its stream
The search and latest feed SHALL reject partial deliveries after the originating request ends. A failed source task SHALL be counted independently.

#### Scenario: Late delivery
- **WHEN** a source keeps a callback and calls it after timeout, cancellation or completion
- **THEN** the session and page receive no additional rows.

#### Scenario: Incomplete feed
- **WHEN** a feed is cut off before any complete records arrive
- **THEN** it is reported as a bad answer. A valid empty feed still counts as an answer.

#### Scenario: Mixed JSON records
- **WHEN** a source returns a valid JSON list with unreadable records alongside usable releases
- **THEN** the unreadable records are skipped and the usable ones remain. A list containing only malformed records fails the request.

#### Scenario: A later response connects duplicate rows
- **WHEN** a provider returns the hash of one row and the matching name and size of another row without a hash
- **THEN** the hash identifies the single surviving row. It retains both source lists and reports the identifier to remove. Any unrelated new rows on that page still count toward pagination.

#### Scenario: A provider supplies a usable magnet
- **WHEN** a source provides a valid link matching a row whose magnet was generated from the hash
- **THEN** the provider link takes priority. A link for a different hash is ignored.
