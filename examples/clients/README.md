# MCP client configs

ClickDelta ships one MCP server over stdio, `dist/src/mcp.js` (bin `clickdelta-mcp`), with one tool: `compare_flow`.
Each folder below holds the file in the place that client reads it from, relative to your project root.

| Client | File in your project | Verification status |
|---|---|---|
| Claude Code | `.mcp.json` | not verified |
| Cursor | `.cursor/mcp.json` | not verified |
| OpenAI Codex | `.codex/config.toml` | not verified |
| Google Antigravity | `.agents/mcp_config.json` | not verified |

"Not verified" means no one has yet run that client against this server and recorded the result.
The server itself is tested with the official MCP SDK client (`npm run test:mcp`). Formats follow each client's documentation as of December 2026.

## Setup

1. Build ClickDelta once: `npm ci && npm run build`.
2. Install the browser once: `npx playwright install chromium`.
   No browser? Set `CLICKDELTA_ENGINE` to `jsdom` in the config. It runs the page's scripts without layout (experimental).
3. Copy the file for your client into your project and replace `/ABSOLUTE/PATH/TO/clickdelta` with the folder where you built ClickDelta.
   On Windows use forward slashes or escaped backslashes, for example `C:/tools/clickdelta/dist/src/mcp.js`.
4. Restart the client or reload its MCP servers. It should list the `compare_flow` tool.

Command-line alternatives:

```sh
claude mcp add --scope project clickdelta -- node /ABSOLUTE/PATH/TO/clickdelta/dist/src/mcp.js
codex mcp add clickdelta -- node /ABSOLUTE/PATH/TO/clickdelta/dist/src/mcp.js
```

## Try it

Start the demo app in another terminal with `npm run fixture`, then ask your agent:

> Use clickdelta's compare_flow with configPath "examples/invites.json".

Expected answer: FAIL, `POST /api/invites` went from 1 to 3 with a limit of 1, and the mailbox stored 1 invitation.
`examples/invites-fixed.json` should PASS with 1 → 1.

`configPath` is resolved from the server's working directory, which is usually your project root. Pass an absolute path if in doubt.

## Recording a verification

When you test a client, record in `docs/compatibility.md`: client version, operating system, whether `compare_flow` showed up, the call result, and where the evidence is (a screenshot or log).
