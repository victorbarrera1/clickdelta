# Contributing to ClickDelta

Thanks for helping. Issues and pull requests in English or Spanish are welcome.

## Set up

```sh
npm ci
npm run build
npx playwright install chromium   # optional; without it the chromium tests are skipped
npm test
npm run demo -- --engine jsdom
npm run test:mcp
```

`CLICKDELTA_ENGINE=jsdom` runs the demo and the MCP check without a browser.

## Layout

| Path | Contents |
|---|---|
| `src/` | CLI, MCP server, comparison engine, drivers (`drivers/chromium.ts`, `drivers/jsdom.ts`) |
| `fixture/` | Synthetic invitations app with `initial`, `defective` and `fixed` variants |
| `scripts/` | `demo.ts` and `test-mcp.ts` |
| `test/unit`, `test/integration`, `test/cli`, `test/mcp` | Vitest suites |
| `examples/` | Configs and MCP client files |
| `docs/` | Architecture, configuration, report format, compatibility, roadmap |

## Branches and commits

- Branch from `develop` as `feature/<topic>` and open the pull request against `develop`. `main` only receives releases.
- One topic per commit: a fix, a feature, a test, a doc. Format: `type(scope): description` with `feat`, `fix`, `docs`, `test`, `chore` or `refactor`.
- Add or update tests for any behavior change. Keep `npm test` green.

## Rules for test data

- Use only synthetic data and local servers. No real accounts, tokens or production URLs in tests or examples.
- Reports must never contain headers, cookies, bodies or query values. If you add a field, add a test in `test/unit/engine.test.ts` that proves no value leaks.

## Reporting a client verification

If you run ClickDelta's MCP server in Claude Code, Cursor, Codex or Antigravity, open an issue with the client version, OS, whether `compare_flow` was listed, the call result and a screenshot or log. We update `docs/compatibility.md` from those reports.

## First task ideas

- `--repeat <n>`: run each side n times and flag routes whose counts differ between runs.
- A `steps` array before the action (fill a field, click a tab).
- A GitHub Action wrapper that posts the Markdown table as a PR comment.
