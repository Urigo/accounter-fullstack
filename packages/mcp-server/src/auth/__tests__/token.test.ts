import type { IncomingMessage } from 'node:http';
import { generateKeyPair, type JWTVerifyGetKey, type KeyObject, SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  extractBearerToken,
  getAuthPrincipal,
  setAuthPrincipal,
  toPrincipal,
  TokenVerificationError,
  verifyAccessTokenWithKey,
  type AuthPrincipal,
} from '../token.js';

const ISSUER = 'https://api.example.com';
const AUDIENCE = 'https://mcp.example.com/mcp';
const TYP = 'at+jwt';
const OPTIONS = { issuer: ISSUER, audience: AUDIENCE, typ: TYP };

function req(headers: Record<string, string> = {}): IncomingMessage {
  return { headers } as unknown as IncomingMessage;
}

describe('extractBearerToken', () => {
  it('extracts the token from a well-formed header (case-insensitive)', () => {
    expect(extractBearerToken(req({ authorization: 'Bearer abc.def.ghi' }))).toBe('abc.def.ghi');
    expect(extractBearerToken(req({ authorization: 'bearer abc' }))).toBe('abc');
  });

  it('returns null when absent, empty, or non-bearer', () => {
    expect(extractBearerToken(req())).toBeNull();
    expect(extractBearerToken(req({ authorization: 'Bearer ' }))).toBeNull();
    expect(extractBearerToken(req({ authorization: 'Basic xyz' }))).toBeNull();
  });
});

describe('toPrincipal', () => {
  it('parses subject, email, and scopes', () => {
    const principal = toPrincipal({
      sub: 'user-1',
      iss: ISSUER,
      aud: AUDIENCE,
      email: 'a@b.com',
      scope: 'accounter:read  accounter:write accounter:read',
      exp: 123,
    });
    expect(principal.subject).toBe('user-1');
    expect(principal.email).toBe('a@b.com');
    expect(principal.expiresAt).toBe(123);
    expect(principal.scopes).toEqual(['accounter:read', 'accounter:write']);
  });

  it('throws when the subject claim is missing', () => {
    expect(() => toPrincipal({ iss: ISSUER })).toThrow(TokenVerificationError);
  });
});

describe('verifyAccessTokenWithKey', () => {
  let publicKey: KeyObject;
  let privateKey: KeyObject;

  beforeAll(async () => {
    ({ publicKey, privateKey } = (await generateKeyPair('RS256')) as {
      publicKey: KeyObject;
      privateKey: KeyObject;
    });
  });

  async function sign(overrides: {
    issuer?: string;
    audience?: string;
    expiresIn?: string | number;
    subject?: string;
    typ?: string;
  }): Promise<string> {
    return new SignJWT({ scope: 'read:charges', email: 'a@b.com' })
      .setProtectedHeader({ alg: 'RS256', typ: overrides.typ ?? TYP })
      .setIssuer(overrides.issuer ?? ISSUER)
      .setAudience(overrides.audience ?? AUDIENCE)
      .setSubject(overrides.subject ?? 'user-1')
      .setIssuedAt()
      .setExpirationTime(overrides.expiresIn ?? '2h')
      .sign(privateKey);
  }

  it('accepts a valid token and returns a principal', async () => {
    const token = await sign({});
    const principal = await verifyAccessTokenWithKey(token, publicKey, OPTIONS);
    expect(principal.subject).toBe('user-1');
    expect(principal.scopes).toContain('read:charges');
  });

  it('rejects a token with the wrong issuer', async () => {
    const token = await sign({ issuer: 'https://evil.example/' });
    await expect(
      verifyAccessTokenWithKey(token, publicKey, OPTIONS),
    ).rejects.toBeInstanceOf(TokenVerificationError);
  });

  it('rejects a token with the wrong audience', async () => {
    const token = await sign({ audience: 'https://other.audience' });
    await expect(
      verifyAccessTokenWithKey(token, publicKey, OPTIONS),
    ).rejects.toBeInstanceOf(TokenVerificationError);
  });

  it('rejects a token of another type, such as an ID token', async () => {
    const token = await sign({ typ: 'JWT' });
    await expect(verifyAccessTokenWithKey(token, publicKey, OPTIONS)).rejects.toBeInstanceOf(
      TokenVerificationError,
    );
  });

  it('rejects an expired token and flags it as expired', async () => {
    const token = await sign({ expiresIn: Math.floor(Date.now() / 1000) - 60 });
    const error = await verifyAccessTokenWithKey(token, publicKey, OPTIONS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenVerificationError);
    // Expiry is distinguishable from other invalid-token failures so the auth
    // layer can meter it separately.
    expect((error as TokenVerificationError).expired).toBe(true);
  });

  it('does not flag a non-expiry failure (wrong issuer) as expired', async () => {
    const token = await sign({ issuer: 'https://evil.example/' });
    const error = await verifyAccessTokenWithKey(token, publicKey, OPTIONS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenVerificationError);
    expect((error as TokenVerificationError).expired).toBe(false);
  });

  it('rejects a token signed by a different key', async () => {
    const other = (await generateKeyPair('RS256')) as { privateKey: KeyObject };
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', typ: TYP })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject('user-1')
      .setExpirationTime('2h')
      .sign(other.privateKey);
    await expect(
      verifyAccessTokenWithKey(token, publicKey, OPTIONS),
    ).rejects.toBeInstanceOf(TokenVerificationError);
  });

  it('propagates infrastructure errors (e.g. JWKS timeout) instead of masking them as invalid', async () => {
    const token = await sign({});
    const infra = Object.assign(new Error('jwks unreachable'), { code: 'ERR_JWKS_TIMEOUT' });
    const getKey: JWTVerifyGetKey = () => {
      throw infra;
    };
    await expect(
      verifyAccessTokenWithKey(token, getKey, OPTIONS),
    ).rejects.toBe(infra);
  });

  it('accepts a valid token verified through a key-resolver function', async () => {
    const token = await sign({});
    const getKey: JWTVerifyGetKey = async () => publicKey;
    const principal = await verifyAccessTokenWithKey(token, getKey, OPTIONS);
    expect(principal.subject).toBe('user-1');
  });

  it('rejects a signature-valid token that is missing the subject claim', async () => {
    // Signed correctly (so jwtVerify passes) but carries no `sub` — toPrincipal
    // must reject it, and the error surfaces as a TokenVerificationError.
    const token = await new SignJWT({ scope: 'read:charges' })
      .setProtectedHeader({ alg: 'RS256', typ: TYP })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime('2h')
      .sign(privateKey);
    await expect(
      verifyAccessTokenWithKey(token, publicKey, OPTIONS),
    ).rejects.toBeInstanceOf(TokenVerificationError);
  });
});

describe('setAuthPrincipal / getAuthPrincipal', () => {
  const principal: AuthPrincipal = {
    subject: 'user-1',
    issuer: ISSUER,
    audience: AUDIENCE,
    scopes: [],
    email: null,
    expiresAt: undefined,
    claims: { sub: 'user-1' },
  };

  it('round-trips a principal stored on a request', () => {
    const request = req();
    expect(getAuthPrincipal(request)).toBeUndefined();
    setAuthPrincipal(request, principal);
    expect(getAuthPrincipal(request)).toBe(principal);
  });

  it('keeps principals isolated per request', () => {
    const a = req();
    const b = req();
    setAuthPrincipal(a, principal);
    expect(getAuthPrincipal(b)).toBeUndefined();
  });
});
