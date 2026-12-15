# Roadmap

## 0.2

- Verify Chromium in CI and record the four MCP clients in `docs/compatibility.md`.
- `--repeat <n>`: run each side several times and flag unstable counts.
- `steps[]` before the action: fill a field, pick an option, click a tab.
- A GitHub Action that runs a compare and posts the Markdown table on the pull request.

## 0.3

- Several actions per config, each with its own limits.
- Count `sendBeacon` and WebSocket messages.
- Optional login step with a storage state file that stays local.
- Firefox and WebKit through Playwright.

## Later

- A `record` command that writes a starter config from one manual click.
- An HTML report with a timeline of each side's requests.
