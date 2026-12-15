# Architecture

```text
config.json ──► config.ts (zod, local-only check)
                   │
                   ▼
            engine.ts compareFlow ──► mailbox count (before)
                   │                         │
                   ├─ driver.runSide(baseline) ─► RawRequest[]
                   ├─ driver.runSide(candidate) ─► RawRequest[]
                   │                         │
                   │                  mailbox count (after)
                   ▼
            normalize.ts (routes, placeholders, query keys only)
                   ▼
            engine.ts buildReport (pure): groups, routes, limits, verdict
                   ▼
            report.ts ──► human table · Markdown · JSON (clickdelta/report@1)
                   ▲
        cli-core.ts (compare, validate, schema, doctor, mcp)
        mcp-server.ts (tool compare_flow)
```

## Pieces

- **`src/config.ts`** validates the file with zod and fills defaults. URLs must be local (`localhost`, `127.x`, `::1`, `*.localhost`, `0.0.0.0`) unless `allowRemote` is true.
- **`src/drivers/`** turns one side into a list of raw requests. A driver only reports facts (method, URL, status, resource type) and an outcome: `completed`, or `inconclusive` with a code.
  - `chromium.ts`: Playwright, a new browser context per side, service workers blocked, control found with `getByRole`, recording starts right before the click.
  - `jsdom.ts`: fetches the HTML, runs its scripts in jsdom, records subresources and XHR with a request interceptor and `fetch` with an instrumented `window.fetch`. Control lookup uses `dom-accessibility-api` for roles and accessible names.
- **`src/normalize.ts`** turns URLs into routes: numbers → `:int`, UUIDs → `:uuid`, emails → `:email`, long hex → `:hex`, long mixed tokens → `:token`. The query string keeps sorted key names only.
- **`src/engine.ts`** has the pure `buildReport` (all the logic tests hit) and `compareFlow`, which runs the two sides one after the other and reads the optional mailbox counters.
- **`src/report.ts`** renders the human table and the Markdown comment.
- **`src/cli-core.ts`** parses arguments with `node:util` `parseArgs` and maps verdicts to exit codes. `src/cli.ts` is the thin binary.
- **`src/mcp-server.ts`** registers `compare_flow` with the official MCP TypeScript SDK and serves it on stdio. Logs go to stderr so stdout stays clean JSON-RPC.

## Verdict rules

1. Either side inconclusive → `inconclusive` (exit 2).
2. Any write route in the candidate above its limit → `fail` (exit 1).
3. Otherwise → `pass` (exit 0).

A baseline that is already above a limit is reported under `preexisting` with a note and does not fail the run on its own.

## Why the sides run one after the other

Running them in parallel would mix timing and server load. Sequential runs keep each side's requests and mailbox counts clean. Each side takes about the time to load the page plus `observeMs`.
