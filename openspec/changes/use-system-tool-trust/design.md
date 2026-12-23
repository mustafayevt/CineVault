## Context

The app already uses the system TLS backend in its HTTP client. The synchronous tools downloader has a separate certificate source and the fetch helper checks a Settings-only list.

## Decisions

Use the workspace HTTP client with native TLS in the tool installer. Keep HTTPS and redirect restrictions, byte limits, checksums, cancellation and staged installation. Plain HTTP remains limited to the loopback tests. Use per-tool status for each selected package and keep Settings unchanged.

## Risks / Trade-offs

The synchronous client belongs on a blocking worker. Test the installer with local fixtures only. Trust in TLS never replaces the checksum checks.
