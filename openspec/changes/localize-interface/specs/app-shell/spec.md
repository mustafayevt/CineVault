## MODIFIED Requirements

### Requirement: Localisation-ready text
Every user-facing string SHALL come from the string catalogue under `ui/src/i18n`, keyed by a stable id, with parameters and plural forms. The interface SHALL default to English and support Azerbaijani, French, German, Italian, Brazilian Portuguese, Spanish, Turkish and matching the system. It SHALL load translations on demand, use the selected language's plural rules and fall back to English for unavailable translations. Dates, times and numbers SHALL follow the regional format (`general.locale`, the system's by default). Every file size SHALL follow the size-units setting (`advanced.size-units`), which SHALL default to base 2 (KiB, MiB, GiB, as Explorer counts) on Windows and to base 10 (kB, MB, GB, as Finder counts) elsewhere.

#### Scenario: Sizes match Explorer on Windows
- **WHEN** the size units were never changed on Windows and a file holds 5,046,586,573 bytes
- **THEN** its size reads "4.7 GiB"

#### Scenario: Sizes match Finder on macOS
- **WHEN** the size units were never changed on macOS and a file holds 5,046,586,573 bytes
- **THEN** its size reads "5.05 GB"

#### Scenario: French text with German numbers
- **WHEN** a user chooses French and a German regional format
- **THEN** the interface uses French plurals and German number formatting

#### Scenario: System language unavailable
- **WHEN** the user chooses Match system and the webview reports no supported languages
- **THEN** CineVault opens in English and retains the preference
