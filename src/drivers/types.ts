/** Contract between the comparison engine and a page driver. */
export interface RawRequest {
  method: string;
  /** Absolute URL as seen by the driver. Normalized and stripped by the engine. */
  url: string;
  /** HTTP status, or null when the request failed or never got a response. */
  status: number | null;
  /** Playwright resource type: fetch, xhr, document, script, stylesheet, image... */
  resourceType: string;
}

export type InconclusiveCode =
  | 'navigation_failed'
  | 'control_not_found'
  | 'control_ambiguous'
  | 'control_disabled'
  | 'done_not_observed';

export interface SideInput {
  url: string;
  action: { role: string; name: string; exact: boolean };
  done: { text?: string | undefined; role?: string | undefined; name?: string | undefined };
  observeMs: number;
  timeoutMs: number;
}

export interface SideRun {
  outcome: 'completed' | 'inconclusive';
  reason?: { code: InconclusiveCode; message: string };
  /** Requests that started between the click and the end of the observation window. */
  requests: RawRequest[];
  /** Milliseconds from click to done signal, when it was seen. */
  doneAfterMs?: number;
}

export interface Driver {
  readonly name: EngineName;
  /** Runs one side in a fresh, isolated browsing context. */
  runSide(input: SideInput): Promise<SideRun>;
  close(): Promise<void>;
}

export type EngineName = 'chromium' | 'jsdom';
export const ENGINES: readonly EngineName[] = ['chromium', 'jsdom'];
