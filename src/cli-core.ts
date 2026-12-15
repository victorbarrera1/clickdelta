import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { configSchema, loadConfig, withOverrides } from './config.js';
import { chromiumInstalled, createDriver, parseEngine, ENGINES } from './drivers/index.js';
import { compareFlow } from './engine.js';
import { ExitCode, RuntimeError, UsageError } from './errors.js';
import { renderHuman, renderMarkdown, type Report } from './report.js';
import { REPORT_SCHEMA, VERSION } from './version.js';

export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const FORMATS = ['human', 'json', 'markdown'] as const;
type Format = (typeof FORMATS)[number];

export const HELP = `clickdelta ${VERSION}
Replay one click on two local builds of a web app and flag extra write requests.

Usage:
  clickdelta compare --config <file> [options]   Compare baseline and candidate
  clickdelta validate --config <file>            Check a config file and print it with defaults
  clickdelta schema                              Print the config JSON Schema
  clickdelta doctor                              Check Node.js and the browser engine
  clickdelta mcp                                 Start the MCP server on stdio
  clickdelta --help | --version

Options for compare:
  -c, --config <file>       Config file (JSON). Required.
      --baseline <url>      Override baseline.url
      --candidate <url>     Override candidate.url
  -f, --format <fmt>        human (default), json or markdown, written to stdout
      --json <file>         Also write the JSON report to <file>
      --markdown <file>     Also write the Markdown table to <file> (for a PR comment)
  -e, --engine <name>       chromium (default) or jsdom (experimental, no browser download)
  -v, --verbose             Progress logs on stderr

Exit codes:
  0  pass: both runs finished and no write route went over its limit
  1  fail: the candidate went over a write limit
  2  inconclusive: control missing or ambiguous, done signal not seen, page did not load
  3  usage: bad arguments or invalid config
  4  runtime: the tool could not run (for example Chromium is not installed)
`;

function parseFormat(value: string | undefined): Format {
  const format = (value ?? 'human').toLowerCase();
  if (!(FORMATS as readonly string[]).includes(format)) {
    throw new UsageError(`Unknown format "${value}". Use one of: ${FORMATS.join(', ')}`);
  }
  return format as Format;
}

export function exitCodeFor(report: Report): ExitCode {
  if (report.verdict === 'pass') return ExitCode.Pass;
  if (report.verdict === 'fail') return ExitCode.Fail;
  return ExitCode.Inconclusive;
}

export function configJsonSchema(): unknown {
  return z.toJSONSchema(configSchema, { io: 'input', target: 'draft-2020-12' });
}

function render(report: Report, format: Format): string {
  if (format === 'json') return `${JSON.stringify(report, null, 2)}\n`;
  if (format === 'markdown') return renderMarkdown(report);
  return renderHuman(report);
}

async function writeOut(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, 'utf8');
}

function errorJson(kind: 'usage' | 'runtime', message: string, hint?: string): string {
  return `${JSON.stringify({ schemaVersion: REPORT_SCHEMA.replace('report', 'error'), error: { kind, message, ...(hint ? { hint } : {}) } }, null, 2)}\n`;
}

/** CLI entry point without process side effects; returns the exit code. */
export async function runCli(argv: string[], io: Io, startMcp?: () => Promise<void>): Promise<number> {
  let wantsJson = argv.includes('--format=json') || argv.some((arg, i) => (arg === '--format' || arg === '-f') && argv[i + 1] === 'json');
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        config: { type: 'string', short: 'c' },
        baseline: { type: 'string' },
        candidate: { type: 'string' },
        format: { type: 'string', short: 'f' },
        json: { type: 'string' },
        markdown: { type: 'string' },
        engine: { type: 'string', short: 'e' },
        verbose: { type: 'boolean', short: 'v' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean' }
      }
    });
    const command = positionals[0];
    if (values.version) {
      io.stdout(`${VERSION}\n`);
      return ExitCode.Pass;
    }
    if (values.help || command === undefined || command === 'help') {
      io.stdout(HELP);
      return command === undefined && !values.help ? ExitCode.Usage : ExitCode.Pass;
    }
    if (positionals.length > 1) throw new UsageError(`Unexpected argument "${positionals[1]}"`);
    const format = parseFormat(values.format);
    wantsJson = format === 'json';
    const log = values.verbose ? (line: string) => io.stderr(`[clickdelta] ${line}\n`) : undefined;

    switch (command) {
      case 'compare': {
        if (!values.config) throw new UsageError('compare needs --config <file>');
        const engine = parseEngine(values.engine ?? process.env.CLICKDELTA_ENGINE);
        const config = withOverrides(await loadConfig(values.config), {
          baselineUrl: values.baseline,
          candidateUrl: values.candidate
        });
        const driver = await createDriver(engine, log);
        let report: Report;
        try {
          report = await compareFlow(config, log ? { driver, log } : { driver });
        } finally {
          await driver.close();
        }
        if (values.json) await writeOut(values.json, `${JSON.stringify(report, null, 2)}\n`);
        if (values.markdown) await writeOut(values.markdown, renderMarkdown(report));
        io.stdout(render(report, format));
        return exitCodeFor(report);
      }
      case 'validate': {
        if (!values.config) throw new UsageError('validate needs --config <file>');
        const config = await loadConfig(values.config);
        io.stdout(format === 'human' ? `Config OK: ${values.config}\n${JSON.stringify(config, null, 2)}\n` : `${JSON.stringify(config, null, 2)}\n`);
        return ExitCode.Pass;
      }
      case 'schema': {
        io.stdout(`${JSON.stringify(configJsonSchema(), null, 2)}\n`);
        return ExitCode.Pass;
      }
      case 'doctor': {
        const nodeMajor = Number(process.versions.node.split('.')[0]);
        const checks = {
          version: VERSION,
          node: { version: process.versions.node, ok: nodeMajor >= 22 },
          engines: { chromium: { installed: chromiumInstalled() }, jsdom: { installed: true } },
          supportedEngines: ENGINES
        };
        if (format === 'json') io.stdout(`${JSON.stringify(checks, null, 2)}\n`);
        else {
          io.stdout(
            `clickdelta ${VERSION}\n` +
              `Node.js ${checks.node.version} ${checks.node.ok ? 'ok' : 'too old (need 22.22+)'}\n` +
              `chromium ${checks.engines.chromium.installed ? 'installed' : 'missing: run npx playwright install chromium'}\n` +
              `jsdom    available (experimental)\n`
          );
        }
        return checks.node.ok ? ExitCode.Pass : ExitCode.Runtime;
      }
      case 'mcp': {
        if (!startMcp) throw new UsageError('MCP server is not available in this build');
        await startMcp();
        return ExitCode.Pass;
      }
      default:
        throw new UsageError(`Unknown command "${command}". Run clickdelta --help`);
    }
  } catch (error) {
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      const message = (error as Error).message;
      if (wantsJson) io.stdout(errorJson('usage', message));
      io.stderr(`clickdelta: ${message}\n`);
      return ExitCode.Usage;
    }
    if (error instanceof RuntimeError) {
      if (wantsJson) io.stdout(errorJson('runtime', error.message, error.hint));
      io.stderr(`clickdelta: ${error.message}\n${error.hint ? `hint: ${error.hint}\n` : ''}`);
      return ExitCode.Runtime;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (wantsJson) io.stdout(errorJson('runtime', message));
    io.stderr(`clickdelta: unexpected error: ${message}\n`);
    return ExitCode.Runtime;
  }
}
