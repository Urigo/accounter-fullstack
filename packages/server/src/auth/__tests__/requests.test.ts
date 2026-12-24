import { describe, expect, it } from 'vitest';
import { clientInfoOf } from '../client-info.js';
import { clearedCookieHeader, cookieHeader, readCookie, sessionCookieName } from '../cookies.js';
import { safeReturnTo } from '../return-to.js';
import { describeUserAgent } from '../user-agent.js';

const requestWith = (headers: Record<string, string>) =>
  new Request('https://api.example.com/graphql', { headers });

describe('safeReturnTo', () => {
  const APP = 'https://app.example.com';

  it('keeps a page of the web app', () => {
    expect(safeReturnTo('/charges?owner=1#top', APP)).toBe('/charges?owner=1#top');
  });

  it.each([
    'https://evil.example/',
    '//evil.example/',
    String.raw`/\evil.example/`,
    '/\t/evil.example/',
    '/.//evil.example/',
    '/charges/..//evil.example/',
    String.raw`/.\/evil.example/`,
    'javascript:alert(1)',
    'charges',
    `/${'a'.repeat(2000)}`,
    '',
    undefined,
    { path: '/charges' },
  ])('opens the home page instead of %j', returnTo => {
    expect(safeReturnTo(returnTo, APP)).toBe('/');
  });
});

describe('cookies', () => {
  const secure = { secureCookies: true };

  it('are out of reach for scripts, other sites and other subdomains', () => {
    const header = cookieHeader(secure, sessionCookieName(secure), 'secret', 60);
    expect(header).toBe(
      '__Host-accounter_session=secret; Path=/; HttpOnly; SameSite=Lax; Max-Age=60; Secure',
    );
    expect(clearedCookieHeader(secure, sessionCookieName(secure))).toContain('=; ');
  });

  it('work on localhost, which has no https', () => {
    const local = { secureCookies: false };
    const header = cookieHeader(local, sessionCookieName(local), 'secret', 60);
    expect(header).toMatch(/^accounter_session=secret;/);
    expect(header).not.toContain('Secure');
  });

  it('are read by their whole name', () => {
    const request = requestWith({ cookie: 'not_session=1; session=2; session_old=3; empty=' });
    expect(readCookie(request, 'session')).toBe('2');
    expect(readCookie(request, 'empty')).toBeNull();
    expect(readCookie(request, 'other')).toBeNull();
    expect(readCookie(requestWith({}), 'session')).toBeNull();
  });
});

describe('clientInfoOf', () => {
  const nodeContext = { req: { socket: { remoteAddress: '192.0.2.9' } } };

  it('believes Cloudflare first, then the proxy, then the connection', () => {
    const headers = { 'cf-connecting-ip': '192.0.2.1', 'x-forwarded-for': '192.0.2.2, 192.0.2.3' };
    expect(clientInfoOf(requestWith(headers), nodeContext).ipAddress).toBe('192.0.2.1');
    expect(
      clientInfoOf(requestWith({ 'x-forwarded-for': headers['x-forwarded-for'] }), nodeContext)
        .ipAddress,
    ).toBe('192.0.2.2');
    expect(clientInfoOf(requestWith({}), nodeContext).ipAddress).toBe('192.0.2.9');
  });

  it('takes nothing that is not an address, which the database would refuse', () => {
    expect(clientInfoOf(requestWith({ 'x-forwarded-for': 'unknown' }), undefined)).toEqual({
      ipAddress: null,
      userAgent: null,
    });
  });

  it('cuts a long user agent to what the database holds', () => {
    const { userAgent } = clientInfoOf(requestWith({ 'user-agent': 'a'.repeat(5000) }), undefined);
    expect(userAgent).toHaveLength(400);
  });
});

describe('describeUserAgent', () => {
  it.each([
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      { browser: 'Chrome', system: 'macOS' },
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
      { browser: 'Edge', system: 'Windows' },
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      { browser: 'Safari', system: 'iPhone' },
    ],
    [
      'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
      { browser: 'Samsung Internet', system: 'Android' },
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
      { browser: 'Firefox', system: 'Linux' },
    ],
    ['curl/8.7.1', { browser: null, system: null }],
    [null, { browser: null, system: null }],
  ])('%s', (userAgent, expected) => {
    expect(describeUserAgent(userAgent)).toEqual(expected);
  });
});
