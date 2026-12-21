# Compatibility

Status values: **verified** (run and recorded with evidence), **failed**, **pending** (not run yet).

## MCP clients

| Client | Config file | Version | OS | Tool listed | Call result | Evidence | Status |
|---|---|---|---|---|---|---|---|
| Claude Code | `.mcp.json` | not run | – | – | – | – | pending |
| Cursor | `.cursor/mcp.json` | not run | – | – | – | – | pending |
| OpenAI Codex | `.codex/config.toml` | not run | – | – | – | – | pending |
| Google Antigravity | `.agents/mcp_config.json` | not run | – | – | – | – | pending |
| MCP TypeScript SDK client 1.32.2 (stdio) | spawned by `npm run test:mcp` | 1.32.2 | Linux | yes | fail 1→3 and pass 1→1 as expected | `evidence/local/mcp-jsdom.json`, CI artifact `evidence-node-22` | verified with jsdom and, in CI, with Chromium |

Config formats follow each client's documentation as read in December 2026: Claude Code project `.mcp.json`, Cursor `.cursor/mcp.json`, Codex `.codex/config.toml` (trusted projects only), Antigravity workspace `.agents/mcp_config.json`.

## Engines

| Engine | Status |
|---|---|
| jsdom 31.3.0 | verified on Linux, Node.js 22.23.5: unit, integration, CLI and MCP tests pass |
| Chromium through Playwright 1.66.0 | verified in GitHub Actions (ubuntu-latest, Node.js 22 and 24, run 49575565219 on 2026-12-15): 89 tests pass, including the 11 Chromium tests; the Chromium demo and the MCP check pass |

## Node.js

Node.js 22.22 or newer (jsdom 31 requires it). Tested on 22.23.5. CI is set to run 22 and 24.
