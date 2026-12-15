import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { UsageError } from './errors.js';
import { CONFIG_VERSION } from './version.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);

export function isLocalUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return LOCAL_HOSTS.has(host) || host.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(host);
  } catch {
    return false;
  }
}

const httpUrl = z
  .string()
  .min(1)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'must be an absolute http(s) URL');

const method = z
  .string()
  .min(1)
  .transform((value) => value.toUpperCase());

const targetSchema = z.object({
  url: httpUrl,
  label: z.string().min(1).optional(),
  mailbox: z
    .object({
      /** GET endpoint that returns JSON with the number of stored records. */
      countUrl: httpUrl,
      /** Dot path to the number inside that JSON. Default "count". */
      countField: z.string().min(1).default('count')
    })
    .optional()
});

const allowSchema = z.object({
  method,
  route: z.string().min(1),
  reason: z.string().optional()
});

const routeLimitSchema = z.object({
  method,
  route: z.string().min(1),
  max: z.number().int().min(0)
});

export const configSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.literal(CONFIG_VERSION),
    name: z.string().min(1).optional(),
    baseline: targetSchema,
    candidate: targetSchema,
    action: z.object({
      role: z.string().min(1),
      name: z.string().min(1),
      exact: z.boolean().default(true)
    }),
    done: z
      .object({
        text: z.string().min(1).optional(),
        role: z.string().min(1).optional(),
        name: z.string().min(1).optional()
      })
      .refine((done) => Boolean(done.text ?? done.role), 'done needs "text" or "role"'),
    observeMs: z.number().int().min(0).max(60_000).default(1000),
    timeoutMs: z.number().int().min(100).max(120_000).default(10_000),
    writeMethods: z.array(method).min(1).default(['POST', 'PUT', 'PATCH', 'DELETE']),
    resourceTypes: z.array(z.string().min(1)).min(1).default(['fetch', 'xhr']),
    limits: z
      .object({
        writesPerRoute: z.number().int().min(0).default(1),
        routes: z.array(routeLimitSchema).default([])
      })
      .prefault({}),
    allow: z.array(allowSchema).default([]),
    allowRemote: z.boolean().default(false)
  })
  .strict();

export type ClickDeltaConfig = z.output<typeof configSchema>;
export type ClickDeltaConfigInput = z.input<typeof configSchema>;

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  - ${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('\n');
}

export function parseConfig(input: unknown): ClickDeltaConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) {
    throw new UsageError(`Invalid config:\n${formatIssues(result.error)}`);
  }
  const config = result.data;
  if (!config.allowRemote) {
    const urls: Array<[string, string]> = [
      ['baseline.url', config.baseline.url],
      ['candidate.url', config.candidate.url]
    ];
    if (config.baseline.mailbox) urls.push(['baseline.mailbox.countUrl', config.baseline.mailbox.countUrl]);
    if (config.candidate.mailbox) urls.push(['candidate.mailbox.countUrl', config.candidate.mailbox.countUrl]);
    const remote = urls.filter(([, url]) => !isLocalUrl(url));
    if (remote.length > 0) {
      throw new UsageError(
        `Only local URLs are allowed by default (localhost, 127.0.0.1, ::1):\n${remote
          .map(([field, url]) => `  - ${field}: ${new URL(url).origin}`)
          .join('\n')}\nSet "allowRemote": true in the config if you really mean to drive a remote site.`
      );
    }
  }
  return config;
}

export async function loadConfig(path: string): Promise<ClickDeltaConfig> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new UsageError(`Cannot read config file ${path}${code ? ` (${code})` : ''}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    // The parser message can quote file content, so only the fact is reported.
    throw new UsageError(`Config file ${path} is not valid JSON`);
  }
  return parseConfig(data);
}

/** Returns a copy with baseline and candidate URLs replaced, then re-validated. */
export function withOverrides(
  config: ClickDeltaConfig,
  overrides: { baselineUrl?: string | undefined; candidateUrl?: string | undefined }
): ClickDeltaConfig {
  const next = structuredClone(config) as ClickDeltaConfigInput;
  for (const [key, url] of [
    ['baseline', overrides.baselineUrl],
    ['candidate', overrides.candidateUrl]
  ] as const) {
    if (!url) continue;
    const target = next[key];
    // A mailbox on another origin belongs to the server the override replaced.
    if (target.mailbox && originOf(target.mailbox.countUrl) !== originOf(url)) delete target.mailbox;
    target.url = url;
  }
  return parseConfig(next);
}

function originOf(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return raw;
  }
}
