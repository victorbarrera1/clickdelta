import { startFixture, type RunningFixture } from '../../fixture/server.js';
import type { Variant } from '../../fixture/page.js';
import { parseConfig, type ClickDeltaConfig, type ClickDeltaConfigInput } from '../../src/config.js';

export type Fixtures = Record<Variant, RunningFixture>;

export async function startAll(options: { dedupe?: boolean } = {}): Promise<Fixtures> {
  const [initial, defective, fixed] = await Promise.all(
    (['initial', 'defective', 'fixed'] as const).map((variant) => startFixture({ variant, ...options }))
  );
  return { initial: initial!, defective: defective!, fixed: fixed! };
}

export async function stopAll(fixtures: Fixtures | undefined): Promise<void> {
  if (!fixtures) return;
  await Promise.all(Object.values(fixtures).map((fixture) => fixture.close()));
}

export async function resetAll(fixtures: Fixtures): Promise<void> {
  await Promise.all(Object.values(fixtures).map((fixture) => fixture.reset()));
}

export function configFor(
  baseline: RunningFixture,
  candidate: RunningFixture,
  overrides: Partial<ClickDeltaConfigInput> = {}
): ClickDeltaConfig {
  return parseConfig({
    version: 1,
    name: `${baseline.variant} vs ${candidate.variant}`,
    baseline: { url: baseline.url, label: baseline.variant, mailbox: { countUrl: baseline.mailboxUrl } },
    candidate: { url: candidate.url, label: candidate.variant, mailbox: { countUrl: candidate.mailboxUrl } },
    action: { role: 'button', name: 'Send invite' },
    done: { text: 'Invitation sent' },
    observeMs: 300,
    timeoutMs: 3000,
    limits: { writesPerRoute: 1 },
    allow: [{ method: 'GET', route: '/api/invites/recent', reason: 'list refresh after sending' }],
    ...overrides
  });
}
