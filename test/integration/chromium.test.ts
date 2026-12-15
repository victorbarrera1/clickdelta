import { chromiumInstalled, createChromiumDriver } from '../../src/drivers/chromium.js';
import { acceptanceSuite } from './acceptance.js';

// Runs only where Chromium is installed (npx playwright install chromium).
// Vitest reports the suite as skipped otherwise, never as passed.
acceptanceSuite('chromium', async () => createChromiumDriver(), { skip: !chromiumInstalled() });
