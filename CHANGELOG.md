# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-15

### Added

- `clickdelta compare`: replays one click, found by accessible role and name, on a baseline and a candidate build and compares their `fetch`/`XHR` requests.
- Write limits per route (`limits.writesPerRoute`, `limits.routes`), an allow list for expected requests and verdicts `pass`, `fail` and `inconclusive` with exit codes 0 to 4.
- Optional record counter (`mailbox.countUrl`) that tells repeated sends from stored records.
- Route normalization that hides IDs, emails, UUIDs, tokens and query values.
- Human, Markdown and JSON reports (`clickdelta/report@1`).
- `validate`, `schema` and `doctor` commands and a published JSON Schema.
- MCP server on stdio with the `compare_flow` tool, and configs for Claude Code, Cursor, OpenAI Codex and Google Antigravity (not verified yet).
- Engines: `chromium` (Playwright, reference) and `jsdom` (experimental, no browser download).
- Synthetic invitations app with initial, defective and fixed variants, `npm run demo` and `npm run fixture`.
- Unit, integration, CLI and MCP tests, and a GitHub Actions workflow for Node.js 22 and 24.

[0.1.0]: https://github.com/victorbarrera1/clickdelta/releases/tag/v0.1.0
