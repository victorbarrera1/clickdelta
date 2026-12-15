/**
 * URL normalization. ClickDelta never keeps query values, fragments, user
 * info, cookies, headers or bodies. Path segments that look like identifiers
 * or secrets are replaced by placeholders so two runs group the same route.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INT = /^\d+$/;
const HEX = /^[0-9a-f]{16,}$/i;
const EMAIL = /^[^@\s/]+@[^@\s/]+$/;
// Long mixed strings with letters and digits read as tokens or opaque ids.
const OPAQUE = /^(?=.*\d)(?=.*[a-z])[A-Za-z0-9_\-.~]{20,}$/i;

export function normalizeSegment(segment: string): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // keep the raw segment when it is not valid percent-encoding
  }
  if (decoded === '') return decoded;
  if (INT.test(decoded)) return ':int';
  if (UUID.test(decoded)) return ':uuid';
  if (EMAIL.test(decoded)) return ':email';
  if (HEX.test(decoded)) return ':hex';
  if (OPAQUE.test(decoded)) return ':token';
  return decoded;
}

export interface NormalizedUrl {
  /** Path with placeholders plus sorted query keys, never values. */
  route: string;
  /** True when the request went to the page's own origin. */
  sameOrigin: boolean;
}

/**
 * @param raw absolute request URL
 * @param pageOrigin origin of the page under test; other origins keep their host in the route
 */
export function normalizeUrl(raw: string, pageOrigin: string): NormalizedUrl {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { route: '(invalid url)', sameOrigin: false };
  }
  if (url.protocol === 'data:' || url.protocol === 'blob:') {
    return { route: `(${url.protocol.slice(0, -1)})`, sameOrigin: true };
  }
  const path = url.pathname
    .split('/')
    .map((segment) => normalizeSegment(segment))
    .join('/');
  const keys = [...new Set([...url.searchParams.keys()])].sort();
  const query = keys.length > 0 ? `?${keys.map((key) => normalizeQueryKey(key)).join('&')}` : '';
  const sameOrigin = url.origin === pageOrigin;
  const prefix = sameOrigin ? '' : `//${url.host}`;
  return { route: `${prefix}${path || '/'}${query}`, sameOrigin };
}

function normalizeQueryKey(key: string): string {
  // A key can itself carry data (?abc123token=...). Apply the same rules.
  const normalized = normalizeSegment(key);
  return normalized.startsWith(':') ? ':key' : normalized;
}

/** Origin plus normalized path, for display of the page under test. */
export function displayPage(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.origin}${normalizeUrl(raw, url.origin).route.replace(/\?.*$/, '')}`;
  } catch {
    return '(invalid url)';
  }
}

/** Glob-like route matching for allow rules: `*` matches one segment, `**` the rest. */
export function routeMatches(pattern: string, route: string): boolean {
  if (pattern === route) return true;
  const escaped = pattern
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/?]*')
    )
    .join('.*');
  return new RegExp(`^${escaped}$`).test(route);
}
