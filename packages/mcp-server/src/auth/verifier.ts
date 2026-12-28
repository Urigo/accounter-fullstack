import { createHash } from 'node:crypto';
import { createRemoteJWKSet, decodeJwt, type JWTVerifyGetKey } from 'jose';
import { env } from '../config/env.js';
import { protectedResourceUrl } from '../oauth/metadata.js';
import { TokenVerificationError, verifyAccessTokenWithKey, type AuthPrincipal } from './token.js';

/** What an access token that someone made for a program of theirs starts with. */
const ACCESS_TOKEN_PREFIX = 'acct_pat_';

// Each set fetches its keys lazily, caches them and notices when they are rotated.
const jwksCache = new Map<string, JWTVerifyGetKey>();

function getRemoteJwks(jwksUrl: string): JWTVerifyGetKey {
  return jwksCache.getOrInsertComputed(jwksUrl, () => createRemoteJWKSet(new URL(jwksUrl)));
}

/**
 * Verifies the bearer token of a request. Throws `TokenVerificationError` for one that is not good.
 *
 * It is one of these:
 * - A token of Accounter's own OAuth server, for this server only.
 * - A token of Auth0, where that is still configured.
 * - An access token that someone made. Only the API can check it, and does: the first thing every
 *   request leads to is a call to the API for the caller's businesses (`mcp/handler.ts`).
 */
export async function verifyAccessToken(token: string): Promise<AuthPrincipal> {
  if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
    return unverifiedPrincipal(token);
  }
  const { accounterAuth, auth0, server } = env;
  if (accounterAuth && issuerOf(token) === accounterAuth.issuerUrl) {
    return verifyAccessTokenWithKey(token, getRemoteJwks(accounterAuth.jwksUrl), {
      issuer: accounterAuth.issuerUrl,
      audience: protectedResourceUrl(server.publicBaseUrl),
      typ: 'at+jwt',
    });
  }
  if (auth0) {
    return verifyAccessTokenWithKey(token, getRemoteJwks(auth0.jwksUrl), {
      issuer: auth0.issuerUrl,
      audience: auth0.audience,
    });
  }
  throw new TokenVerificationError('the token is not from the configured issuer');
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

/** Test-only: clear the memoized JWKS resolvers. */
export function resetJwksCache(): void {
  jwksCache.clear();
}
