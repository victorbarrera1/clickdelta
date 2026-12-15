import type { ClickDeltaConfig } from './config.js';
import type { Driver, RawRequest, SideRun } from './drivers/types.js';
import { displayPage, normalizeUrl, routeMatches } from './normalize.js';
import type { GroupRow, MailboxSummary, Report, RouteRow, SideReport, Verdict, Violation } from './report.js';
import { REPORT_SCHEMA, VERSION } from './version.js';

export interface NormalizedRequest {
  method: string;
  route: string;
  status: string;
  resourceType: string;
}

export interface SideData {
  run: SideRun;
  mailbox?: MailboxSummary | { error: string };
}

const key = (method: string, route: string) => `${method} ${route}`;

export function normalizeRequests(requests: RawRequest[], pageUrl: string): NormalizedRequest[] {
  const origin = new URL(pageUrl).origin;
  return requests.map((request) => ({
    method: request.method.toUpperCase(),
    route: normalizeUrl(request.url, origin).route,
    status: request.status === null ? 'failed' : String(request.status),
    resourceType: request.resourceType
  }));
}

interface Partitioned {
  counted: NormalizedRequest[];
  excluded: NormalizedRequest[];
  ignoredTypes: number;
}

function partition(requests: NormalizedRequest[], config: ClickDeltaConfig): Partitioned {
  const types = new Set(config.resourceTypes);
  const counted: NormalizedRequest[] = [];
  const excluded: NormalizedRequest[] = [];
  let ignoredTypes = 0;
  for (const request of requests) {
    if (!types.has(request.resourceType)) {
      ignoredTypes += 1;
      continue;
    }
    const allowed = config.allow.some((rule) => rule.method === request.method && routeMatches(rule.route, request.route));
    (allowed ? excluded : counted).push(request);
  }
  return { counted, excluded, ignoredTypes };
}

function limitFor(config: ClickDeltaConfig, method: string, route: string): number {
  const specific = config.limits.routes.find((rule) => rule.method === method && routeMatches(rule.route, route));
  return specific ? specific.max : config.limits.writesPerRoute;
}

function countBy<T>(items: T[], keyOf: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}

function sideReport(label: string, page: string, data: SideData, parts: Partitioned, writeMethods: Set<string>): SideReport {
  const writes = parts.counted.filter((request) => writeMethods.has(request.method)).length;
  const report: SideReport = {
    label,
    page: displayPage(page),
    outcome: data.run.outcome,
    totals: {
      requests: parts.counted.length,
      writes,
      reads: parts.counted.length - writes,
      excluded: parts.excluded.length,
      ignoredTypes: parts.ignoredTypes
    }
  };
  if (data.run.reason) report.reason = data.run.reason;
  if (data.run.doneAfterMs !== undefined) report.doneAfterMs = data.run.doneAfterMs;
  if (data.mailbox) report.mailbox = data.mailbox;
  return report;
}

