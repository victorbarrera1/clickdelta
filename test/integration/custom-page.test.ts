import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/config.js';
import { chromiumInstalled, createChromiumDriver } from '../../src/drivers/chromium.js';
import { createJsdomDriver } from '../../src/drivers/jsdom.js';
import type { Driver } from '../../src/drivers/types.js';
import { compareFlow } from '../../src/engine.js';

/**
 * A page that is not part of the bundled demo: it uses XMLHttpRequest, PUT,
 * ids and a token in the URL. It proves the engine accepts any case that
 * follows the documented config schema.
 */
const pages: Record<string, string> = {
  '/xhr-once': script(1),
  '/xhr-twice': script(2),
  '/ambiguous': `<!doctype html><button>Save</button><button>Save</button>`,
  '/disabled': `<!doctype html><button disabled>Save</button>`
};

function script(times: number): string {
  return `<!doctype html><html><body>
  <label>Title <input id="t" value="Draft"></label>
  <button id="save">Save</button><p id="out" role="status"></p>
  <script>
    document.getElementById('save').addEventListener('click', () => {
      let left = ${times};
      for (let i = 0; i < ${times}; i++) {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', '/api/items/42?token=abc123secret');
        xhr.setRequestHeader('content-type', 'application/json');
        xhr.onload = () => { if (--left === 0) document.getElementById('out').textContent = 'Saved'; };
        xhr.send(JSON.stringify({ title: document.getElementById('t').value }));
      }
    });
  </script></body></html>`;
}

let server: Server;
let origin = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    if (req.method === 'PUT' && path === '/api/items/42') {
      req.resume();
      req.on('end', () => {
        res.writeHead(204);
        res.end();
      });
      return;
    }
    const html = pages[path];
    res.writeHead(html ? 200 : 404, { 'content-type': 'text/html' });
    res.end(html ?? 'not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const config = (baseline: string, candidate: string) =>
  parseConfig({
    version: 1,
    baseline: { url: `${origin}${baseline}` },
    candidate: { url: `${origin}${candidate}` },
    action: { role: 'button', name: 'Save' },
    done: { role: 'status', name: undefined, text: 'Saved' },
    observeMs: 200,
    timeoutMs: 1500
  });

const engines: Array<[string, () => Promise<Driver>, boolean]> = [
  ['jsdom', async () => createJsdomDriver(), false],
  ['chromium', async () => createChromiumDriver(), !chromiumInstalled()]
];

for (const [name, make, skip] of engines) {
  describe.skipIf(skip)(`custom page (${name})`, () => {
    let driver: Driver;
    beforeAll(async () => {
      driver = await make();
    });
    afterAll(async () => {
      await driver?.close();
    });

    it('records XHR PUT with ids and tokens normalized away', async () => {
      const report = await compareFlow(config('/xhr-once', '/xhr-twice'), { driver });
      expect(report.verdict).toBe('fail');
      expect(report.violations[0]).toMatchObject({ method: 'PUT', route: '/api/items/:int?token', baseline: 1, candidate: 2 });
      expect(report.groups).toEqual([{ method: 'PUT', route: '/api/items/:int?token', status: '204', baseline: 1, candidate: 2 }]);
      expect(JSON.stringify(report)).not.toContain('abc123secret');
    });

    it('two matching controls are inconclusive', async () => {
      const report = await compareFlow(config('/xhr-once', '/ambiguous'), { driver });
      expect(report.verdict).toBe('inconclusive');
      expect(report.sides.candidate.reason?.code).toBe('control_ambiguous');
    });

    it('a disabled control is inconclusive', async () => {
      const report = await compareFlow(config('/xhr-once', '/disabled'), { driver });
      expect(report.verdict).toBe('inconclusive');
      expect(report.sides.candidate.reason?.code).toBe('control_disabled');
    });
  });
}
