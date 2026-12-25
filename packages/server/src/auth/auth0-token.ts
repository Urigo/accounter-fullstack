import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';
import type { Environment } from '../shared/types/index.js';

type Auth0Config = NonNullable<Environment['auth0']>;

/** One per tenant, for the life of the process: it caches the keys it fetched. */
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * What `jose` reports about the token itself. Any other failure, such as a timeout while fetching
 * Auth0's keys, says nothing about the token: whoever sent it may well be signed in.
 */
const BAD_TOKEN_CODES = new Set<string>([
  errors.JWTExpired.code,
  errors.JWTClaimValidationFailed.code,
  errors.JWTInvalid.code,
  errors.JWSSignatureVerificationFailed.code,
  errors.JWSInvalid.code,
  errors.JOSEAlgNotAllowed.code,
  errors.JOSENotSupported.code,
  errors.JWKSNoMatchingKey.code,
]);

export function isBadTokenError(error: unknown): error is errors.JOSEError {
  return error instanceof errors.JOSEError && BAD_TOKEN_CODES.has(error.code);
}

/**
 * The claims of an access token Auth0 issued for this API. Throws an error `isBadTokenError` tells
 * apart when the token is not valid, and any other error when that could not be found out.
 * `maxAgeSeconds` refuses one that was issued longer ago, though it has not expired.
 */
export async function verifyAuth0Token(
  token: string,
  auth0: Auth0Config,
  { maxAgeSeconds }: { maxAgeSeconds?: number } = {},
): Promise<JWTPayload> {
  const keys = jwksCache.getOrInsertComputed(auth0.domain, () =>
    createRemoteJWKSet(new URL(`https://${auth0.domain}/.well-known/jwks.json`)),
  );
  const { payload } = await jwtVerify(token, keys, {
    issuer: `https://${auth0.domain}/`,
    audience: auth0.audience,
    // The two servers' clocks may differ a little.
    ...(maxAgeSeconds ? { maxTokenAge: maxAgeSeconds, clockTolerance: 30 } : {}),
  });
  return payload;
}

/**
 * The client ID of the app that Auth0 gave the token to. Which claim has it depends on the token
 * profile of the API.
 */
export function auth0AppOf(claims: JWTPayload): unknown {
  return claims['azp'] ?? claims['client_id'];
}