/** Pure part of the engine: turns two recorded runs into a report. */
export function buildReport(
  config: ClickDeltaConfig,
  engine: string,
  baseline: SideData,
  candidate: SideData,
  now: Date = new Date()
): Report {
  const writeMethods = new Set(config.writeMethods);
  const base = partition(normalizeRequests(baseline.run.requests, config.baseline.url), config);
  const cand = partition(normalizeRequests(candidate.run.requests, config.candidate.url), config);
  const actionLabel = `${config.action.role} "${config.action.name}"`;

  // Groups: method + route + status.
  const groupKey = (request: NormalizedRequest) => `${request.method}\u0000${request.route}\u0000${request.status}`;
  const baseGroups = countBy(base.counted, groupKey);
  const candGroups = countBy(cand.counted, groupKey);
  const groupKeys = [...new Set([...baseGroups.keys(), ...candGroups.keys()])].sort();
  const groups: GroupRow[] = groupKeys.map((entry) => {
    const [method = '', route = '', status = ''] = entry.split('\u0000');
    return { method, route, status, baseline: baseGroups.get(entry) ?? 0, candidate: candGroups.get(entry) ?? 0 };
  });

  // Routes: method + route, with status breakdown and the write rule.
  const routeKey = (request: NormalizedRequest) => key(request.method, request.route);
  const routeKeys = [...new Set([...base.counted.map(routeKey), ...cand.counted.map(routeKey)])].sort();
  const violations: Violation[] = [];
  const preexisting: Violation[] = [];
  const routes: RouteRow[] = routeKeys.map((entry) => {
    const sample = [...base.counted, ...cand.counted].find((request) => routeKey(request) === entry);
    const method = sample?.method ?? '';
    const route = sample?.route ?? '';
    const inBase = base.counted.filter((request) => routeKey(request) === entry);
    const inCand = cand.counted.filter((request) => routeKey(request) === entry);
    const kind = writeMethods.has(method) ? 'write' : 'read';
    const limit = kind === 'write' ? limitFor(config, method, route) : null;
    const row: RouteRow = {
      method,
      route,
      kind,
      baseline: inBase.length,
      candidate: inCand.length,
      delta: inCand.length - inBase.length,
      limit,
      statuses: {
        baseline: Object.fromEntries(countBy(inBase, (request) => request.status)),
        candidate: Object.fromEntries(countBy(inCand, (request) => request.status))
      },
      result: inCand.length === inBase.length ? 'same' : 'changed'
    };
    if (limit !== null) {
      const violation = { action: actionLabel, method, route, limit, baseline: row.baseline, candidate: row.candidate };
      if (row.candidate > limit) {
        row.result = 'over_limit';
        violations.push({ side: 'candidate', ...violation });
      }
      if (row.baseline > limit) preexisting.push({ side: 'baseline', ...violation });
    }
    return row;
  });

  const excludedKeys = [...new Set([...base.excluded.map(routeKey), ...cand.excluded.map(routeKey)])].sort();
  const excluded = excludedKeys.map((entry) => {
    const sample = [...base.excluded, ...cand.excluded].find((request) => routeKey(request) === entry);
    const method = sample?.method ?? '';
    const route = sample?.route ?? '';
    const rule = config.allow.find((item) => item.method === method && routeMatches(item.route, route));
    const item: Report['excluded'][number] = {
      method,
      route,
      baseline: base.excluded.filter((request) => routeKey(request) === entry).length,
      candidate: cand.excluded.filter((request) => routeKey(request) === entry).length
    };
    if (rule?.reason) item.reason = rule.reason;
    return item;
  });

  const sides = {
    baseline: sideReport(config.baseline.label ?? 'baseline', config.baseline.url, baseline, base, writeMethods),
    candidate: sideReport(config.candidate.label ?? 'candidate', config.candidate.url, candidate, cand, writeMethods)
  };

  const notes: string[] = [];
  for (const [name, side] of Object.entries(sides)) {
    const mailbox = side.mailbox;
    if (mailbox && 'created' in mailbox && side.totals.writes > mailbox.created) {
      notes.push(
        mailbox.created === 0
          ? `${name}: ${side.totals.writes} write request(s) but no record created; check that mailbox.countUrl belongs to the same server.`
          : `${name}: ${side.totals.writes} write request(s) but ${mailbox.created} record(s) created; the server absorbed ${
              side.totals.writes - mailbox.created
            } duplicate(s).`
      );
    }
  }
  for (const item of preexisting) {
    notes.push(`baseline already exceeds the limit on ${item.method} ${item.route} (${item.baseline} > ${item.limit}).`);
  }

  let verdict: Verdict;
  let summary: string;
  const inconclusive = [sides.baseline, sides.candidate].filter((side) => side.outcome === 'inconclusive');
  if (inconclusive.length > 0) {
    verdict = 'inconclusive';
    summary = inconclusive
      .map((side) => `${side.label} did not finish (${side.reason?.code ?? 'unknown'})`)
      .join('; ');
  } else if (violations.length > 0) {
    verdict = 'fail';
    summary = violations
      .map((item) => `${item.action} sent ${item.method} ${item.route} ${item.baseline} → ${item.candidate} time(s), limit ${item.limit}`)
      .join('; ');
  } else {
    verdict = 'pass';
    const writes = (side: SideReport) => side.totals.writes;
    summary = `${actionLabel}: ${writes(sides.baseline)} → ${writes(sides.candidate)} write request(s), within limits`;
  }

  const report: Report = {
    schemaVersion: REPORT_SCHEMA,
    tool: { name: 'clickdelta', version: VERSION },
    engine,
    generatedAt: now.toISOString(),
    verdict,
    summary,
    action: { role: config.action.role, name: config.action.name },
    sides,
    routes,
    groups,
    violations,
    preexisting,
    excluded,
    notes
  };
  if (config.name) report.name = config.name;
  return report;
}

function readField(data: unknown, path: string): unknown {
  let current: unknown = data;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export async function readMailboxCount(countUrl: string, countField: string, timeoutMs = 5000): Promise<number> {
  const response = await fetch(countUrl, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`mailbox answered HTTP ${response.status}`);
  const value = readField(await response.json(), countField);
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`mailbox field "${countField}" is not a number`);
  return value;
}

async function runOne(
  driver: Driver,
  config: ClickDeltaConfig,
  target: ClickDeltaConfig['baseline'],
  log: (line: string) => void
): Promise<SideData> {
  let before: number | undefined;
  let mailboxError: string | undefined;
  if (target.mailbox) {
    try {
      before = await readMailboxCount(target.mailbox.countUrl, target.mailbox.countField);
    } catch (error) {
      mailboxError = (error as Error).message;
    }
  }
  log(`running ${target.label ?? target.url} with ${driver.name}`);
  const run = await driver.runSide({
    url: target.url,
    action: config.action,
    done: config.done,
    observeMs: config.observeMs,
    timeoutMs: config.timeoutMs
  });
  const data: SideData = { run };
  if (target.mailbox) {
    if (mailboxError === undefined && before !== undefined) {
      try {
        const after = await readMailboxCount(target.mailbox.countUrl, target.mailbox.countField);
        data.mailbox = { before, after, created: after - before };
      } catch (error) {
        data.mailbox = { error: (error as Error).message };
      }
    } else {
      data.mailbox = { error: mailboxError ?? 'mailbox not read' };
    }
  }
  return data;
}

export interface CompareOptions {
  driver: Driver;
  log?: (line: string) => void;
}

/** Runs the same interaction on both targets, one fresh context each, and compares. */
export async function compareFlow(config: ClickDeltaConfig, options: CompareOptions): Promise<Report> {
  const log = options.log ?? (() => {});
  const baseline = await runOne(options.driver, config, config.baseline, log);
  const candidate = await runOne(options.driver, config, config.candidate, log);
  return buildReport(config, options.driver.name, baseline, candidate);
}
