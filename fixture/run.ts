#!/usr/bin/env node
/**
 * Starts the three synthetic variants on fixed ports so that
 * examples/invites.json works as written:
 *   initial   http://127.0.0.1:4310/
 *   defective http://127.0.0.1:4311/
 *   fixed     http://127.0.0.1:4312/
 * Override the first port with CLICKDELTA_FIXTURE_PORT. Stop with Ctrl+C.
 */
import { startFixture } from './server.js';
import { VARIANTS } from './page.js';

const first = Number(process.env.CLICKDELTA_FIXTURE_PORT ?? 4310);
if (!Number.isInteger(first) || first < 1 || first > 65533) {
  process.stderr.write('CLICKDELTA_FIXTURE_PORT must be an integer between 1 and 65533\n');
  process.exit(3);
}

const running = await Promise.all(
  VARIANTS.map((variant, index) => startFixture({ variant, port: first + index }))
);
for (const fixture of running) {
  process.stderr.write(`${fixture.variant.padEnd(9)} ${fixture.url}  mailbox ${fixture.mailboxUrl}\n`);
}
process.stderr.write('Press Ctrl+C to stop.\n');

const stop = async () => {
  await Promise.all(running.map((fixture) => fixture.close()));
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
