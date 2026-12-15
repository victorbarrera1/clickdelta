import { JSDOM, VirtualConsole, requestInterceptor, type DOMWindow } from 'jsdom';
import { computeAccessibleName, getRole, isDisabled, isInaccessible } from 'dom-accessibility-api';
import type { Driver, RawRequest, SideInput, SideRun } from './types.js';

/**
 * Lightweight engine that runs the page's own scripts in jsdom instead of a
 * real browser. It needs no browser download and starts in milliseconds, but
 * it has no layout, no CSS-driven visibility beyond computed display/visibility,
 * no service workers and no cookies. Chromium stays the reference engine.
 */

const SETTLE_MS = 2000;
const POLL_MS = 20;

interface Recorder {
  recording: boolean;
  records: RawRequest[];
  inflight: Set<Promise<unknown>>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function resourceTypeFor(element: Element | undefined): string {
  switch (element?.localName) {
    case 'script':
      return 'script';
    case 'link':
      return 'stylesheet';
    case 'img':
      return 'image';
    case 'iframe':
    case 'frame':
      return 'document';
    default:
      return 'other';
  }
}

/**
 * Records requests made through jsdom's own loader: subresources (scripts,
 * stylesheets, frames, images) and XMLHttpRequest. The interceptor performs the
 * request itself so it can see the status, then hands the response to jsdom.
 */
function recordingInterceptor(recorder: Recorder) {
  return requestInterceptor(async (request, { element }) => {
    const record: RawRequest = {
      method: request.method.toUpperCase(),
      url: request.url,
      status: null,
      resourceType: element ? resourceTypeFor(element) : 'xhr'
    };
    if (recorder.recording) recorder.records.push(record);
    const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer();
    // jsdom may ship its own undici, so the Request is rebuilt for Node's fetch.
    const pending = fetch(request.url, {
      method: request.method,
      headers: forwardableHeaders(request.headers),
      redirect: 'manual',
      ...(body === undefined ? {} : { body })
    });
    const settled: Promise<unknown> = pending.catch(() => {}).finally(() => recorder.inflight.delete(settled));
    recorder.inflight.add(settled);
    const response = await pending;
    record.status = response.status;
    return response;
  });
}

const HOP_BY_HOP = new Set(['content-length', 'host', 'connection', 'transfer-encoding', 'keep-alive', 'upgrade']);

function forwardableHeaders(headers: unknown): Record<string, string> {
  return Object.fromEntries(Object.entries(headersFor(headers)).filter(([name]) => !HOP_BY_HOP.has(name.toLowerCase())));
}

function bodyFor(body: unknown): string | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return body;
  if (typeof (body as { toString?: unknown }).toString === 'function') return String(body);
  return undefined;
}

function headersFor(headers: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof (headers as { forEach?: unknown }).forEach === 'function' && !Array.isArray(headers)) {
    (headers as { forEach(cb: (value: string, key: string) => void): void }).forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(headers)) {
    for (const [key, value] of headers as Array<[string, string]>) out[key] = value;
    return out;
  }
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) out[key] = String(value);
  return out;
}

/** Installs a recording fetch before page scripts run (jsdom has no fetch of its own). */
function instrument(window: DOMWindow, recorder: Recorder): void {
  const track = <T>(promise: Promise<T>): Promise<T> => {
    const settled: Promise<unknown> = promise.catch(() => {}).finally(() => recorder.inflight.delete(settled));
    recorder.inflight.add(settled);
    return promise;
  };

  const pageFetch = async (input: unknown, init: Record<string, unknown> = {}) => {
    const isRequest = typeof input === 'object' && input !== null && 'url' in input;
    const rawUrl = isRequest ? String((input as { url: string }).url) : String(input);
    const url = new URL(rawUrl, window.location.href).href;
    const method = String(init.method ?? (isRequest ? (input as { method?: string }).method : undefined) ?? 'GET').toUpperCase();
    const record: RawRequest = { method, url, status: null, resourceType: 'fetch' };
    if (recorder.recording) recorder.records.push(record);
    const body = method === 'GET' || method === 'HEAD' ? undefined : bodyFor(init.body);
    const response = await track(
      fetch(url, {
        method,
        headers: forwardableHeaders(init.headers),
        ...(body === undefined ? {} : { body }),
        redirect: 'follow'
      })
    );
    record.status = response.status;
    return response;
  };
  Object.defineProperty(window, 'fetch', { value: pageFetch, writable: true, configurable: true });
}

function matchesName(actual: string, expected: string, exact: boolean): boolean {
  const a = actual.replace(/\s+/g, ' ').trim();
  return exact ? a === expected : a.toLowerCase().includes(expected.toLowerCase());
}

