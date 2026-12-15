import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const JSON_CONFIGS = [
  'examples/clients/claude-code/.mcp.json',
  'examples/clients/cursor/.cursor/mcp.json',
  'examples/clients/antigravity/.agents/mcp_config.json'
];

describe('client configs', () => {
  it.each(JSON_CONFIGS)('%s starts the stdio server', async (file) => {
    const config = JSON.parse(await readFile(file, 'utf8'));
    const server = config.mcpServers.clickdelta;
    expect(server.command).toBe('node');
    expect(server.args).toEqual(['/ABSOLUTE/PATH/TO/clickdelta/dist/src/mcp.js']);
    expect(server.env.CLICKDELTA_ENGINE).toBe('chromium');
  });

  it('the Codex config names the same server', async () => {
    const toml = await readFile('examples/clients/codex/.codex/config.toml', 'utf8');
    expect(toml).toContain('[mcp_servers.clickdelta]');
    expect(toml).toContain('args = ["/ABSOLUTE/PATH/TO/clickdelta/dist/src/mcp.js"]');
  });
});
