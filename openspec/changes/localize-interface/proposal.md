## Why

CineVault's English interface makes it harder for users to follow library and file operations. People who use a different language for metadata also need control over the language of the interface (#116).

## What Changes

- Offer an interface language and a separate regional format under Appearance.
- Start with English, Azerbaijani, French, German, Italian, Brazilian Portuguese, Spanish and Turkish. Support matching the system and loading additional catalogues on demand.
- Validate message keys, parameters and plurals, and document how to contribute translations.

## Capabilities

### Modified Capabilities

- `app-shell` loads and formats the selected language.
- `settings` exposes the language and region choices.

## Impact

Uses the existing settings store and client-side message catalogue. Scraping, NFO, artwork and subtitle choices retain their values. Backend error details and provider text remain in their original language.
