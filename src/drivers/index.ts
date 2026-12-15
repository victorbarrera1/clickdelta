import { UsageError } from '../errors.js';
import { createChromiumDriver } from './chromium.js';
import { createJsdomDriver } from './jsdom.js';
import { ENGINES, type Driver, type EngineName } from './types.js';

export function parseEngine(value: string | undefined): EngineName {
  const engine = (value ?? 'chromium').toLowerCase();
  if (!(ENGINES as readonly string[]).includes(engine)) {
    throw new UsageError(`Unknown engine "${value}". Use one of: ${ENGINES.join(', ')}`);
  }
  return engine as EngineName;
}

export async function createDriver(engine: EngineName, log?: (line: string) => void): Promise<Driver> {
  return engine === 'jsdom' ? createJsdomDriver(log ? { log } : {}) : createChromiumDriver();
}

export { ENGINES, type Driver, type EngineName } from './types.js';
export { chromiumInstalled } from './chromium.js';
