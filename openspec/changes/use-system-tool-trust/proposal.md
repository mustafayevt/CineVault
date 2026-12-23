## Why

Installations behind a trusted organization proxy can fail when the downloader ignores certificates installed in the operating system. A second development fetch downloads the indexer again because it checks only the tools shown in Settings.

## What Changes

- Use the platform TLS trust store for tool downloads and preserve the pinned verification rules.
- Look up each requested tool directly, including the indexer service, before deciding whether to fetch it.

## Capabilities

### Modified Capabilities

- `media-info` uses system TLS trust for the verified tool installer.
- `developer-tooling` skips installed current packages unless forced.

## Impact

The shared tool downloader and fetch_tools example change. First-run downloads keep their existing triggers and destinations.
