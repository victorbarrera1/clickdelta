import { createJsdomDriver } from '../../src/drivers/jsdom.js';
import { acceptanceSuite } from './acceptance.js';

acceptanceSuite('jsdom', async () => createJsdomDriver());
