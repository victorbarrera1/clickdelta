import { readFile, readdir } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { configJsonSchema } from '../../src/cli-core.js';
import { loadConfig } from '../../src/config.js';

describe('shipped files', () => {
  it('schema/config.schema.json matches the schema the CLI prints', async () => {
    const onDisk = JSON.parse(await readFile('schema/config.schema.json', 'utf8'));
    expect(onDisk).toEqual(configJsonSchema());
  });

  it('every example config is valid and local-only', async () => {
    const files = (await readdir('examples')).filter((file) => file.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const file of files) {
      const config = await loadConfig(`examples/${file}`);
      expect(config.allowRemote).toBe(false);
      expect(config.action).toEqual({ role: 'button', name: 'Send invite', exact: true });
    }
  });
});
