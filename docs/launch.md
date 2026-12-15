# Launch kit

## GitHub description (under 120 characters)

Replay one click on two local builds of your web app and fail CI when it sends extra POSTs. CLI + MCP server.

## Topics

`playwright`, `network`, `regression-testing`, `duplicate-requests`, `mcp`, `mcp-server`, `ci`, `web-testing`, `frontend`, `typescript`, `accessibility-selectors`, `devtools`

## 20-second demo script

| Time | Screen | Voice or caption |
|---|---|---|
| 0–4 s | Two browser windows side by side: "initial" and "defective". Both show "Invite a teammate" | "Same screen, same button." |
| 4–8 s | Click "Send invite" in both. Both show "Invitation sent". Counters under each: POST 1 and POST 3 | "One sends once. The other sends three times. Both say success." |
| 8–13 s | Terminal: `npm run demo`. Step 1 prints `POST /api/invites: 1` and `3`, verdict FAIL | "ClickDelta replays the click and counts the writes." |
| 13–18 s | Step 2, initial vs fixed: `1` and `1`, verdict PASS | "After the fix, it passes." |
| 18–20 s | Repo name and `npx playwright install chromium && npm run demo` | "Local, open source, and an MCP tool for your agent." |

Record it with `npm run demo` (Chromium) or `npm run demo -- --engine jsdom`.

## First contributor task

Add `--repeat <n>` to `compare`: run each side n times, report min and max per route, and mark a route unstable when they differ.
