import type { IncomingMessage } from 'node:http';
import { jwtVerify, type JWTPayload, type JWTVerifyGetKey, type KeyObject } from 'jose';

/**
 * Bearer token extraction and access-token verification.
 *
 * Tokens are only ever read from the `Authorization: Bearer <token>` header —
 * never from query params (spec §6.5). Raw token values are never logged.
 */

const BEARER_RE = /^Bearer[ ]+(.+)$/i;

/** Extract the bearer token from the Authorization header, or `null`. */
export function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') {
    return null;
  }
  const match = BEARER_RE.exec(header.trim());
  if (!match) {
    return null;
  }
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

/** Authenticated caller derived from a verified access token. */
export interface AuthPrincipal {
  /** Subject claim (`sub`) — the stable user identifier. */
  subject: string;
  /** Token issuer (`iss`). */
  issuer: string;
  /** Audience claim (`aud`). */
  audience: string | string[] | undefined;
  /** Granted scopes, parsed from the `scope` string and/or `permissions`. */
  scopes: readonly string[];
  /** Email claim, when present. */
  email: string | null;
  /** Expiry as a UNIX timestamp (seconds), when present. */
  expiresAt: number | undefined;
  /** Full verified claim set for downstream identity mapping. */
  claims: JWTPayload;
}

/** Raised when an access token fails verification. Carries no token material. */
export class TokenVerificationError extends Error {
  /** RFC 6750 error code surfaced in the WWW-Authenticate challenge. */
  public readonly code = 'invalid_token';

  /**
   * True when verification failed *specifically because the token expired* (as
   * opposed to a bad signature, wrong issuer/audience, etc.). The transport
   * response is identical — RFC 6750 uses `invalid_token` for both — but this
   * lets the auth layer record an `expired_token` metric distinct from other
   * `invalid_token` failures, which is the difference between "clients need to
   * refresh sooner" and "tokens are misconfigured/abused".
   */
  public readonly expired: boolean;

  constructor(message: string, options?: { expired?: boolean }) {
    super(message);
    this.name = 'TokenVerificationError';
    this.expired = options?.expired ?? false;
  }
}

/** Parse space-delimited `scope` and array `permissions` into a scope list. */
function parseScopes(payload: JWTPayload): string[] {
  const scopes = new Set<string>();
  if (typeof payload.scope === 'string') {
    for (const scope of payload.scope.split(' ')) {
      if (scope.trim()) {
        scopes.add(scope.trim());
      }
    }
  }
  const permissions = (payload as { permissions?: unknown }).permissions;
  if (Array.isArray(permissions)) {
    for (const permission of permissions) {
      if (typeof permission === 'string' && permission.trim()) {
        scopes.add(permission.trim());
      }
    }
  }
  return [...scopes];
}

/** Map a verified JWT payload to an {@link AuthPrincipal}. */
export function toPrincipal(payload: JWTPayload): AuthPrincipal {
  if (!payload.sub) {
    throw new TokenVerificationError('token is missing the subject (sub) claim');
  }
  const email = payload['email'];
  return {
    subject: payload.sub,
    issuer: payload.iss ?? '',
    audience: payload.aud,
    scopes: parseScopes(payload),
    email: typeof email === 'string' ? email : null,
    expiresAt: payload.exp,
    claims: payload,
  };
}

export interface VerifyOptions {
  issuer: string;
  audience: string;
  /** The `typ` the token's header must have, for an issuer that sets one. */
  typ?: string;
}

/**
 * jose error codes that mean the *token itself* is invalid (client error → 401)
 * as opposed to an infrastructure problem such as a JWKS fetch timeout, which
 * should surface as a 5xx and must NOT be masked as an auth failure.
 */
const TOKEN_VALIDATION_CODES = new Set([
  'ERR_JWT_EXPIRED',
  'ERR_JWT_NOT_ACTIVE',
  'ERR_JWT_CLAIM_VALIDATION_FAILED',
  'ERR_JWT_INVALID',
  'ERR_JWS_INVALID',
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
  'ERR_JWKS_NO_MATCHING_KEY',
  'ERR_JWKS_MULTIPLE_MATCHING_KEYS',
  'ERR_JOSE_ALG_NOT_ALLOWED',
  'ERR_JOSE_NOT_SUPPORTED',
]);

function isTokenValidationError(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' && TOKEN_VALIDATION_CODES.has(code);
}

/**
 * Verify an access token against the given key (a JWKS resolver or a public
 * key), enforcing issuer, audience, signature, and expiry. Pure w.r.t. process
 * env, so it is directly unit-testable with a local key.
 *
 * Throws {@link TokenVerificationError} only when the token itself is invalid
 * (→ 401). Infrastructure failures (e.g. a JWKS fetch timeout) propagate
 * unchanged so the caller can surface a 5xx instead of masking an outage as an
 * authentication failure.
 */
export async function verifyAccessTokenWithKey(
  token: string,
  key: JWTVerifyGetKey | KeyObject | Uint8Array,
  options: VerifyOptions,
): Promise<AuthPrincipal> {
  try {
    const verifyOptions = {
      issuer: options.issuer,
      audience: options.audience,
      ...(options.typ && { typ: options.typ }),
    };
    // jose has separate overloads for a static key vs. a key-resolver function;
    // branch so the correct one is selected.
    const { payload } =
      typeof key === 'function'
        ? await jwtVerify(token, key, verifyOptions)
        : await jwtVerify(token, key, verifyOptions);
    return toPrincipal(payload);
  } catch (error) {
    if (error instanceof TokenVerificationError) {
      throw error;
    }
    if (isTokenValidationError(error)) {
      // Normalize to a safe, token-free message. Preserve whether the failure
      // was expiry specifically, so the auth layer can meter it separately.
      const expired = (error as { code?: unknown })?.code === 'ERR_JWT_EXPIRED';
      throw new TokenVerificationError(error instanceof Error ? error.message : 'invalid token', {
        expired,
      });
    }
    // Infrastructure/unexpected error — let it propagate (becomes a 5xx).
    throw error;
  }
}

// Associate a verified principal with its request for downstream steps.
const principalByRequest = new WeakMap<IncomingMessage, AuthPrincipal>();

export function setAuthPrincipal(req: IncomingMessage, principal: AuthPrincipal): void {
  principalByRequest.set(req, principal);
}

export function getAuthPrincipal(req: IncomingMessage): AuthPrincipal | undefined {
  return principalByRequest.get(req);
}
