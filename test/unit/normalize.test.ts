import { describe, expect, it } from 'vitest';
import { displayPage, normalizeSegment, normalizeUrl, routeMatches } from '../../src/normalize.js';

const origin = 'http://127.0.0.1:4310';

describe('normalizeSegment', () => {
  it.each([
    ['42', ':int'],
    ['3f2504e0-4f89-11d3-9a0c-0305e82c3301', ':uuid'],
    ['ana%40example.test', ':email'],
    ['deadbeefdeadbeef00', ':hex'],
    ['eyJhbGciOiJIUzI1NiJ9abc123', ':token'],
    ['invites', 'invites'],
    ['', '']
  ])('%s -> %s', (input, expected) => {
    expect(normalizeSegment(input)).toBe(expected);
  });
});

describe('normalizeUrl', () => {
  it('drops query values, fragments and user info', () => {
    const { route, sameOrigin } = normalizeUrl(`http://user:pw@127.0.0.1:4310/api/invites/7?token=secret&b=2&a=1#frag`, origin);
    expect(route).toBe('/api/invites/:int?a&b&token');
    expect(route).not.toContain('secret');
    expect(route).not.toContain('pw');
    expect(sameOrigin).toBe(true);
  });

  it('keeps the host for other origins', () => {
    expect(normalizeUrl('https://api.example.test/v1/users/99', origin)).toEqual({
      route: '//api.example.test/v1/users/:int',
      sameOrigin: false
    });
  });

  it('masks query keys that look like data', () => {
    expect(normalizeUrl(`${origin}/x?3f2504e0-4f89-11d3-9a0c-0305e82c3301=1`, origin).route).toBe('/x?:key');
  });

  it('handles invalid and data URLs', () => {
    expect(normalizeUrl('nope', origin).route).toBe('(invalid url)');
    expect(normalizeUrl('data:text/plain,hi', origin).route).toBe('(data)');
  });

  it('groups different ports of the same path the same way', () => {
    const a = normalizeUrl('http://127.0.0.1:1111/api/invites', 'http://127.0.0.1:1111');
    const b = normalizeUrl('http://127.0.0.1:2222/api/invites', 'http://127.0.0.1:2222');
    expect(a.route).toBe(b.route);
  });
});

describe('displayPage', () => {
  it('shows origin and path without query', () => {
    expect(displayPage(`${origin}/invite/12?ref=mail`)).toBe(`${origin}/invite/:int`);
  });
});

describe('routeMatches', () => {
  it('supports exact, * and ** patterns', () => {
    expect(routeMatches('/api/invites/recent', '/api/invites/recent')).toBe(true);
    expect(routeMatches('/api/*/recent', '/api/invites/recent')).toBe(true);
    expect(routeMatches('/api/*', '/api/invites/recent')).toBe(false);
    expect(routeMatches('/api/**', '/api/invites/recent?page')).toBe(true);
    expect(routeMatches('/api/invites', '/api/invites/recent')).toBe(false);
  });
});
