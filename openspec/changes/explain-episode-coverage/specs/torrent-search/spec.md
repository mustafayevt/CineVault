## ADDED Requirements
### Requirement: Inspect episode coverage
The Torrents page SHALL allow a user to inspect known missing episodes covered by a release, known episodes already held and gaps remaining across the show without sending the release to a client.

#### Scenario: Partial range
- **WHEN** a user inspects episodes 1 through 3 of a season where the library holds episode 1 and lacks episodes 2 through 4
- **THEN** the comparison lists 2 and 3 as additions, 1 as held and 4 as remaining

#### Scenario: Unknown range
- **WHEN** a release has no identified episode span
- **THEN** the table makes no claim about which episodes it adds

#### Scenario: Incomplete provider coverage
- **WHEN** a show has a local episode and no provider episode list
- **THEN** the episode counts as held but cannot by itself complete a season in the Wishlist
