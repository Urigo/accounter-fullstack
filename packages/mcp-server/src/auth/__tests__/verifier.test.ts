import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '../../config/env.js';
import { TokenVerificationError } from '../token.js';
import { resetJwksCache, verifyAccessToken } from '../verifier.js';

/**
 * Which issuer a token is checked against, with real signatures and with only the two JWKS
 * endpoints replaced.
 */

const ACCOUNTER = 'https://api.example.com';
const AUTH0 = 'https://tenant.auth0.com/';
const AUTH0_AUDIENCE = 'https://api.accounter.example';
const RESOURCE = 'https://mcp.example.com/mcp';

const ACCOUNTER_VARS = {
  AUTH_PUBLIC_URL: ACCOUNTER,
  MCP_SERVER_SECRET: 'a-secret-of-at-least-32-characters',
};
const AUTH0_VARS = { AUTH0_ISSUER_URL: AUTH0, AUTH0_AUDIENCE };

let accounterKey: CryptoKey;
let auth0Key: CryptoKey;
let jwksOf: Record<string, unknown>;

beforeAll(async () => {
  const accounter = await generateKeyPair('RS256');
  const auth0 = await generateKeyPair('RS256');
  accounterKey = accounter.privateKey;
  auth0Key = auth0.privateKey;
  jwksOf = {
    [`${ACCOUNTER}/oauth/jwks`]: await exportJWK(accounter.publicKey),
    [`${AUTH0}.well-known/jwks.json`]: await exportJWK(auth0.publicKey),
  };
});

const fetchJwks = vi.fn(async (url: string | URL | Request) =>
  Response.json({ keys: [{ ...(jwksOf[String(url)] as object), kid: 'key-1', alg: 'RS256' }] }),
);

function configure(vars: Record<string, string>): void {
  for (const name of Object.keys({ ...ACCOUNTER_VARS, ...AUTH0_VARS })) {
    vi.stubEnv(name, vars[name] ?? '');
  }
  resetEnvCache();
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchJwks);
  vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
  vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
  fetchJwks.mockClear();
  resetJwksCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetEnvCache();
});

type TokenOptions = { key?: CryptoKey; issuer?: string; audience?: string; typ?: string };

function sign({ key = accounterKey, issuer = ACCOUNTER, audience = RESOURCE, typ }: TokenOptions) {
  return new SignJWT({ scope: 'accounter:read', grant_id: 'grant-1' })
    .setProtectedHeader({ alg: 'RS256', kid: 'key-1', ...(typ && { typ }) })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject('person-1')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
}

const accounterToken = (options: TokenOptions = {}) => sign({ typ: 'at+jwt', ...options });
const auth0Token = (options: TokenOptions = {}) =>
  sign({ key: auth0Key, issuer: AUTH0, audience: AUTH0_AUDIENCE, ...options });

describe('a token of Accounter itself', () => {
  beforeEach(() => configure(ACCOUNTER_VARS));

  it('is accepted, with the keys the API publishes', async () => {
    const principal = await verifyAccessToken(await accounterToken());

    expect(principal).toMatchObject({ subject: 'person-1', scopes: ['accounter:read'] });
    expect(fetchJwks.mock.calls.map(([url]) => String(url))).toEqual([`${ACCOUNTER}/oauth/jwks`]);
  });

  it.each([
    ['is for another server', { audience: 'https://other.example.com/mcp' }],
    ['is an ID token, not an access token', { typ: 'JWT' }],
  ])('is refused when it %s', async (_why, options) => {
    await expect(verifyAccessToken(await accounterToken(options))).rejects.toThrow(
      TokenVerificationError,
    );
  });

  it('is refused when someone else signed it', async () => {
    await expect(verifyAccessToken(await accounterToken({ key: auth0Key }))).rejects.toThrow(
      TokenVerificationError,
    );
  });

  it('is not mistaken for one of Auth0 while both are accepted', async () => {
    configure({ ...ACCOUNTER_VARS, ...AUTH0_VARS });
    // Right for the API, wrong for this server: Auth0's audience must not let it in.
    await expect(
      verifyAccessToken(await accounterToken({ audience: AUTH0_AUDIENCE })),
    ).rejects.toThrow(TokenVerificationError);
  });
});

describe('a token of Auth0', () => {
  it.each([
    ['alone', AUTH0_VARS],
    ['beside Accounter', { ...ACCOUNTER_VARS, ...AUTH0_VARS }],
  ])('is accepted where Auth0 is configured %s', async (_how, vars) => {
    configure(vars);
    await expect(verifyAccessToken(await auth0Token())).resolves.toMatchObject({
      subject: 'person-1',
    });
  });

  it('is refused once Auth0 is no longer configured, without asking Auth0', async () => {
    configure(ACCOUNTER_VARS);
    await expect(verifyAccessToken(await auth0Token())).rejects.toThrow(TokenVerificationError);
    expect(fetchJwks).not.toHaveBeenCalled();
  });
});

describe('an access token that a person made', () => {
  beforeEach(() => configure(ACCOUNTER_VARS));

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
  configure(ACCOUNTER_VARS);
  await expect(verifyAccessToken('not-a-token')).rejects.toThrow(TokenVerificationError);
});
