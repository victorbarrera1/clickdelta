import { existsSync } from 'node:fs';
import { chromium, type Browser, type Locator, type Page, type Request } from 'playwright';
import { RuntimeError } from '../errors.js';
import type { Driver, RawRequest, SideInput, SideRun } from './types.js';

type Role = Parameters<Page['getByRole']>[0];

export function chromiumInstalled(): boolean {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

const SETTLE_MS = 2000;

async function settle(pending: Set<Promise<unknown>>): Promise<void> {
  if (pending.size === 0) return;
  await Promise.race([Promise.allSettled([...pending]), new Promise((resolve) => setTimeout(resolve, SETTLE_MS))]);
}

async function locateControl(page: Page, input: SideInput): Promise<{ control?: Locator; run?: SideRun }> {
  const control = page.getByRole(input.action.role as Role, { name: input.action.name, exact: input.action.exact });
  try {
    await control.first().waitFor({ state: 'visible', timeout: input.timeoutMs });
  } catch {
    return {
      run: {
        outcome: 'inconclusive',
        requests: [],
        reason: {
          code: 'control_not_found',
          message: `no visible ${input.action.role} named "${input.action.name}" within ${input.timeoutMs} ms`
        }
      }
    };
  }
  const count = await control.count();
  if (count > 1) {
    return {
      run: {
        outcome: 'inconclusive',
        requests: [],
        reason: { code: 'control_ambiguous', message: `${count} elements match ${input.action.role} "${input.action.name}"` }
      }
    };
  }
  if (!(await control.isEnabled())) {
    return {
      run: {
        outcome: 'inconclusive',
        requests: [],
        reason: { code: 'control_disabled', message: `${input.action.role} "${input.action.name}" is disabled` }
      }
    };
  }
  return { control };
}

function doneLocator(page: Page, input: SideInput): Locator {
  if (input.done.text) return page.getByText(input.done.text, { exact: false });
  const options = input.done.name ? { name: input.done.name } : {};
  return page.getByRole(input.done.role as Role, options);
}

/** Drives real Chromium through Playwright. One new browser context per side. */
export async function createChromiumDriver(options: { headless?: boolean } = {}): Promise<Driver> {
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: options.headless ?? true });
  } catch (error) {
    const first = ((error as Error).message ?? '').split('\n')[0] ?? '';
    throw new RuntimeError(`Chromium could not start: ${first}`, 'Install it once with: npx playwright install chromium');
  }

  return {
    name: 'chromium',
    async runSide(input: SideInput): Promise<SideRun> {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const page = await context.newPage();
      const records = new Map<Request, RawRequest>();
      const pending = new Set<Promise<unknown>>();
      let recording = false;

      page.on('request', (request) => {
        if (!recording) return;
        records.set(request, { method: request.method(), url: request.url(), status: null, resourceType: request.resourceType() });
        const settled = request
          .response()
          .then((response) => {
            const record = records.get(request);
            if (record && response) record.status = response.status();
          })
          .catch(() => {})
          .finally(() => pending.delete(settled));
        pending.add(settled);
      });

      try {
        try {
          await page.goto(input.url, { waitUntil: 'load', timeout: input.timeoutMs });
          await page.waitForLoadState('networkidle', { timeout: Math.min(input.timeoutMs, 5000) }).catch(() => {});
        } catch (error) {
          return {
            outcome: 'inconclusive',
            requests: [],
            reason: { code: 'navigation_failed', message: ((error as Error).message ?? '').split('\n')[0] ?? 'navigation failed' }
          };
        }

        const located = await locateControl(page, input);
        if (located.run || !located.control) return located.run ?? { outcome: 'inconclusive', requests: [] };

        recording = true;
        const started = Date.now();
        await located.control.click({ timeout: input.timeoutMs });

        let doneAfterMs: number | undefined;
        try {
          await doneLocator(page, input).first().waitFor({ state: 'visible', timeout: input.timeoutMs });
          doneAfterMs = Date.now() - started;
        } catch {
          // fall through: requests are still reported, the side is inconclusive
        }
        if (input.observeMs > 0) await page.waitForTimeout(input.observeMs);
        recording = false;
        await settle(pending);

        const requests = [...records.values()];
        if (doneAfterMs === undefined) {
          return {
            outcome: 'inconclusive',
            requests,
            reason: { code: 'done_not_observed', message: `done signal not visible within ${input.timeoutMs} ms after the click` }
          };
        }
        return { outcome: 'completed', requests, doneAfterMs };
      } finally {
        recording = false;
        await context.close().catch(() => {});
      }
    },
    async close() {
      await browser.close().catch(() => {});
    }
  };
}
