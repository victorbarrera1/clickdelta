# ClickDelta

**Replay one click on two local builds of your web app and catch the extra write requests before they ship.**

[Español](README.es.md) · [Docs](docs/) · [MCP clients](examples/clients/) · License: MIT

A double-bound listener or a re-render that subscribes twice makes one click send the same `POST` three times.
Every response is `200`, the screen looks identical, and the server quietly stores one record or three.
Tests that check the screen pass. ClickDelta counts the requests.

```text
$ clickdelta compare --config examples/invites.json
ClickDelta FAIL: button "Send invite" sent POST /api/invites 1 → 3 time(s), limit 1

METHOD  ROUTE         STATUS  BASE  CAND  DELTA  LIMIT
POST    /api/invites  200     0     2     +2     1      over limit
POST    /api/invites  201     1     1     0      1      over limit

Baseline : completed | 1 write(s), 0 read(s) | records created: 1
Candidate: completed | 3 write(s), 0 read(s) | records created: 1
Excluded GET /api/invites/recent (1 -> 3): list refresh after sending
Note: candidate: 3 write request(s) but 1 record(s) created; the server absorbed 2 duplicate(s).
```

That output is real, captured with the `jsdom` engine against the bundled demo app.

## What it does

1. Opens the **baseline** and the **candidate** build in a clean session each.
2. Finds one control by its accessible role and name (`button "Send invite"`), the way a user would.
3. Records only the `fetch`/`XHR` requests sent from the click until the **done** signal appears (`"Invitation sent"`), plus a short quiet period.
4. Groups them by method, normalized route and status, and checks each write route against a limit (1 by default).
5. Optionally reads a local count endpoint before and after, so it can tell **three sends** from **three stored records**.

The verdict is `pass`, `fail` or `inconclusive`. A missing button, two buttons with the same name, a disabled button or a done signal that never shows is **inconclusive**, never a silent pass.

## Quick start

Requires Node.js 22.22 or newer.

```sh
git clone https://github.com/victorbarrera1/clickdelta.git
cd clickdelta
npm ci
npm run build
npx playwright install chromium   # once, about 150 MB; skip it and use --engine jsdom
npm run demo                      # fails the defective build, passes the fixed one
```

Try the config from this README against the demo app:

```sh
npm run fixture                                            # terminal 1: initial, defective, fixed on ports 4310-4312
node dist/src/cli.js compare --config examples/invites.json --format json   # terminal 2
```

## Configuration

```json
{
  "version": 1,
  "baseline":  { "url": "http://127.0.0.1:4310/", "mailbox": { "countUrl": "http://127.0.0.1:4310/__mailbox" } },
  "candidate": { "url": "http://127.0.0.1:4311/", "mailbox": { "countUrl": "http://127.0.0.1:4311/__mailbox" } },
  "action": { "role": "button", "name": "Send invite" },
  "done":   { "text": "Invitation sent" },
  "limits": { "writesPerRoute": 1 },
  "allow":  [{ "method": "GET", "route": "/api/invites/recent", "reason": "list refresh after sending" }]
}
```

Every field, default and the JSON Schema are in [docs/configuration.md](docs/configuration.md). `clickdelta validate` prints your config with defaults filled in. URLs must be local unless you set `"allowRemote": true`.

## CLI

| Command | What it does |
|---|---|
| `clickdelta compare -c <file>` | Run the comparison. `--format human\|json\|markdown`, `--json <file>`, `--markdown <file>` for a PR comment, `--baseline`/`--candidate` to override URLs |
| `clickdelta validate -c <file>` | Check a config and print it with defaults |
| `clickdelta schema` | Print the config JSON Schema |
| `clickdelta doctor` | Check Node.js and which engines are available |
| `clickdelta mcp` | Start the MCP server on stdio |

Exit codes: `0` pass, `1` fail, `2` inconclusive, `3` usage error, `4` runtime error. With `--format json`, errors are JSON too.

## MCP server

`clickdelta mcp` (or the `clickdelta-mcp` binary) serves one tool, **`compare_flow`**. It takes a `config` object or a `configPath`, optional `baselineUrl`/`candidateUrl` overrides and an optional `engine`. It returns the Markdown table plus the full JSON report as structured content.

Ready-to-copy configs:

| Client | File | Status |
|---|---|---|
| Claude Code | [`.mcp.json`](examples/clients/claude-code/.mcp.json) | not verified |
| Cursor | [`.cursor/mcp.json`](examples/clients/cursor/.cursor/mcp.json) | not verified |
| OpenAI Codex | [`.codex/config.toml`](examples/clients/codex/.codex/config.toml) | not verified |
| Google Antigravity | [`.agents/mcp_config.json`](examples/clients/antigravity/.agents/mcp_config.json) | not verified |

"Not verified" means nobody has run that client against this server yet. The server is tested end to end with the official MCP SDK client (`npm run test:mcp`). See [examples/clients/README.md](examples/clients/README.md) and [docs/compatibility.md](docs/compatibility.md).

## Engines

- **`chromium`** (default): Playwright with a fresh browser context per side and service workers blocked. This is the reference engine.
- **`jsdom`** (experimental): runs the page's own scripts in jsdom, no browser download. Good for CI without a browser and for simple pages. It has no layout, no cookies across requests and no service workers, so a page that depends on them can behave differently.

## Privacy

ClickDelta runs locally and sends nothing anywhere. Reports contain method, normalized route, query parameter **names** (never values), status and counts. No headers, cookies or bodies are stored. IDs, emails, UUIDs and tokens in paths become `:int`, `:email`, `:uuid`, `:hex` or `:token`. Remote URLs are refused unless you opt in.

## How it compares

| | ClickDelta | HAR diff tools (har-diff, sitespeed.io compare) | Meticulous network check | Browser "request duplicates" extensions |
|---|---|---|---|---|
| Scope | one scripted interaction, two builds | whole page loads | recorded sessions | whatever you click |
| Pass/fail on write limits per route | yes | no | on total request growth | no |
| Tells sends from stored records | yes, with a count endpoint | no | no | no |
| Runs locally, no account | yes | yes | no (hosted) | yes |
| MCP tool for coding agents | yes | no | no | no |

Details and sources in [docs/alternatives.md](docs/alternatives.md).

## Limitations

- One action per run. Multi-step flows (log in, then click) are on the [roadmap](docs/roadmap.md).
- The `chromium` engine is covered by tests that run only when Chromium is installed. In the environment where version 0.1.0 was built Chromium could not be downloaded, so those tests have not run yet. The CI workflow installs Chromium and runs them.
- Requests sent after the done signal and the quiet period (`observeMs`) are not counted.
- WebSocket messages, `sendBeacon` and requests from service workers are not counted.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). A good first task: add a `--repeat <n>` option that runs each side n times and flags flaky counts.

## License

[MIT](LICENSE) © victorbarrera1
