import { createHash } from 'node:crypto';
import { createRemoteJWKSet, decodeJwt, type JWTVerifyGetKey } from 'jose';
import { env } from '../config/env.js';
import { protectedResourceUrl } from '../oauth/metadata.js';
import { TokenVerificationError, verifyAccessTokenWithKey, type AuthPrincipal } from './token.js';

/** What an access token that someone made for a program of theirs starts with. */
const ACCESS_TOKEN_PREFIX = 'acct_pat_';

// Fetches the keys lazily, caches them and notices when they are rotated.
let jwks: JWTVerifyGetKey | undefined;

/**
 * Verifies the bearer token of a request. Throws `TokenVerificationError` for one that is not good.
 *
 * It is one of these:
 * - A token of the API's OAuth server, for this server only.
 * - An access token that someone made. Only the API can check it, and does: the first thing every
 *   request leads to is a call to the API for the caller's businesses (`mcp/handler.ts`).
 */
export async function verifyAccessToken(token: string): Promise<AuthPrincipal> {
  if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
    return unverifiedPrincipal(token);
  }
  const { auth, server } = env;
  // Checked again with the signature. Here it saves asking the API for keys that cannot fit.
  if (issuerOf(token) !== auth.issuerUrl) {
    throw new TokenVerificationError('the token is not from the configured issuer');
  }
  jwks ??= createRemoteJWKSet(new URL(auth.jwksUrl));
  return verifyAccessTokenWithKey(token, jwks, {
    issuer: auth.issuerUrl,
    audience: protectedResourceUrl(server.publicBaseUrl),
    typ: 'at+jwt',
  });
}

function issuerOf(token: string): string | undefined {
  try {
    return decodeJwt(token).iss;
  } catch {
    return undefined;
  }
}

/** Nothing in such a token says whose it is, so in logs and rate limits its hash stands for them. */
function unverifiedPrincipal(token: string): AuthPrincipal {
  const subject = `access-token:${createHash('sha256').update(token).digest('hex').slice(0, 16)}`;
  return {
    subject,
    issuer: 'accounter-access-token',
    audience: undefined,
    scopes: [],
    email: null,
    expiresAt: undefined,
    claims: { sub: subject },
  };
}

/** Test-only: forget the keys. */
export function resetJwksCache(): void {
  jwks = undefined;
}
