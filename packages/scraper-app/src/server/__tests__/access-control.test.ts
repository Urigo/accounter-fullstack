import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  checkHostAndOrigin,
  createAccessPolicy,
  DEFAULT_HOST,
  getServerToken,
  hostnameFromHostHeader,
  hostnameFromOriginHeader,
  isLoopbackBindHost,
  resolveAllowedHosts,
  resolveBindHost,
  TOKEN_HEADER,
  TOKEN_PATH,
  tokensMatch,
  type AccessPolicy,
} from '../access-control.js';
import { buildServer } from '../index.js';

const LOOPBACK_POLICY: AccessPolicy = {
  token: 'test-token',
  allowedHosts: new Set(),
};

describe('perimeter rules', () => {
  it('binds to loopback by default and only leaves it when HOST asks', () => {
    expect(DEFAULT_HOST).toBe('127.0.0.1');
    expect(resolveBindHost({})).toBe('127.0.0.1');
    expect(resolveBindHost({ HOST: '   ' })).toBe('127.0.0.1');
    expect(resolveBindHost({ HOST: '0.0.0.0' })).toBe('0.0.0.0');
    expect(resolveBindHost({ HOST: '192.168.1.20' })).toBe('192.168.1.20');
  });

  it('recognises loopback bind addresses', () => {
    expect(isLoopbackBindHost('localhost')).toBe(true);
    expect(isLoopbackBindHost('127.0.0.1')).toBe(true);
    expect(isLoopbackBindHost('127.0.0.2')).toBe(true);
    expect(isLoopbackBindHost('::1')).toBe(true);
    expect(isLoopbackBindHost('[::1]')).toBe(true);
    expect(isLoopbackBindHost('0.0.0.0')).toBe(false);
    expect(isLoopbackBindHost('::')).toBe(false);
    expect(isLoopbackBindHost('192.168.1.20')).toBe(false);
    expect(isLoopbackBindHost('example.com')).toBe(false);
  });

  it('parses plain hostnames, ports and origins', () => {
    expect(hostnameFromHostHeader('LocalHost:4001')).toBe('localhost');
    expect(hostnameFromHostHeader('[::1]:4001')).toBe('::1');
    expect(hostnameFromHostHeader('localhost.')).toBe('localhost');
    expect(hostnameFromHostHeader('evil.example/path')).toBeNull();
    expect(hostnameFromHostHeader('user@localhost')).toBeNull();
    expect(hostnameFromHostHeader(undefined)).toBeNull();

    expect(hostnameFromOriginHeader('http://localhost:5173')).toBe('localhost');
    expect(hostnameFromOriginHeader('https://scraper.lan:8443')).toBe('scraper.lan');
    expect(hostnameFromOriginHeader('null')).toBeNull();
    expect(hostnameFromOriginHeader('file://localhost')).toBeNull();
    expect(hostnameFromOriginHeader(undefined)).toBeNull();
  });

  it('allows loopback hosts and rejects everything else by default', () => {
    expect(checkHostAndOrigin({ host: 'localhost:4001' }, LOOPBACK_POLICY)).toEqual({ ok: true });
    expect(checkHostAndOrigin({ host: '127.0.0.1:4001' }, LOOPBACK_POLICY)).toEqual({ ok: true });
    expect(checkHostAndOrigin({ host: '[::1]:4001' }, LOOPBACK_POLICY)).toEqual({ ok: true });
    expect(checkHostAndOrigin({ host: 'evil.example' }, LOOPBACK_POLICY)).toEqual({
      ok: false,
      error: 'forbidden-host',
    });
    expect(checkHostAndOrigin({}, LOOPBACK_POLICY)).toEqual({
      ok: false,
      error: 'forbidden-host',
    });
  });

  it('checks Origin when present, including against DNS rebinding and opaque origins', () => {
    expect(
      checkHostAndOrigin({ host: 'localhost:4001', origin: 'http://localhost:5173' }, LOOPBACK_POLICY),
    ).toEqual({ ok: true });
    expect(
      checkHostAndOrigin({ host: 'localhost:4001', origin: 'http://evil.example' }, LOOPBACK_POLICY),
    ).toEqual({ ok: false, error: 'forbidden-origin' });
    expect(
      checkHostAndOrigin({ host: 'localhost:4001', origin: 'null' }, LOOPBACK_POLICY),
    ).toEqual({ ok: false, error: 'forbidden-origin' });
  });

  it('builds the allowed host set from ALLOWED_HOSTS and a specific bind address', () => {
    expect(
      [...resolveAllowedHosts({ bindHost: '0.0.0.0', allowedHosts: 'Scraper.LAN, 192.168.1.20:4001, https://bank.example:8443/x, [2001:db8::1]:4001' })],
    ).toEqual(['scraper.lan', '192.168.1.20', 'bank.example', '2001:db8::1']);

    const policy = createAccessPolicy({
      HOST: '0.0.0.0',
      ALLOWED_HOSTS: 'scraper.lan, 192.168.1.20',
    });
    expect(policy.token).toBe(getServerToken());
    expect(policy.allowedHosts.has('scraper.lan')).toBe(true);
    expect(policy.allowedHosts.has('192.168.1.20')).toBe(true);
    expect(policy.allowedHosts.has('0.0.0.0')).toBe(false);
    expect(checkHostAndOrigin({ host: 'scraper.lan:4001' }, policy)).toEqual({ ok: true });
    expect(
      checkHostAndOrigin({ host: '192.168.1.20:4001', origin: 'http://192.168.1.20:4001' }, policy),
    ).toEqual({ ok: true });
    expect(checkHostAndOrigin({ host: 'other.lan' }, policy)).toEqual({
      ok: false,
      error: 'forbidden-host',
    });
  });

  it('adds a specific non-loopback bind address without needing ALLOWED_HOSTS', () => {
    const policy = createAccessPolicy({ HOST: '192.168.1.20' });
    expect(checkHostAndOrigin({ host: '192.168.1.20:4001' }, policy)).toEqual({ ok: true });
  });

  it('compares tokens in constant time and rejects missing or empty values', () => {
    expect(tokensMatch('secret', 'secret')).toBe(true);
    expect(tokensMatch('secret', 'other')).toBe(false);
    expect(tokensMatch('', '')).toBe(false);
    expect(tokensMatch(undefined, 'secret')).toBe(false);
    expect(tokensMatch('a'.repeat(1000), 'secret')).toBe(false);
  });
});

