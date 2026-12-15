import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/config.js';
import { buildReport, type SideData } from '../../src/engine.js';
import type { RawRequest } from '../../src/drivers/types.js';
import { renderHuman, renderMarkdown } from '../../src/report.js';
import { REPORT_SCHEMA } from '../../src/version.js';

const base = 'http://127.0.0.1:4310';
const cand = 'http://127.0.0.1:4311';

const config = parseConfig({
  version: 1,
  baseline: { url: `${base}/` },
  candidate: { url: `${cand}/` },
  action: { role: 'button', name: 'Send invite' },
  done: { text: 'Invitation sent' },
  allow: [{ method: 'GET', route: '/api/invites/recent', reason: 'list refresh' }]
});

const req = (origin: string, method: string, path: string, status: number | null = 200, resourceType = 'fetch'): RawRequest => ({
  method,
  url: `${origin}${path}`,
  status,
  resourceType
});

const side = (requests: RawRequest[], extra: Partial<SideData> = {}): SideData => ({
  run: { outcome: 'completed', requests, doneAfterMs: 40 },
  ...extra
});

describe('buildReport', () => {
  it('passes 1 -> 1 POST', () => {
    const report = buildReport(
      config,
      'test',
      side([req(base, 'POST', '/api/invites', 201), req(base, 'GET', '/api/invites/recent')]),
      side([req(cand, 'POST', '/api/invites', 201), req(cand, 'GET', '/api/invites/recent')])
    );
    expect(report.schemaVersion).toBe(REPORT_SCHEMA);
    expect(report.verdict).toBe('pass');
    expect(report.violations).toEqual([]);
    expect(report.routes).toEqual([
      expect.objectContaining({ method: 'POST', route: '/api/invites', baseline: 1, candidate: 1, limit: 1, result: 'same' })
    ]);
    expect(report.excluded).toEqual([
      { method: 'GET', route: '/api/invites/recent', baseline: 1, candidate: 1, reason: 'list refresh' }
    ]);
  });

  it('fails 1 -> 3 POST with limit 1 and names the action', () => {
    const report = buildReport(
      config,
      'test',
      side([req(base, 'POST', '/api/invites', 201), req(base, 'GET', '/api/invites/recent')]),
      side([
        req(cand, 'POST', '/api/invites', 201),
        req(cand, 'POST', '/api/invites', 200),
        req(cand, 'POST', '/api/invites', 200),
        req(cand, 'GET', '/api/invites/recent'),
        req(cand, 'GET', '/api/invites/recent'),
        req(cand, 'GET', '/api/invites/recent')
      ])
    );
    expect(report.verdict).toBe('fail');
    expect(report.violations).toEqual([
      {
        side: 'candidate',
        action: 'button "Send invite"',
        method: 'POST',
        route: '/api/invites',
        limit: 1,
        baseline: 1,
        candidate: 3
      }
    ]);
    expect(report.groups).toEqual([
      { method: 'POST', route: '/api/invites', status: '200', baseline: 0, candidate: 2 },
      { method: 'POST', route: '/api/invites', status: '201', baseline: 1, candidate: 1 }
    ]);
    expect(report.excluded[0]).toMatchObject({ baseline: 1, candidate: 3 });
  });

  it('does not fail on extra reads that are not allow-listed', () => {
    const report = buildReport(
      config,
      'test',
      side([req(base, 'POST', '/api/invites', 201)]),
      side([req(cand, 'POST', '/api/invites', 201), req(cand, 'GET', '/api/other'), req(cand, 'GET', '/api/other')])
    );
    expect(report.verdict).toBe('pass');
    expect(report.routes.find((row) => row.route === '/api/other')).toMatchObject({ kind: 'read', limit: null, result: 'changed', delta: 2 });
  });

  it('is inconclusive when either side did not finish', () => {
    const report = buildReport(
      config,
      'test',
      side([]),
      { run: { outcome: 'inconclusive', requests: [], reason: { code: 'control_not_found', message: 'no button' } } }
    );
    expect(report.verdict).toBe('inconclusive');
    expect(report.summary).toMatch(/control_not_found/);
  });

  it('separates write requests from records created', () => {
    const report = buildReport(
      config,
      'test',
      side([req(base, 'POST', '/api/invites', 201)], { mailbox: { before: 0, after: 1, created: 1 } }),
      side(
        [req(cand, 'POST', '/api/invites', 201), req(cand, 'POST', '/api/invites', 200), req(cand, 'POST', '/api/invites', 200)],
        { mailbox: { before: 0, after: 1, created: 1 } }
      )
    );
    expect(report.sides.candidate.totals.writes).toBe(3);
    expect(report.sides.candidate.mailbox).toEqual({ before: 0, after: 1, created: 1 });
    expect(report.notes).toContain('candidate: 3 write request(s) but 1 record(s) created; the server absorbed 2 duplicate(s).');
  });

  it('does not call it deduplication when no record was created', () => {
    const report = buildReport(
      config,
      'test',
      side([req(base, 'POST', '/api/invites', 201)], { mailbox: { before: 0, after: 1, created: 1 } }),
      side([req(cand, 'POST', '/api/invites', 201)], { mailbox: { before: 4, after: 4, created: 0 } })
    );
    expect(report.notes).toEqual([
      'candidate: 1 write request(s) but no record created; check that mailbox.countUrl belongs to the same server.'
    ]);
  });

  it('honours per-route limits and flags preexisting baseline problems', () => {
    const custom = parseConfig({
      ...config,
      limits: { writesPerRoute: 1, routes: [{ method: 'post', route: '/api/events', max: 5 }] }
    });
    const four = Array.from({ length: 4 }, () => req(cand, 'POST', '/api/events'));
    const two = [req(base, 'POST', '/api/x'), req(base, 'POST', '/api/x')];
    const report = buildReport(custom, 'test', side(two), side([...four, req(cand, 'POST', '/api/x')]));
    expect(report.verdict).toBe('pass');
    expect(report.preexisting).toHaveLength(1);
    expect(report.notes.join(' ')).toMatch(/baseline already exceeds/);
  });

  it('ignores resource types that are not configured and failed requests are grouped as failed', () => {
    const report = buildReport(
      config,
      'test',
      side([req(base, 'GET', '/logo.png', 200, 'image'), req(base, 'POST', '/api/invites', null)]),
      side([req(cand, 'POST', '/api/invites', null)])
    );
    expect(report.sides.baseline.totals.ignoredTypes).toBe(1);
    expect(report.groups).toEqual([{ method: 'POST', route: '/api/invites', status: 'failed', baseline: 1, candidate: 1 }]);
  });

  it('never leaks query values into any output', () => {
    const report = buildReport(
      config,
      'test',
      side([req(base, 'POST', '/api/invites?token=s3cr3t-value&email=ana@example.test', 201)]),
      side([req(cand, 'POST', '/api/invites?token=s3cr3t-value&email=ana@example.test', 201)])
    );
    const all = JSON.stringify(report) + renderMarkdown(report) + renderHuman(report);
    expect(all).not.toContain('s3cr3t');
    expect(all).not.toContain('ana@example.test');
  });
});

describe('renderers', () => {
  const report = buildReport(
    config,
    'test',
    side([req(base, 'POST', '/api/invites', 201)]),
    side([req(cand, 'POST', '/api/invites', 201), req(cand, 'POST', '/api/invites', 200), req(cand, 'POST', '/api/invites', 200)])
  );

  it('renders a Markdown table for pull requests', () => {
    const md = renderMarkdown(report);
    expect(md).toContain('### ClickDelta FAIL');
    expect(md).toContain('| POST | /api/invites | 200 | 0 | 2 | +2 | 1 | over limit |');
    expect(md).toContain('| POST | /api/invites | 201 | 1 | 1 | 0 | 1 | over limit |');
  });

  it('renders an aligned table for terminals', () => {
    const text = renderHuman(report);
    expect(text.split('\n')[0]).toMatch(/^ClickDelta FAIL/);
    expect(text).toMatch(/METHOD\s+ROUTE\s+STATUS/);
  });
});