function findByRole(window: DOMWindow, role: string, name: string | undefined, exact: boolean): Element[] {
  const all = Array.from(window.document.querySelectorAll('*'));
  return all.filter((element) => {
    if (getRole(element) !== role) return false;
    if (isInaccessible(element)) return false;
    if (name === undefined) return true;
    return matchesName(computeAccessibleName(element), name, exact);
  });
}

function textVisible(window: DOMWindow, text: string): boolean {
  const walker = window.document.createTreeWalker(window.document.body, window.NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if ((node.textContent ?? '').includes(text) && node.parentElement && !isInaccessible(node.parentElement)) return true;
  }
  // Text split across nodes: check element text, then visibility of that element.
  for (const element of Array.from(window.document.body.querySelectorAll('*'))) {
    if ((element.textContent ?? '').includes(text) && !isInaccessible(element)) {
      const childHas = Array.from(element.children).some((child) => (child.textContent ?? '').includes(text));
      if (!childHas) return true;
    }
  }
  return false;
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (predicate()) return true;
    await sleep(POLL_MS);
  }
  return predicate();
}

async function settle(recorder: Recorder, quietMs = 100, limitMs = SETTLE_MS): Promise<void> {
  const deadline = Date.now() + limitMs;
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    if (recorder.inflight.size > 0) quietSince = Date.now();
    else if (Date.now() - quietSince >= quietMs) return;
    await sleep(POLL_MS);
  }
}

export function createJsdomDriver(options: { log?: (line: string) => void } = {}): Driver {
  const log = options.log ?? (() => {});
  return {
    name: 'jsdom',
    async runSide(input: SideInput): Promise<SideRun> {
      const recorder: Recorder = { recording: false, records: [], inflight: new Set() };
      let html: string;
      try {
        const response = await fetch(input.url, { signal: AbortSignal.timeout(input.timeoutMs) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        html = await response.text();
      } catch (error) {
        return {
          outcome: 'inconclusive',
          requests: [],
          reason: { code: 'navigation_failed', message: `could not load ${new URL(input.url).origin}: ${(error as Error).message}` }
        };
      }

      const virtualConsole = new VirtualConsole();
      virtualConsole.on('jsdomError', (error) => log(`page error: ${error.message.split('\n')[0]}`));
      const dom = new JSDOM(html, {
        url: input.url,
        runScripts: 'dangerously',
        resources: { interceptors: [recordingInterceptor(recorder)] },
        pretendToBeVisual: true,
        virtualConsole,
        beforeParse: (window) => instrument(window, recorder)
      });
      const { window } = dom;
      try {
        await waitFor(() => window.document.readyState === 'complete', input.timeoutMs);
        await settle(recorder);

        const deadline = Date.now() + input.timeoutMs;
        let matches: Element[] = [];
        while (Date.now() <= deadline) {
          matches = findByRole(window, input.action.role, input.action.name, input.action.exact);
          if (matches.length > 0) break;
          await sleep(POLL_MS);
        }
        if (matches.length === 0) {
          return {
            outcome: 'inconclusive',
            requests: [],
            reason: {
              code: 'control_not_found',
              message: `no visible ${input.action.role} named "${input.action.name}" within ${input.timeoutMs} ms`
            }
          };
        }
        if (matches.length > 1) {
          return {
            outcome: 'inconclusive',
            requests: [],
            reason: { code: 'control_ambiguous', message: `${matches.length} elements match ${input.action.role} "${input.action.name}"` }
          };
        }
        const control = matches[0] as HTMLElement;
        if (isDisabled(control)) {
          return {
            outcome: 'inconclusive',
            requests: [],
            reason: { code: 'control_disabled', message: `${input.action.role} "${input.action.name}" is disabled` }
          };
        }

        recorder.recording = true;
        const started = Date.now();
        control.click();
        const doneSeen = await waitFor(
          () =>
            input.done.text
              ? textVisible(window, input.done.text)
              : findByRole(window, input.done.role ?? '', input.done.name, false).length > 0,
          input.timeoutMs
        );
        const doneAfterMs = doneSeen ? Date.now() - started : undefined;
        if (input.observeMs > 0) await sleep(input.observeMs);
        recorder.recording = false;
        await settle(recorder);

        const requests = recorder.records.map((record) => ({ ...record }));
        if (doneAfterMs === undefined) {
          return {
            outcome: 'inconclusive',
            requests,
            reason: { code: 'done_not_observed', message: `done signal not visible within ${input.timeoutMs} ms after the click` }
          };
        }
        return { outcome: 'completed', requests, doneAfterMs };
      } finally {
        recorder.recording = false;
        window.close();
      }
    },
    async close() {}
  };
}