describe('server perimeter', () => {
  let app: FastifyInstance;
  let token: string;

  beforeEach(async () => {
    app = await buildServer();
    await app.ready();
    token = (await app.inject({ method: 'GET', url: TOKEN_PATH })).json().token as string;
  });

  afterEach(async () => {
    await app.close();
  });

  it('hands out a non-empty per-process token same-origin, uncached and without CORS', async () => {
    const res = await app.inject({ method: 'GET', url: TOKEN_PATH });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ token: getServerToken() });
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('keeps /healthz reachable without a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('rejects a foreign Host on the token endpoint and API', async () => {
    for (const url of [TOKEN_PATH, '/healthz', '/api/vault/status']) {
      const res = await app.inject({ method: 'GET', url, headers: { host: 'evil.example' } });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: 'forbidden-host' });
    }
  });

  it('rejects a foreign or opaque Origin', async () => {
    for (const origin of ['http://evil.example', 'null']) {
      const res = await app.inject({
        method: 'GET',
        url: TOKEN_PATH,
        headers: { host: 'localhost:4001', origin },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: 'forbidden-origin' });
    }
  });

  it('requires the token on vault API routes', async () => {
    const missing = await app.inject({ method: 'GET', url: '/api/vault/status' });
    expect(missing.statusCode).toBe(401);
    expect(missing.json()).toEqual({ error: 'unauthorized' });

    const wrong = await app.inject({
      method: 'GET',
      url: '/api/vault/status',
      headers: { [TOKEN_HEADER]: 'not-the-token' },
    });
    expect(wrong.statusCode).toBe(401);

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/vault/status',
      headers: { [TOKEN_HEADER]: token },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()).toEqual({ state: 'empty' });
  });

  it('guards mutating endpoints too', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/vault/open',
      payload: { blob: 'x', password: 'y' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('does not let an encoded /api path bypass the token check', async () => {
    const res = await app.inject({ method: 'GET', url: '/%61pi/vault/status' });
    expect(res.statusCode).toBe(401);
  });

  it('accepts the Vite dev origin on loopback', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/vault/status',
      headers: {
        host: 'localhost:4001',
        origin: 'http://localhost:5173',
        [TOKEN_HEADER]: token,
      },
    });
    expect(res.statusCode).toBe(200);
  });

  it('allows opt-in non-loopback hosts only when named in the policy', async () => {
    const exposed = await buildServer({
      policy: { token: 'exposed-token', allowedHosts: new Set(['scraper.lan']) },
    });
    await exposed.ready();
    try {
      const named = await exposed.inject({
        method: 'GET',
        url: '/api/vault/status',
        headers: { host: 'scraper.lan:4001', [TOKEN_HEADER]: 'exposed-token' },
      });
      expect(named.statusCode).toBe(200);

      const unknown = await exposed.inject({
        method: 'GET',
        url: TOKEN_PATH,
        headers: { host: 'other.lan:4001' },
      });
      expect(unknown.statusCode).toBe(403);
    } finally {
      await exposed.close();
    }
  });
});
