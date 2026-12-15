# Report format

`--format json`, `--json <file>` and the MCP tool's structured content share one schema, identified by `"schemaVersion": "clickdelta/report@1"`.

| Field | Meaning |
|---|---|
| `tool` | `{ name, version }` |
| `engine` | `chromium` or `jsdom` |
| `generatedAt` | ISO time |
| `verdict` | `pass`, `fail` or `inconclusive` |
| `summary` | One line, also the first line of the human output |
| `action` | `{ role, name }` that was clicked |
| `sides.baseline`, `sides.candidate` | `label`, `page` (origin and normalized path only), `outcome`, `reason` when inconclusive (`{ code, message }`), `totals` (`requests`, `writes`, `reads`, `excluded`, `ignoredTypes`), `doneAfterMs`, `mailbox` (`before`, `after`, `created`) |
| `routes[]` | Per method and route: `kind` (`write`/`read`), `baseline`, `candidate`, `delta`, `limit`, `statuses`, `result` (`same`, `changed`, `over_limit`) |
| `groups[]` | Per method, route and status: `baseline`, `candidate`. Status is `failed` when there was no response |
| `violations[]` | Candidate routes above their limit |
| `preexisting[]` | Baseline routes already above their limit |
| `excluded[]` | Requests left out by `allow`, with counts and reason |
| `notes[]` | Plain-language notes, such as duplicates the server absorbed |

Errors with `--format json` print `{"schemaVersion":"clickdelta/error@1","kind":"usage"|"runtime","message":…,"hint":…}`.

The report never contains headers, cookies, bodies or query values.
