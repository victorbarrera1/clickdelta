#!/usr/bin/env node
/**
 * End-to-end MCP check over real stdio: spawns the built server as a child
 * process, initializes, lists tools and calls compare_flow on the demo pages.
 * Engine: CLICKDELTA_ENGINE (chromium by default, jsdom when no browser).
 * Exit 0 only when every expectation holds.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startFixture } from '../fixture/server.js';

const here = dirname(fileURLToPath(import.meta.url));
const serverEntry = resolve(here, '../src/mcp.js');
const engine = process.env.CLICKDELTA_ENGINE ?? 'chromium';
const evidenceDir = process.env.CLICKDELTA_EVIDENCE_DIR;

type Report = { verdict: string; violations: Array<{ method: string; route: string; baseline: number; candidate: number }> };

const failures: string[] = [];
const transcript: Array<{ step: string; detail: unknown }> = [];
const check = (ok: boolean, message: string) => {
  process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${message}\n`);
  if (!ok) failures.push(message);
};

const [initial, defective, fixed] = await Promise.all(
  (['initial', 'defective', 'fixed'] as const).map((variant) => startFixture({ variant }))
);
const fixtures = { initial: initial!, defective: defective!, fixed: fixed! };

const config = (candidate: typeof fixtures.fixed) => ({
  version: 1,
  name: `initial vs ${candidate.variant}`,
  baseline: { url: fixtures.initial.url, label: 'initial', mailbox: { countUrl: fixtures.initial.mailboxUrl } },
  candidate: { url: candidate.url, label: candidate.variant, mailbox: { countUrl: candidate.mailboxUrl } },
  action: { role: 'button', name: 'Send invite' },
  done: { text: 'Invitation sent' },
  observeMs: 500,
  timeoutMs: 8000,
  allow: [{ method: 'GET', route: '/api/invites/recent', reason: 'list refresh' }]
});

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverEntry],
  env: { ...process.env, CLICKDELTA_ENGINE: engine } as Record<string, string>,
  stderr: 'pipe'
});
const serverLogs: string[] = [];
transport.stderr?.on('data', (chunk: Buffer) => serverLogs.push(chunk.toString()));
const client = new Client({ name: 'clickdelta-test-mcp', version: '1.0.0' });

try {
  await client.connect(transport);
  const info = client.getServerVersion();
  transcript.push({ step: 'initialize', detail: info });
  check(info?.name === 'clickdelta', `initialize: server ${info?.name} ${info?.version}`);

  const { tools } = await client.listTools();
  transcript.push({ step: 'tools/list', detail: tools.map((tool) => tool.name) });
  check(tools.some((tool) => tool.name === 'compare_flow'), `tools/list: ${tools.map((tool) => tool.name).join(', ')}`);

  for (const [variant, expected] of [
    ['defective', { verdict: 'fail', candidate: 3 }],
    ['fixed', { verdict: 'pass', candidate: 1 }]
  ] as const) {
    await Promise.all(Object.values(fixtures).map((fixture) => fixture.reset()));
    const result = await client.callTool({ name: 'compare_flow', arguments: { config: config(fixtures[variant]), engine } });
    const report = result.structuredContent as Report | undefined;
    const post = report ? (report as unknown as { routes: Array<{ method: string; baseline: number; candidate: number }> }).routes.find((row) => row.method === 'POST') : undefined;
    transcript.push({ step: `tools/call compare_flow initial vs ${variant}`, detail: { isError: result.isError ?? false, verdict: report?.verdict, post } });
    check(
      !result.isError && report?.verdict === expected.verdict && post?.baseline === 1 && post?.candidate === expected.candidate,
      `compare_flow initial vs ${variant}: ${report?.verdict ?? 'no report'} POST ${post?.baseline ?? '?'} -> ${post?.candidate ?? '?'}` +
        (result.isError ? ` (error: ${JSON.stringify(result.content).slice(0, 200)})` : '')
    );
  }

  const bad = await client.callTool({ name: 'compare_flow', arguments: { configPath: 'missing.json', config: {} } });
  transcript.push({ step: 'tools/call compare_flow invalid arguments', detail: { isError: bad.isError } });
  check(bad.isError === true, 'compare_flow with both config and configPath returns isError');
} catch (error) {
  failures.push(`unexpected: ${(error as Error).message}`);
  process.stdout.write(`FAIL unexpected: ${(error as Error).message}\n`);
} finally {
  await client.close().catch(() => {});
  await Promise.all(Object.values(fixtures).map((fixture) => fixture.close()));
}

if (evidenceDir) {
  const file = join(evidenceDir, `mcp-${engine}.json`);
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(file, `${JSON.stringify({ engine, node: process.version, transcript, failures, serverLogs: serverLogs.join('') }, null, 2)}\n`);
  process.stdout.write(`evidence: ${file}\n`);
}
process.stdout.write(failures.length === 0 ? `MCP check passed (${engine})\n` : `MCP check failed: ${failures.length} problem(s)\n`);
if (failures.length > 0 && serverLogs.length > 0) process.stderr.write(serverLogs.join(''));
process.exitCode = failures.length === 0 ? 0 : 1;
