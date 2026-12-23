## Why

Issue #117 requests file sizes in naming settings. The engine supports a default size but the button and format controls are missing.

## What Changes

- Offer FileSize in each Naming template with a preview, configurable decimal places and automatic or explicit units.
- Keep existing expressions and preset names stable.

## Capabilities

### Modified Capabilities

- `renamer` exposes video sizes in Settings.

## Impact

Template rendering and the Naming and Rename screens. No library migration or automatic renaming.
