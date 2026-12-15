# Configuration

The JSON Schema is in [`schema/config.schema.json`](../schema/config.schema.json) and `clickdelta schema` prints it. `clickdelta validate -c file.json` shows your config with every default filled in.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `version` | `1` | required | Config format version |
| `name` | string | none | Shown in reports |
| `baseline.url`, `candidate.url` | URL | required | Pages to open. Local only unless `allowRemote` |
| `baseline.label`, `candidate.label` | string | `baseline`, `candidate` | Names in reports |
| `*.mailbox.countUrl` | URL | none | Local endpoint that returns a JSON count of stored records. Dropped when `--baseline`/`--candidate` moves that side to another origin |
| `*.mailbox.countField` | string | `count` | Field to read in that JSON |
| `action.role` | ARIA role | required | Role of the control to click, for example `button`, `link`, `menuitem` |
| `action.name` | string | required | Accessible name of the control |
| `action.exact` | boolean | `true` | Exact name match. `false` allows a case-insensitive substring match |
| `done.text` | string | one of text or role | Text that appears when the action has finished |
| `done.role` + `done.name` | string | | Or a role and name that appears |
| `observeMs` | 0–60000 | `1000` | Extra time to keep recording after the done signal |
| `timeoutMs` | 100–120000 | `10000` | Max wait for the page, the control and the done signal |
| `writeMethods` | string[] | `POST PUT PATCH DELETE` | Methods counted as writes |
| `resourceTypes` | string[] | `fetch xhr` | Request types that are recorded |
| `limits.writesPerRoute` | integer | `1` | Max write requests per route for one action |
| `limits.routes[]` | `{method, route, max}` | `[]` | Per-route limits. `route` takes `*` (one segment) and `**` (the rest) |
| `allow[]` | `{method, route, reason?}` | `[]` | Requests left out of the comparison, listed under "Excluded" |
| `allowRemote` | boolean | `false` | Allow non-local URLs. The MCP server also needs `CLICKDELTA_MCP_ALLOW_REMOTE=1` |

## Routes

Routes are normalized before counting, so `/api/items/42?token=abc` becomes `/api/items/:int?token`. Write `limits.routes` and `allow` entries with the normalized form. The report shows the exact routes it saw.

## Inconclusive codes

| Code | Meaning |
|---|---|
| `navigation_failed` | The page did not load |
| `control_not_found` | No visible control with that role and name |
| `control_ambiguous` | More than one control matched |
| `control_disabled` | The control was disabled |
| `done_not_observed` | The done signal did not appear before `timeoutMs` |

## Environment variables

| Variable | Effect |
|---|---|
| `CLICKDELTA_ENGINE` | Default engine for the CLI and the MCP server: `chromium` or `jsdom` |
| `CLICKDELTA_MCP_ALLOW_REMOTE` | Set to `1` to let the MCP tool run configs with `allowRemote: true` |
| `CLICKDELTA_FIXTURE_PORT` | First port for `npm run fixture` (default 4310) |
| `CLICKDELTA_EVIDENCE_DIR` | Where `npm run demo` and `npm run test:mcp` write evidence JSON |
