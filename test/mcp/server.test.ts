import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from '../../src/mcp-server.js';
import { configFor, resetAll, startAll, stopAll, type Fixtures } from '../helpers/fixtures.js';

let fixtures: Fixtures;
let client: Client;

beforeAll(async () => {
  fixtures = await startAll();
  const server = createServer({ defaultEngine: 'jsdom' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});
beforeEach(async () => resetAll(fixtures));
afterAll(async () => {
  await client.close();
  await stopAll(fixtures);
});

describe('MCP server', () => {
  it('lists compare_flow with an input schema', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(['compare_flow']);
    const schema = tools[0]?.inputSchema as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['config', 'configPath', 'engine']));
  });

  it('returns a failing report for the defective build', async () => {
    const result = await client.callTool({ name: 'compare_flow', arguments: { config: configFor(fixtures.initial, fixtures.defective) } });
    expect(result.isError ?? false).toBe(false);
    const report = result.structuredContent as { verdict: string; engine: string; violations: unknown[] };
    expect(report.verdict).toBe('fail');
    expect(report.engine).toBe('jsdom');
    const [markdown] = result.content as Array<{ type: string; text: string }>;
    expect(markdown?.text).toContain('### ClickDelta FAIL');
  });

  it('passes for the fixed build and accepts URL overrides', async () => {
    const config = configFor(fixtures.initial, fixtures.defective);
    const result = await client.callTool({
      name: 'compare_flow',
      arguments: { config, candidateUrl: fixtures.fixed.url }
    });
    expect((result.structuredContent as { verdict: string }).verdict).toBe('pass');
  });

  it('reports bad input as a tool error, not a crash', async () => {
    const both = await client.callTool({ name: 'compare_flow', arguments: { config: {}, configPath: 'x.json' } });
    expect(both.isError).toBe(true);
    const invalid = await client.callTool({ name: 'compare_flow', arguments: { config: { version: 9 } } });
    expect(invalid.isError).toBe(true);
    expect(JSON.stringify(invalid.content)).toMatch(/Invalid config/);
  });

  it('refuses allowRemote configs unless the server enables it', async () => {
    const config = { ...configFor(fixtures.initial, fixtures.fixed), allowRemote: true };
    const result = await client.callTool({ name: 'compare_flow', arguments: { config } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toMatch(/only drives local URLs/);
  });

  it('rejects an unknown engine through schema validation', async () => {
    const result = await client.callTool({
      name: 'compare_flow',
      arguments: { config: configFor(fixtures.initial, fixtures.fixed), engine: 'firefox' }
    });
    expect(result.isError).toBe(true);
  });
});
