import { describe, expect, it } from 'vitest';
import {
  DEV_AUTH_LISTEN_HOST,
  devAuthRequestRefusal,
  isLoopbackHostname,
  listenHost,
} from '../dev-auth-request.js';

describe('listenHost', () => {
  it('listens on loopback only under dev auth', () => {
    expect(listenHost(true)).toBe(DEV_AUTH_LISTEN_HOST);
    expect(isLoopbackHostname(DEV_AUTH_LISTEN_HOST)).toBe(true);
  });

  it("keeps Node's default (every interface) otherwise", () => {
    expect(listenHost(false)).toBeUndefined();
  });
});

describe('isLoopbackHostname', () => {
  it.each([
    ['localhost', true],
    ['LOCALHOST', true],
    ['127.0.0.1', true],
    ['127.10.0.3', true],
    ['[::1]', true],
    ['::1', true],
    ['app.localhost', false],
    ['localhost.example.com', false],
    ['0.0.0.0', false],
    ['192.168.1.20', false],
    ['example.com', false],
    ['', false],
  ])('%s → %s', (hostname, expected) => {
    expect(isLoopbackHostname(hostname)).toBe(expected);
  });
});

describe('devAuthRequestRefusal', () => {
  const request = (url: string, origin?: string) => ({
    url,
    headers: new Headers(origin === undefined ? {} : { origin }),
  });

  it('allows a loopback host with no Origin or a loopback Origin', () => {
    expect(devAuthRequestRefusal(request('http://localhost:4000/graphql'))).toBeNull();
    expect(devAuthRequestRefusal(request('http://127.0.0.1:4000/graphql'))).toBeNull();
    expect(
      devAuthRequestRefusal(request('http://localhost:4000/graphql', 'http://localhost:3001')),
    ).toBeNull();
  });

  it('refuses another host, and names it', () => {
    expect(devAuthRequestRefusal(request('http://evil.example:4000/graphql'))).toContain(
      '"evil.example"',
    );
  });

  it.each([
    'Forwarded',
    'X-Forwarded-For',
    'x-forwarded-host',
    'X-Forwarded-Proto',
    'X-Real-IP',
    'Via',
    'CF-Connecting-IP',
  ])('refuses a request a proxy passed on (%s), even from a loopback host', header => {
    const refusal = devAuthRequestRefusal({
      url: 'http://127.0.0.1:4000/graphql',
      headers: new Headers({ [header]: '203.0.113.9' }),
    });
    expect(refusal).toContain(`"${header.toLowerCase()}"`);
  });

  it('refuses a foreign, opaque or malformed Origin, and names it', () => {
    for (const origin of ['https://evil.example', 'null', 'not a url']) {
      expect(devAuthRequestRefusal(request('http://localhost:4000/graphql', origin))).toContain(
        `"${origin}"`,
      );
    }
  });
});
