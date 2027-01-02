# Security policy

## Reporting a vulnerability

[Open a private GitHub Security Advisory](https://github.com/echoes666/chatgpt-codex-powertools/security/advisories/new) for suspected vulnerabilities. If private reporting is unavailable, a public issue requesting a private reporting channel can omit all vulnerability details.

Include the affected release or commit, Windows and runtime versions, impact, and minimal steps using synthetic data. Omit credentials, personal identifiers, session logs, local paths and private files. Keep reproduction details private until a fix or coordinated disclosure is ready.

## Supported versions

Security fixes target the latest stable release and the main branch. Earlier releases, forks and prerelease builds have no separate maintenance commitment. Before the first stable release, main is the supported source.

## Security boundaries

- The plugin reads local usage records and positions its UI via Windows accessibility. Search can access message text locally. It does not patch app.asar or collect telemetry.
- WebView2 panels restrict external navigation and requests. Saved service credentials use Windows user-scoped data protection. Optional sync, exports and remote services have separate data flows documented in [PRIVACY.md](PRIVACY.md).
- The source build checks pinned downloads by size and SHA-256. The release installer verifies a matching checksum before extraction, restricts archive paths, and checks plugin files before and after copying. Local executable paths are resolved during installation.
- The bootstrap is a mutable script downloaded from main. Review the saved file before running it. A matching checksum alone cannot establish publisher identity. For a separate provenance check on a downloaded release archive, run `gh attestation verify <zip> --repo echoes666/chatgpt-codex-powertools` before using the local installer option. A custom repository or local archive can supply executable code.
