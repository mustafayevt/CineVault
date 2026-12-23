## MODIFIED Requirements

### Requirement: Subtitles listed
A title's technical details SHALL list embedded subtitle streams ("Embedded") and subtitle files next to the video ("{format} · external file") together, with language, flags (forced, SDH, default) and format. This view SHALL be read-only. The app SHALL offer no extraction of embedded subtitles.

#### Scenario: Embedded and external together
- **WHEN** a movie has 7 embedded subtitle streams and 2 external `.srt` files
- **THEN** its stream list shows 9 subtitles, two of them marked as external files

## ADDED Requirements

### Requirement: Manual subtitle discovery
The desktop app SHALL let a user with configured OpenSubtitles.com credentials search from a movie or episode for subtitles in a chosen language, narrow results by hearing-impaired and forced flags and choose a file. It SHALL show known matching tracks before download. Credentials SHALL be stored in the operating system credential store. Browser sessions SHALL have no access to the subtitle provider commands.

#### Scenario: Episode search
- **WHEN** a user searches for French subtitles for season 2 episode 4 of an available series
- **THEN** the search includes that series, season, episode and language and presents releases without downloading any file

#### Scenario: No credentials
- **WHEN** the subtitle provider has not been configured
- **THEN** the desktop user can configure it and no search is sent in the background

### Requirement: Safe subtitle download
A requested subtitle SHALL be a validated, bounded SRT saved alongside the selected library video with a filename derived from the video, language and applicable flags. It SHALL never replace another file or modify the video. The application SHALL report a failure if the target is unavailable or the file cannot be saved.

#### Scenario: Name already in use
- **WHEN** the requested subtitle would use an existing file's name
- **THEN** the original file remains unchanged and the user sees the conflict

#### Scenario: Success
- **WHEN** a valid French hearing-impaired subtitle is downloaded for `Summit.mkv`
- **THEN** the user sees its saved name and the external track is available to the library

### Requirement: Subtitle result order
The desktop app SHALL put fingerprint matches first, then prefer matching release names within each group, keeping provider popularity order for ties. A filename match alone SHALL NOT be labelled a verified video match.

#### Scenario: Popular result for a different release
- **WHEN** the list includes a fingerprint match, a release name matching the local file and a more popular unrelated name
- **THEN** the fingerprint match comes first, followed by the matching name and the unrelated name
