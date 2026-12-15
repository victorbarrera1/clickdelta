import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadConfig, parseConfig, withOverrides, type ClickDeltaConfig } from './config.js';
import { createDriver, parseEngine, ENGINES } from './drivers/index.js';
import { compareFlow } from './engine.js';
import { RuntimeError, UsageError } from './errors.js';
import { renderMarkdown } from './report.js';
import { VERSION } from './version.js';

/** Everything the server prints goes to stderr; stdout belongs to the MCP protocol. */
const log = (line: string) => process.stderr.write(`[clickdelta-mcp] ${line}\n`);

export const compareFlowInput = {
  config: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Inline ClickDelta config object (same schema as the config file). Use this or configPath.'),
  configPath: z.string().min(1).optional().describe('Path to a ClickDelta JSON config file, relative to the server working directory.'),
  baselineUrl: z.string().optional().describe('Override baseline.url (must be local unless remote is enabled on the server).'),
  candidateUrl: z.string().optional().describe('Override candidate.url (must be local unless remote is enabled on the server).'),
  engine: z.enum(ENGINES as unknown as [string, ...string[]]).optional().describe('chromium (default) or jsdom (experimental).')
};

type CompareFlowArgs = {
  config?: Record<string, unknown> | undefined;
  configPath?: string | undefined;
  baselineUrl?: string | undefined;
  candidateUrl?: string | undefined;
  engine?: string | undefined;
};

export interface ServerOptions {
  /** Default engine when the call does not pick one. */
  defaultEngine?: string;
  /** Allow configs with allowRemote: true. Off unless CLICKDELTA_MCP_ALLOW_REMOTE=1. */
  allowRemote?: boolean;
}

async function resolveConfig(args: CompareFlowArgs, options: ServerOptions): Promise<ClickDeltaConfig> {
  if ((args.config === undefined) === (args.configPath === undefined)) {
    throw new UsageError('Pass exactly one of "config" or "configPath".');
  }
  const base = args.config !== undefined ? parseConfig(args.config) : await loadConfig(args.configPath ?? '');
  const config = withOverrides(base, { baselineUrl: args.baselineUrl, candidateUrl: args.candidateUrl });
  if (config.allowRemote && !options.allowRemote) {
    throw new UsageError('This server only drives local URLs. Start it with CLICKDELTA_MCP_ALLOW_REMOTE=1 to allow "allowRemote".');
  }
  return config;
}

export function createServer(options: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: 'clickdelta', version: VERSION });

  server.registerTool(
    'compare_flow',
    {
      title: 'Compare one click on two builds',
      description:
        'Runs the same interaction (click a control found by ARIA role and accessible name, wait for a done signal, ' +
        'observe for a window) on a baseline and a candidate URL, each in a fresh browser context. Groups the requests ' +
        'by method, normalized route and status, and fails when the candidate sends more write requests to a route than ' +
        'the limit. Returns a Markdown table and the versioned JSON report. Verdict: pass, fail or inconclusive.',
      inputSchema: compareFlowInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    async (args: CompareFlowArgs) => {
      try {
        const config = await resolveConfig(args, options);
        const engine = parseEngine(args.engine ?? options.defaultEngine);
        log(`compare_flow ${engine}: ${config.name ?? config.action.name}`);
        const driver = await createDriver(engine, log);
        try {
          const report = await compareFlow(config, { driver, log });
          return {
            content: [
              { type: 'text' as const, text: renderMarkdown(report) },
              { type: 'text' as const, text: JSON.stringify(report, null, 2) }
            ],
            structuredContent: report as unknown as Record<string, unknown>
          };
        } finally {
          await driver.close();
        }
      } catch (error) {
        const kind = error instanceof UsageError ? 'usage' : 'runtime';
        const hint = error instanceof RuntimeError && error.hint ? `\nhint: ${error.hint}` : '';
        log(`compare_flow ${kind} error: ${(error as Error).message.split('\n')[0]}`);
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `clickdelta ${kind} error: ${(error as Error).message}${hint}` }]
        };
      }
    }
  );

  return server;
}

/** Connects a server to stdin/stdout and resolves when the client disconnects. */
export async function startStdioServer(options: ServerOptions = {}): Promise<void> {
  const server = createServer({
    allowRemote: options.allowRemote ?? process.env.CLICKDELTA_MCP_ALLOW_REMOTE === '1',
    defaultEngine: options.defaultEngine ?? process.env.CLICKDELTA_ENGINE ?? 'chromium'
  });
  const transport = new StdioServerTransport();
  const closed = new Promise<void>((resolve) => {
    transport.onclose = () => resolve();
    process.stdin.once('end', () => resolve());
  });
  await server.connect(transport);
  log(`ready (version ${VERSION})`);
  await closed;
  await server.close().catch(() => {});
}
