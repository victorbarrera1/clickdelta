#!/usr/bin/env node
/**
 * 20-second demo: the same click on two identical-looking screens.
 *   1. initial vs defective -> must FAIL (POST /api/invites 1 -> 3)
 *   2. initial vs fixed     -> must PASS (1 -> 1)
 * Exits 0 only when the detector gets both right. Engine: --engine or
 * CLICKDELTA_ENGINE (chromium by default; jsdom needs no browser download).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseConfig } from '../src/config.js';
import { createDriver, parseEngine } from '../src/drivers/index.js';
import { compareFlow } from '../src/engine.js';
import { RuntimeError } from '../src/errors.js';
import { renderMarkdown, type Report } from '../src/report.js';
import { startFixture, type RunningFixture } from '../fixture/server.js';

const argEngine = process.argv.indexOf('--engine');
let engine: ReturnType<typeof parseEngine>;
try {
  engine = parseEngine(argEngine > -1 ? process.argv[argEngine + 1] : process.env.CLICKDELTA_ENGINE);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(3);
}
const evidenceDir = process.env.CLICKDELTA_EVIDENCE_DIR;
const out = (line = '') => process.stdout.write(`${line}\n`);

const [initial, defective, fixed] = await Promise.all(
  (['initial', 'defective', 'fixed'] as const).map((variant) => startFixture({ variant }))
);
const all = [initial!, defective!, fixed!];

function config(candidate: RunningFixture) {
  return parseConfig({
    version: 1,
    name: `initial vs ${candidate.variant}`,
    baseline: { url: initial!.url, label: 'initial', mailbox: { countUrl: initial!.mailboxUrl } },
    candidate: { url: candidate.url, label: candidate.variant, mailbox: { countUrl: candidate.mailboxUrl } },
    action: { role: 'button', name: 'Send invite' },
    done: { text: 'Invitation sent' },
    observeMs: 500,
    timeoutMs: 8000,
    limits: { writesPerRoute: 1 },
    allow: [{ method: 'GET', route: '/api/invites/recent', reason: 'list refresh after sending' }]
  });
}

function screen(report: Report, side: 'baseline' | 'candidate'): string {
  const data = report.sides[side];
  const posts = report.routes.find((row) => row.method === 'POST' && row.route === '/api/invites');
  const count = side === 'baseline' ? posts?.baseline : posts?.candidate;
  const mailbox = data.mailbox && 'created' in data.mailbox ? data.mailbox.created : '?';
  const seen = data.outcome === 'completed' ? '"Invitation sent"' : `(${data.reason?.code})`;
  return `${data.label.padEnd(9)} screen: ${seen.padEnd(17)} POST /api/invites: ${count ?? 0}   invitations stored: ${mailbox}`;
}

let driver;
try {
  driver = await createDriver(engine);
} catch (error) {
  await Promise.all(all.map((fixture) => fixture.close()));
  if (error instanceof RuntimeError) {
    process.stderr.write(`${error.message}\n${error.hint ? `hint: ${error.hint}\n` : ''}or run the demo with: npm run demo -- --engine jsdom\n`);
    process.exit(4);
  }
  throw error;
}

const results: Array<{ step: string; expected: string; report: Report; ok: boolean }> = [];
try {
  out(`ClickDelta demo · engine ${engine}`);
  out('Same button, same confirmation. Does the new build send more requests?');
  for (const [step, candidate, expected] of [
    ['1. initial vs defective', defective!, 'fail'],
    ['2. initial vs fixed', fixed!, 'pass']
  ] as const) {
    await Promise.all(all.map((fixture) => fixture.reset()));
    const report = await compareFlow(config(candidate), { driver });
    const post = report.routes.find((row) => row.method === 'POST' && row.route === '/api/invites');
    const ok =
      report.verdict === expected &&
      post?.baseline === 1 &&
      post?.candidate === (expected === 'fail' ? 3 : 1) &&
      candidate.postsReceived() === (expected === 'fail' ? 3 : 1);
    results.push({ step, expected, report, ok });
    out();
    out(`${step}`);
    out(`  ${screen(report, 'baseline')}`);
    out(`  ${screen(report, 'candidate')}`);
    out(`  server saw ${candidate.postsReceived()} POST(s) on ${candidate.variant}`);
    out(`  verdict: ${report.verdict.toUpperCase()} (expected ${expected.toUpperCase()}) ${ok ? 'ok' : 'UNEXPECTED'}`);
  }
  out();
  out('PR comment for step 1:');
  out(renderMarkdown(results[0]!.report));
} finally {
  await driver.close();
  await Promise.all(all.map((fixture) => fixture.close()));
}

if (evidenceDir) {
  await mkdir(evidenceDir, { recursive: true });
  const file = join(evidenceDir, `demo-${engine}.json`);
  await writeFile(file, `${JSON.stringify(results.map(({ step, expected, ok, report }) => ({ step, expected, ok, report })), null, 2)}\n`);
  out(`evidence: ${file}`);
}

const good = results.length === 2 && results.every((result) => result.ok);
out(good ? 'Demo passed: the detector caught the duplicate and cleared the fix.' : 'Demo FAILED: the detector did not behave as expected.');
process.exitCode = good ? 0 : 1;
