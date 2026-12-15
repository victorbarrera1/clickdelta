import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { compareFlow } from '../../src/engine.js';
import type { Driver } from '../../src/drivers/types.js';
import { configFor, resetAll, startAll, stopAll, type Fixtures } from '../helpers/fixtures.js';

/**
 * Acceptance criteria from the project brief, shared by every engine.
 * Each engine file calls this with its own driver factory.
 */
export function acceptanceSuite(engine: string, makeDriver: () => Promise<Driver>, options: { skip?: boolean } = {}) {
  describe.skipIf(options.skip ?? false)(`acceptance (${engine})`, () => {
    let fixtures: Fixtures;
    let driver: Driver;

    beforeAll(async () => {
      fixtures = await startAll();
      driver = await makeDriver();
    });

    // Each test starts with empty mailboxes so 201/200 counts are predictable.
    beforeEach(async () => {
      await resetAll(fixtures);
    });

    afterAll(async () => {
      await driver?.close();
      await stopAll(fixtures);
    });

    it('initial vs initial: 1 -> 1 POST and pass', async () => {
      const report = await compareFlow(configFor(fixtures.initial, fixtures.initial), { driver });
      expect(report.verdict).toBe('pass');
      expect(report.routes.find((row) => row.method === 'POST')).toMatchObject({ route: '/api/invites', baseline: 1, candidate: 1 });
    });

    it('initial vs fixed: 1 -> 1 POST and pass', async () => {
      const report = await compareFlow(configFor(fixtures.initial, fixtures.fixed), { driver });
      expect(report.verdict).toBe('pass');
      expect(report.routes.find((row) => row.method === 'POST')).toMatchObject({ baseline: 1, candidate: 1 });
    });

    it('initial vs defective: 1 -> 3 POST /api/invites, fail with limit 1, extra GETs do not trigger', async () => {
      const report = await compareFlow(configFor(fixtures.initial, fixtures.defective), { driver });
      expect(report.verdict).toBe('fail');
      expect(report.violations).toEqual([
        expect.objectContaining({ action: 'button "Send invite"', method: 'POST', route: '/api/invites', baseline: 1, candidate: 3, limit: 1 })
      ]);
      // Two extra background GETs exist but are allow-listed reads.
      expect(report.excluded).toEqual([expect.objectContaining({ method: 'GET', route: '/api/invites/recent', baseline: 1, candidate: 3 })]);
      expect(report.violations.some((item) => item.method === 'GET')).toBe(false);
    });

    it('extra GETs alone never trip the write rule, even without the allow list', async () => {
      const report = await compareFlow(configFor(fixtures.initial, fixtures.defective, { allow: [], limits: { writesPerRoute: 3 } }), {
        driver
      });
      expect(report.verdict).toBe('pass');
      expect(report.routes.find((row) => row.method === 'GET')).toMatchObject({ kind: 'read', baseline: 1, candidate: 3, limit: null });
    });

    it('distinguishes three sends from one stored invitation when the mailbox dedupes', async () => {
      const report = await compareFlow(configFor(fixtures.initial, fixtures.defective), { driver });
      expect(report.sides.candidate.totals.writes).toBe(3);
      // Cross-check against the server's own count of POSTs it received.
      expect(fixtures.defective.postsReceived()).toBe(3);
      expect(report.sides.candidate.mailbox).toMatchObject({ created: 1 });
      expect(report.notes.join(' ')).toMatch(/3 write request\(s\) but 1 record\(s\) created/);
      expect(report.groups.filter((group) => group.method === 'POST')).toEqual([
        expect.objectContaining({ status: '200', baseline: 0, candidate: 2 }),
        expect.objectContaining({ status: '201', baseline: 1, candidate: 1 })
      ]);
    });

    it('missing control is inconclusive', async () => {
      const config = configFor(fixtures.initial, fixtures.fixed, { action: { role: 'button', name: 'Send invitation now' }, timeoutMs: 500 });
      const report = await compareFlow(config, { driver });
      expect(report.verdict).toBe('inconclusive');
      expect(report.sides.baseline.reason?.code).toBe('control_not_found');
    });

    it('an action that never finishes is inconclusive', async () => {
      const config = configFor(fixtures.initial, fixtures.fixed, { done: { text: 'Invitation accepted' }, timeoutMs: 500, observeMs: 0 });
      const report = await compareFlow(config, { driver });
      expect(report.verdict).toBe('inconclusive');
      expect(report.sides.baseline.reason?.code).toBe('done_not_observed');
    });

    it('a page that does not load is inconclusive', async () => {
      const closed = configFor(fixtures.initial, fixtures.fixed, {
        candidate: { url: 'http://127.0.0.1:9/', label: 'nothing listening' },
        timeoutMs: 1000
      });
      const report = await compareFlow(closed, { driver });
      expect(report.verdict).toBe('inconclusive');
      expect(report.sides.candidate.reason?.code).toBe('navigation_failed');
    });
  });
}
