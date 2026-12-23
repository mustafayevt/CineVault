## ADDED Requirements

### Requirement: Episode page
An owned episode's inline panel SHALL keep its existing controls and offer a page at `/tv/$showId/episode/$episodeId` and an Edit details action. The page SHALL name the show and episode, offer available adjacent episodes, show technical details and the NFO preview, and explain when multiple episodes share a file. Failed reads SHALL offer retry. A mismatched show and episode SHALL NOT offer editing.

#### Scenario: Two episodes share a video
- **WHEN** the user opens the first episode of a double episode
- **THEN** the page explains the shared file and offers editing that episode individually

#### Scenario: Wrong show
- **WHEN** the episode in a link belongs to another show
- **THEN** the page reports the mismatch and does not offer an edit action
