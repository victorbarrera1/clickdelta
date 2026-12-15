import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { renderPage, type Variant } from './page.js';

export interface FixtureOptions {
  variant: Variant;
  /** 0 picks a free port. */
  port?: number;
  host?: string;
  /** When true the mailbox stores one invitation per address. Default true. */
  dedupe?: boolean;
  /** Artificial latency for POST /api/invites, in milliseconds. Default 30. */
  latencyMs?: number;
}

export interface RunningFixture {
  variant: Variant;
  url: string;
  mailboxUrl: string;
  /** Invitations stored by the local mailbox. */
  mailboxCount(): number;
  /** POST requests received on /api/invites, counted by the server itself. */
  postsReceived(): number;
  /** Empties the mailbox and the POST counter. */
  reset(): Promise<void>;
  close(): Promise<void>;
}

function readBody(req: IncomingMessage, limit = 16 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(payload);
}

/** Starts one variant of the synthetic invitations app with its own mailbox. */
export async function startFixture(options: FixtureOptions): Promise<RunningFixture> {
  const { variant, port = 0, host = '127.0.0.1', dedupe = true, latencyMs = 30 } = options;
  const mailbox = new Set<string>();
  const stored: string[] = [];
  let posts = 0;

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://fixture.local');
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(renderPage(variant));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/invites/recent') {
        json(res, 200, { count: stored.length });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/invites') {
        posts += 1;
        const raw = await readBody(req);
        let email = '';
        try {
          const parsed = JSON.parse(raw) as { email?: unknown };
          email = typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase() : '';
        } catch {
          json(res, 400, { error: 'invalid json' });
          return;
        }
        if (!email) {
          json(res, 422, { error: 'email required' });
          return;
        }
        await new Promise((r) => setTimeout(r, latencyMs));
        if (dedupe && mailbox.has(email)) {
          json(res, 200, { created: false });
          return;
        }
        mailbox.add(email);
        stored.push(email);
        json(res, 201, { created: true });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/__mailbox') {
        json(res, 200, { count: stored.length });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/__mailbox/reset') {
        mailbox.clear();
        stored.length = 0;
        posts = 0;
        json(res, 200, { count: 0 });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      json(res, 404, { error: 'not found' });
    } catch (error) {
      json(res, 500, { error: error instanceof Error ? error.message : 'error' });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const address = server.address() as AddressInfo;
  const base = `http://${host}:${address.port}`;
  return {
    variant,
    url: `${base}/`,
    mailboxUrl: `${base}/__mailbox`,
    mailboxCount: () => stored.length,
    postsReceived: () => posts,
    reset: async () => {
      mailbox.clear();
      stored.length = 0;
      posts = 0;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      })
  };
}
