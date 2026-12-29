import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '../../config/env.js';
import { TokenVerificationError } from '../token.js';
import { resetJwksCache, verifyAccessToken } from '../verifier.js';

/**
 * What a token is checked against, with real signatures and with only the JWKS endpoint replaced.
 */

const API = 'https://api.example.com';
const RESOURCE = 'https://mcp.example.com/mcp';

let apiKey: CryptoKey;
let otherKey: CryptoKey;
let publishedKey: object;

beforeAll(async () => {
  const api = await generateKeyPair('RS256');
  apiKey = api.privateKey;
  publishedKey = await exportJWK(api.publicKey);
  otherKey = (await generateKeyPair('RS256')).privateKey;
});

const fetchJwks = vi.fn(async (_url: string | URL | Request) =>
  Response.json({ keys: [{ ...publishedKey, kid: 'key-1', alg: 'RS256' }] }),
);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchJwks);
  vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
  vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
  vi.stubEnv('AUTH_PUBLIC_URL', API);
  vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
  resetEnvCache();
  fetchJwks.mockClear();
  resetJwksCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetEnvCache();
});

type TokenOptions = { key?: CryptoKey; issuer?: string; audience?: string; typ?: string };

function sign({ key = apiKey, issuer = API, audience = RESOURCE, typ = 'at+jwt' }: TokenOptions = {}) {
  return new SignJWT({ scope: 'accounter:read', grant_id: 'grant-1' })
    .setProtectedHeader({ alg: 'RS256', kid: 'key-1', typ })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject('person-1')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
}

describe('a token of the API', () => {
  it('is accepted, with the keys the API publishes', async () => {
    const principal = await verifyAccessToken(await sign());

    expect(principal).toMatchObject({ subject: 'person-1', scopes: ['accounter:read'] });
    expect(fetchJwks.mock.calls.map(([url]) => String(url))).toEqual([`${API}/oauth/jwks`]);
  });

  it.each([
    ['is for another server', { audience: 'https://other.example.com/mcp' }],
    ['is an ID token, not an access token', { typ: 'JWT' }],
  ])('is refused when it %s', async (_why, options) => {
    await expect(verifyAccessToken(await sign(options))).rejects.toThrow(TokenVerificationError);
  });

  it('is refused when someone else signed it', async () => {
    await expect(verifyAccessToken(await sign({ key: otherKey }))).rejects.toThrow(
      TokenVerificationError,
    );
  });
});

it('refuses a token of another issuer without asking anyone for its keys', async () => {
  const token = await sign({ key: otherKey, issuer: 'https://login.example.com/' });
  await expect(verifyAccessToken(token)).rejects.toThrow(TokenVerificationError);
  expect(fetchJwks).not.toHaveBeenCalled();
});

describe('an access token that a person made', () => {
  it('is left to the API to check, and stands for its owner without being readable', async () => {
    const token = 'acct_pat_0123456789abcdefghijklmnopqrstuvwxyz';
    const principal = await verifyAccessToken(token);

    expect(principal.subject).toMatch(/^access-token:[0-9a-f]{16}$/);
    expect(JSON.stringify(principal)).not.toContain('0123456789abcdef');
    expect((await verifyAccessToken(token)).subject).toBe(principal.subject);
    expect((await verifyAccessToken(`${token}x`)).subject).not.toBe(principal.subject);
    expect(fetchJwks).not.toHaveBeenCalled();
  });
});

it('refuses text that is no token at all', async () => {
  await expect(verifyAccessToken('not-a-token')).rejects.toThrow(TokenVerificationError);
});
