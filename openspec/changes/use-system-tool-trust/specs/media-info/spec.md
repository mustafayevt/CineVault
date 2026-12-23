## ADDED Requirements

### Requirement: Use system trust for tool downloads
The tool installer SHALL verify HTTPS peers using the operating system trust store. It SHALL reject insecure redirects and continue to check the manifest checksum and byte limit.

#### Scenario: A trusted HTTPS endpoint
- **WHEN** a tool is served over HTTPS with a certificate trusted by the system and a matching hostname
- **THEN** installation still requires the downloaded bytes to match the pinned checksum

#### Scenario: Invalid TLS
- **WHEN** an HTTPS peer fails certificate or hostname validation
- **THEN** the tool is not installed
