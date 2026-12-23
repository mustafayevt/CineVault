## ADDED Requirements

### Requirement: Browser track choices
Each part of a playing title SHALL offer the audio tracks and captions that the browser exposes for selection. Captions SHALL have an Off choice. Selecting a track SHALL affect only this player. The browser SHALL refresh choices for each part and leave unrelated tracks alone.

#### Scenario: A second language
- **WHEN** the person selects the second of two native audio tracks
- **THEN** that track is enabled and the previous audio track is disabled

#### Scenario: No native selector
- **WHEN** the library lists several audio streams and the browser exposes no track selector
- **THEN** the player explains the limitation and offers the original file

### Requirement: Browser format guidance
The browser player SHALL give a compatibility hint for each part using the available recorded format and local media capabilities. A probe SHALL NOT prevent direct playback. If playback fails, the current part's stream link and download SHALL remain available.

#### Scenario: A format the browser might support
- **WHEN** the browser reports uncertain support
- **THEN** the player explains the uncertainty and attempts direct playback
