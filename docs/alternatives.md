# Alternatives and why ClickDelta exists

Research done in December 2026.

## The problem in the wild

[EquipQR issue #708](https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/708) describes duplicate Supabase requests found by reading a 947-request trace by hand. Every response was successful, so nothing flagged them. That is the case ClickDelta targets: duplicates that do not error.

## Existing tools

| Tool | What it does | Gap ClickDelta fills |
|---|---|---|
| HAR diff tools such as `har-diff`, `har-compare` (npm) and sitespeed.io's compare | Diff two recorded HAR files | No scripted action, no pass/fail per route, records whole page loads with headers and bodies |
| Meticulous network check | Fails a PR when recorded sessions send at least 20% more fetch/XHR requests | Hosted service, totals instead of per-route write limits |
| Chrome "request duplicates" extensions | Highlight repeated requests while you browse | Manual, no baseline, no CI |
| [microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) | Gives an agent a browser | General browser control; counting and comparing requests is left to the agent |
| [anupreet-birr/pr-cinema](https://github.com/anupreet-birr/pr-cinema) | PR review tooling (its README could not be read during the research because of rate limits) | Not compared in detail |

## What makes ClickDelta different

1. One scripted interaction, found by accessible role and name, on two builds.
2. Write limits per route, so extra reads can be allowed while one extra write fails.
3. An optional record counter that separates "sent three times" from "stored three times".
4. Inconclusive is its own verdict, so a broken selector never passes.
5. Local, open source, no account, and privacy by default.
6. The same engine behind a CLI with exit codes and an MCP tool for coding agents.
