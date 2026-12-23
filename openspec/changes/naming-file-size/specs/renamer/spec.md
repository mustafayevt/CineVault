## ADDED Requirements

### Requirement: File size in naming settings
Each of the movie folder, movie file and episode templates SHALL offer a FileSize token. It SHALL use video bytes once per part, exclude covered disc markers, and default to decimal GB with two places. Each insertion SHALL support GB, GiB, MB, MiB or automatic decimal units and zero through three decimal places.

#### Scenario: Existing profile
- **WHEN** a legacy filesize expression is read for 21474836480 bytes
- **THEN** its preview remains 21.47 GB

#### Scenario: Selected unit
- **WHEN** the user adds a FileSize in GiB with one decimal for that same item
- **THEN** the preview shows 20.0 GiB and no file is renamed by editing the template
