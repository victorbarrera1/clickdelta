import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HELP, runCli } from '../../src/cli-core.js';
import { chromiumInstalled } from '../../src/drivers/chromium.js';
import { VERSION } from '../../src/version.js';
import { configFor, resetAll, startAll, stopAll, type Fixtures } from '../helpers/fixtures.js';

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: { stdout: (text: string) => out.push(text), stderr: (text: string) => err.push(text) },
    stdout: () => out.join(''),
    stderr: () => err.join('')
  };
}

let fixtures: Fixtures;
let dir: string;

async function writeConfig(name: string, data: unknown): Promise<string> {
  const file = join(dir, name);
  await writeFile(file, JSON.stringify(data, null, 2));
  return file;
}

beforeAll(async () => {
  fixtures = await startAll();
  dir = await mkdtemp(join(tmpdir(), 'clickdelta-cli-'));
});
beforeEach(async () => resetAll(fixtures));
afterAll(async () => stopAll(fixtures));

describe('cli basics', () => {
  it('prints help and version', async () => {
    const a = capture();
    expect(await runCli(['--help'], a.io)).toBe(0);
    expect(a.stdout()).toBe(HELP);
    const b = capture();
    expect(await runCli(['--version'], b.io)).toBe(0);
    expect(b.stdout().trim()).toBe(VERSION);
  });

  it('no command is a usage error that still shows help', async () => {
    const c = capture();
    expect(await runCli([], c.io)).toBe(3);
    expect(c.stdout()).toContain('Usage:');
  });

  it('unknown command, option, format and engine exit with 3', async () => {
    for (const args of [['launch'], ['compare', '--nope'], ['compare', '-c', 'x.json', '-f', 'xml'], ['compare', '-c', 'x.json', '-e', 'firefox']]) {
      const c = capture();
      expect(await runCli(args, c.io)).toBe(3);
      expect(c.stderr()).toMatch(/^clickdelta: /);
    }
  });

  it('missing config file is a usage error, as JSON when asked', async () => {
    const c = capture();
    expect(await runCli(['compare', '--config', join(dir, 'missing.json'), '--format', 'json'], c.io)).toBe(3);
    const body = JSON.parse(c.stdout()) as { schemaVersion: string; error: { kind: string; message: string } };
    expect(body.schemaVersion).toBe('clickdelta/error@1');
    expect(body.error.kind).toBe('usage');
    expect(body.error.message).toMatch(/Cannot read config file/);
  });

  it('validate prints the config with defaults', async () => {
    const file = await writeConfig('ok.json', {
      version: 1,
      baseline: { url: 'http://127.0.0.1:1/' },
      candidate: { url: 'http://127.0.0.1:2/' },
      action: { role: 'button', name: 'Go' },
      done: { text: 'Done' }
    });
    const c = capture();
    expect(await runCli(['validate', '-c', file, '-f', 'json'], c.io)).toBe(0);
    expect(JSON.parse(c.stdout())).toMatchObject({ observeMs: 1000, limits: { writesPerRoute: 1 } });
  });

  it('schema prints a JSON Schema for the config', async () => {
    const c = capture();
    expect(await runCli(['schema'], c.io)).toBe(0);
    const schema = JSON.parse(c.stdout()) as { required: string[]; properties: Record<string, unknown> };
    expect(schema.required).toEqual(expect.arrayContaining(['version', 'baseline', 'candidate', 'action', 'done']));
    expect(Object.keys(schema.properties)).toContain('limits');
  });

  it('doctor reports engines as JSON', async () => {
    const c = capture();
    const code = await runCli(['doctor', '--format', 'json'], c.io);
    const body = JSON.parse(c.stdout()) as { engines: { jsdom: { installed: boolean }; chromium: { installed: boolean } } };
    expect(code).toBe(0);
    expect(body.engines.jsdom.installed).toBe(true);
    expect(typeof body.engines.chromium.installed).toBe('boolean');
  });
});

describe('cli compare (jsdom engine)', () => {
  it('exits 1 with a JSON report and writes the Markdown table', async () => {
    const file = await writeConfig('defective.json', configFor(fixtures.initial, fixtures.defective));
    const md = join(dir, 'out', 'table.md');
    const json = join(dir, 'out', 'report.json');
    const c = capture();
    const code = await runCli(['compare', '-c', file, '-e', 'jsdom', '-f', 'json', '--markdown', md, '--json', json], c.io);
    expect(code).toBe(1);
    const report = JSON.parse(c.stdout()) as { verdict: string; engine: string };
    expect(report).toMatchObject({ verdict: 'fail', engine: 'jsdom' });
    expect(await readFile(md, 'utf8')).toContain('| POST | /api/invites | 200 | 0 | 2 | +2 | 1 | over limit |');
    expect(JSON.parse(await readFile(json, 'utf8'))).toMatchObject({ verdict: 'fail' });
    expect(c.stderr()).toBe('');
  });

  it('exits 0 for the fixed variant and logs to stderr only with --verbose', async () => {
    const file = await writeConfig('fixed.json', configFor(fixtures.initial, fixtures.fixed));
    const c = capture();
    expect(await runCli(['compare', '-c', file, '-e', 'jsdom', '--verbose'], c.io)).toBe(0);
    expect(c.stdout()).toMatch(/^ClickDelta PASS/);
    expect(c.stderr()).toMatch(/\[clickdelta\] running/);
  });

  it('overrides URLs from flags and exits 2 when the page is down', async () => {
    const file = await writeConfig('fixed2.json', configFor(fixtures.initial, fixtures.fixed, { timeoutMs: 800 }));
    const c = capture();
    expect(await runCli(['compare', '-c', file, '-e', 'jsdom', '--candidate', 'http://127.0.0.1:9/'], c.io)).toBe(2);
    expect(c.stdout()).toMatch(/INCONCLUSIVE/);
  });

  it('rejects remote override URLs', async () => {
    const file = await writeConfig('fixed3.json', configFor(fixtures.initial, fixtures.fixed));
    const c = capture();
    expect(await runCli(['compare', '-c', file, '-e', 'jsdom', '--candidate', 'https://example.com/'], c.io)).toBe(3);
    expect(c.stderr()).toMatch(/Only local URLs/);
  });
});

describe.skipIf(chromiumInstalled())('cli without Chromium', () => {
  it('exits 4 with an install hint instead of a stack trace', async () => {
    const file = await writeConfig('chromium.json', configFor(fixtures.initial, fixtures.fixed));
    const c = capture();
    expect(await runCli(['compare', '-c', file, '-e', 'chromium', '-f', 'json'], c.io)).toBe(4);
    const body = JSON.parse(c.stdout()) as { error: { kind: string; hint?: string } };
    expect(body.error.kind).toBe('runtime');
    expect(body.error.hint).toMatch(/npx playwright install chromium/);
  });
});
