# Evidence

`local/` holds the output of the checks run for release 0.1.0 on Linux, Node.js 22.23.5, with the **jsdom** engine, on 2026-12-15:

| File | Command |
|---|---|
| `tests-jsdom.txt` | `npx vitest run` (summary) |
| `demo-jsdom.txt`, `demo-jsdom.json` | `CLICKDELTA_EVIDENCE_DIR=evidence/local npm run demo -- --engine jsdom` |
| `mcp-jsdom.txt`, `mcp-jsdom.json` | `CLICKDELTA_ENGINE=jsdom CLICKDELTA_EVIDENCE_DIR=evidence/local npm run test:mcp` |
| `doctor.txt` | `clickdelta doctor` |

No Chromium evidence exists yet: the browser could not be downloaded in that environment. CI uploads its own evidence as a build artifact.
