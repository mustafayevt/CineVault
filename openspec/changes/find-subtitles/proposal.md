## Why

When a movie or episode lacks a subtitle track, people currently have to leave CineVault, identify a matching release and safely name and place the downloaded file themselves.

## What Changes

- Allow desktop users to set up OpenSubtitles.com with their own credentials and search explicitly from a movie or episode.
- Show known tracks and missing language coverage, and let users choose a release, language, forced dialogue or hearing-impaired subtitles.
- Download a selected SRT beside the library video without replacing any existing file and refresh the title.

Automatic downloads, embedded track extraction, transcription, translation, timing edits, browser and CLI writes, and changing video files are outside this change.

## Capabilities

### Modified Capabilities

- `media-info` allows a separate, opt-in desktop subtitle finder while keeping technical details read-only.

## Impact

Uses the operating system credential store, the OpenSubtitles.com REST service and desktop commands. Changes are additive and limited to new subtitle sidecars.
