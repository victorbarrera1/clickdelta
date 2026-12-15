import type { InconclusiveCode } from './drivers/types.js';

export type Verdict = 'pass' | 'fail' | 'inconclusive';

export interface StatusCounts {
  [status: string]: number;
}

export interface RouteRow {
  method: string;
  route: string;
  kind: 'write' | 'read';
  baseline: number;
  candidate: number;
  delta: number;
  /** Write limit for this route, null for reads. */
  limit: number | null;
  statuses: { baseline: StatusCounts; candidate: StatusCounts };
  result: 'same' | 'changed' | 'over_limit';
}

export interface GroupRow {
  method: string;
  route: string;
  /** HTTP status as text, or "failed" when no response arrived. */
  status: string;
  baseline: number;
  candidate: number;
}

export interface Violation {
  side: 'candidate' | 'baseline';
  action: string;
  method: string;
  route: string;
  limit: number;
  baseline: number;
  candidate: number;
}

export interface MailboxSummary {
  before: number;
  after: number;
  created: number;
}

export interface SideReport {
  label: string;
  page: string;
  outcome: 'completed' | 'inconclusive';
  reason?: { code: InconclusiveCode; message: string };
  doneAfterMs?: number;
  totals: { requests: number; writes: number; reads: number; excluded: number; ignoredTypes: number };
  mailbox?: MailboxSummary | { error: string };
}

export interface Report {
  schemaVersion: string;
  tool: { name: 'clickdelta'; version: string };
  engine: string;
  name?: string;
  generatedAt: string;
  verdict: Verdict;
  summary: string;
  action: { role: string; name: string };
  sides: { baseline: SideReport; candidate: SideReport };
  routes: RouteRow[];
  groups: GroupRow[];
  violations: Violation[];
  preexisting: Violation[];
  excluded: Array<{ method: string; route: string; reason?: string; baseline: number; candidate: number }>;
  notes: string[];
}

const pad = (value: string, width: number) => value + ' '.repeat(Math.max(0, width - value.length));
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

function headline(report: Report): string {
  const label = report.verdict.toUpperCase();
  return `ClickDelta ${label}: ${report.summary}`;
}

function rowsFor(report: Report): string[][] {
  const limits = new Map(report.routes.map((row) => [`${row.method} ${row.route}`, row]));
  return report.groups.map((group) => {
    const route = limits.get(`${group.method} ${group.route}`);
    const flag = route?.result === 'over_limit' ? 'over limit' : '';
    return [
      group.method,
      group.route,
      group.status,
      String(group.baseline),
      String(group.candidate),
      signed(group.candidate - group.baseline),
      route?.limit === null || route === undefined ? '-' : String(route.limit),
      flag
    ];
  });
}

function sideLine(name: string, side: SideReport): string {
  const parts = [`${name}: ${side.outcome}`];
  if (side.reason) parts.push(`${side.reason.code}: ${side.reason.message}`);
  parts.push(`${side.totals.writes} write(s), ${side.totals.reads} read(s)`);
  if (side.mailbox && 'created' in side.mailbox) parts.push(`records created: ${side.mailbox.created}`);
  if (side.mailbox && 'error' in side.mailbox) parts.push(`mailbox: ${side.mailbox.error}`);
  return parts.join(' | ');
}

export function renderMarkdown(report: Report): string {
  const lines: string[] = [];
  lines.push(`### ${headline(report)}`);
  lines.push('');
  lines.push(`Action: ${report.action.role} "${report.action.name}" · engine: ${report.engine}`);
  lines.push('');
  if (report.groups.length > 0) {
    lines.push('| Method | Route | Status | Baseline | Candidate | Δ | Write limit | |');
    lines.push('|---|---|---|---:|---:|---:|---:|---|');
    for (const row of rowsFor(report)) {
      lines.push(`| ${row.map((cell) => cell.replace(/\|/g, '\\|')).join(' | ')} |`);
    }
  } else {
    lines.push('_No requests were recorded during the action._');
  }
  lines.push('');
  lines.push(`- ${sideLine('Baseline', report.sides.baseline)}`);
  lines.push(`- ${sideLine('Candidate', report.sides.candidate)}`);
  for (const item of report.excluded) {
    lines.push(`- Excluded ${item.method} ${item.route} (${item.baseline} → ${item.candidate})${item.reason ? `: ${item.reason}` : ''}`);
  }
  for (const note of report.notes) lines.push(`- ${note}`);
  return `${lines.join('\n')}\n`;
}

export function renderHuman(report: Report): string {
  const lines: string[] = [headline(report), ''];
  const header = ['METHOD', 'ROUTE', 'STATUS', 'BASE', 'CAND', 'DELTA', 'LIMIT', ''];
  const rows = rowsFor(report);
  if (rows.length > 0) {
    const widths = header.map((cell, index) => Math.max(cell.length, ...rows.map((row) => (row[index] ?? '').length)));
    lines.push(header.map((cell, index) => pad(cell, widths[index] ?? 0)).join('  ').trimEnd());
    for (const row of rows) lines.push(row.map((cell, index) => pad(cell, widths[index] ?? 0)).join('  ').trimEnd());
  } else {
    lines.push('No requests were recorded during the action.');
  }
  lines.push('');
  lines.push(sideLine('Baseline ', report.sides.baseline));
  lines.push(sideLine('Candidate', report.sides.candidate));
  for (const item of report.excluded) {
    lines.push(`Excluded ${item.method} ${item.route} (${item.baseline} -> ${item.candidate})${item.reason ? `: ${item.reason}` : ''}`);
  }
  for (const note of report.notes) lines.push(`Note: ${note}`);
  return `${lines.join('\n')}\n`;
}
