import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isLocalUrl, loadConfig, parseConfig, withOverrides } from '../../src/config.js';
import { UsageError } from '../../src/errors.js';

const minimal = {
  version: 1,
  baseline: { url: 'http://127.0.0.1:4310/' },
  candidate: { url: 'http://localhost:4311/' },
  action: { role: 'button', name: 'Send invite' },
  done: { text: 'Invitation sent' }
};

describe('parseConfig', () => {
  it('applies documented defaults', () => {
    const config = parseConfig(minimal);
    expect(config.observeMs).toBe(1000);
    expect(config.timeoutMs).toBe(10000);
    expect(config.limits.writesPerRoute).toBe(1);
    expect(config.limits.routes).toEqual([]);
    expect(config.writeMethods).toEqual(['POST', 'PUT', 'PATCH', 'DELETE']);
    expect(config.resourceTypes).toEqual(['fetch', 'xhr']);
    expect(config.action.exact).toBe(true);
  });

  it('upper-cases methods in allow rules', () => {
    const config = parseConfig({ ...minimal, allow: [{ method: 'get', route: '/x' }] });
    expect(config.allow[0]?.method).toBe('GET');
  });

  it('rejects remote URLs unless allowRemote is set', () => {
    const remote = { ...minimal, candidate: { url: 'https://example.com/' } };
    expect(() => parseConfig(remote)).toThrow(UsageError);
    expect(() => parseConfig(remote)).toThrow(/candidate.url/);
    expect(parseConfig({ ...remote, allowRemote: true }).candidate.url).toBe('https://example.com/');
  });

  it('checks mailbox URLs too', () => {
    const bad = { ...minimal, baseline: { url: minimal.baseline.url, mailbox: { countUrl: 'https://example.com/count' } } };
    expect(() => parseConfig(bad)).toThrow(/baseline.mailbox.countUrl/);
  });

  it('reports every invalid field', () => {
    try {
      parseConfig({ version: 2, baseline: {}, done: {} });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(UsageError);
      const message = (error as Error).message;
      expect(message).toMatch(/version/);
      expect(message).toMatch(/baseline.url/);
      expect(message).toMatch(/action/);
    }
  });

  it('rejects a done signal without text or role', () => {
    expect(() => parseConfig({ ...minimal, done: { name: 'x' } })).toThrow(/done/);
  });

  it('rejects unknown keys', () => {
    expect(() => parseConfig({ ...minimal, observe: 5 })).toThrow(UsageError);
  });
});

describe('isLocalUrl', () => {
  it.each([
    ['http://localhost:3000', true],
    ['http://127.0.0.5/', true],
    ['http://[::1]:8080/', true],
    ['http://app.localhost/', true],
    ['https://example.com', false],
    ['file:///etc/passwd', false],
    ['not a url', false]
  ])('%s -> %s', (url, expected) => {
    expect(isLocalUrl(url)).toBe(expected);
  });
});

describe('loadConfig', () => {
  it('reads and validates a file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clickdelta-'));
    const file = join(dir, 'c.json');
    await writeFile(file, JSON.stringify(minimal));
    expect((await loadConfig(file)).action.name).toBe('Send invite');
  });

  it('explains missing files and broken JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clickdelta-'));
    await expect(loadConfig(join(dir, 'missing.json'))).rejects.toThrow(/Cannot read config file/);
    const broken = join(dir, 'broken.json');
    await writeFile(broken, '{');
    await expect(loadConfig(broken)).rejects.toThrow(/not valid JSON/);
  });
});

describe('withOverrides', () => {
  it('replaces URLs and validates again', () => {
    const config = parseConfig(minimal);
    expect(withOverrides(config, { candidateUrl: 'http://127.0.0.1:9/' }).candidate.url).toBe('http://127.0.0.1:9/');
    expect(() => withOverrides(config, { baselineUrl: 'https://example.com' })).toThrow(UsageError);
  });

  it('keeps a mailbox on the same origin and drops one on another origin', () => {
    const config = parseConfig({
      ...minimal,
      candidate: { url: 'http://127.0.0.1:4311/', mailbox: { countUrl: 'http://127.0.0.1:4311/__mailbox' } }
    });
    expect(withOverrides(config, { candidateUrl: 'http://127.0.0.1:4311/other' }).candidate.mailbox?.countUrl).toBe(
      'http://127.0.0.1:4311/__mailbox'
    );
    expect(withOverrides(config, { candidateUrl: 'http://127.0.0.1:4312/' }).candidate.mailbox).toBeUndefined();
  });
});
