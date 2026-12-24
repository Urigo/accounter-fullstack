import { useExtendContext, YogaInitialContext } from 'graphql-yoga';
import { decodeJwt, type JWTPayload } from 'jose';
import type { Plugin } from '@envelop/core';
import { agentClientOf } from '@accounter/yoga-plugin-agent-api';
import { auth0AppOf } from '../auth/auth0-token.js';
import type { SignInConfig } from '../auth/config.js';
import { readCookie, sessionCookieName } from '../auth/cookies.js';
import { ACCESS_TOKEN_PREFIX, isSameSecret } from '../auth/secrets.js';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { handleDevBypassAuth } from '../modules/auth/providers/auth-context.provider.js';
import type { AuthType, BusinessScopeParseResult } from '../shared/types/auth.js';
import { BUSINESS_SCOPE_HEADER, parseBusinessScopeHeader } from './business-scope-header.js';

/** What the MCP server proves itself with when it passes on the token of someone's assistant. */
export const MCP_SERVER_SECRET_HEADER = 'x-mcp-server-secret';

export interface RawAuth {
  authType: Exclude<AuthType, 'system'> | null;
  /** The token, key or session secret as it was sent. */
  token: string | null;
  /**
   * Parsed `X-Business-Scope` header, present only when the header was sent.
   * Auth context validates it against the user's memberships.
   */
  requestedBusinessScope?: BusinessScopeParseResult;
}

type QueryablePool = {
  query: (text: string, values?: unknown[]) => Promise<unknown>;
};

/**
 * Finds the credentials of a request and puts them on the Yoga context as `rawAuth`. Whether they
 * are valid, and whose they are, is for `AuthContextProvider` to find out.
 *
 * The first of these that the request has:
 * 1. `X-Dev-Auth: <user-id>`: local development only, behind `ALLOW_DEV_AUTH=1`.
 * 2. `X-Gateway-CP-Token: <token>`: the email gateway.
 * 3. `Authorization: Bearer <token>`: an access token that someone made, one of an AI assistant, or
 *    one that Auth0 gave the web app or an assistant.
 * 4. `X-API-Key: <key>`: an API key.
 * 5. The session cookie: someone signed in to the web app.
 *
 * A browser sends the cookie by itself, whoever made the page that sends the request. So it counts
 * only in a request from one of our own pages, which the browser vouches for in `Origin`.
 */
export const authPlugin = ({
  allowDevAuth = false,
  auth0,
  signIn = null,
}: {
  /** Honour `X-Dev-Auth`. Comes from `ALLOW_DEV_AUTH` (`env.devAuth.enabled`); local dev only. */
  allowDevAuth?: boolean;
  /** `env.auth0`. */
  auth0?: { webClientId?: string };
  /** `env.signIn`. Without it there are no sessions, and the cookie is ignored. */
  signIn?: Pick<SignInConfig, 'allowedOrigins' | 'mcp' | 'publicUrl' | 'secureCookies'> | null;
} = {}): Plugin<{ rawAuth: RawAuth }> => {
  if (allowDevAuth) {
    // oxlint-disable-next-line no-console
    console.warn('⚠️ DEV AUTH BYPASS ENABLED');
  }

  return useExtendContext(
    async (yogaContext: YogaInitialContext): Promise<{ rawAuth: RawAuth }> => {
      const request = yogaContext.request;
      const devAuthHeader = request.headers.get('x-dev-auth');
      const authHeader = request.headers.get('authorization');
      const apiKeyHeader = request.headers.get('x-api-key');
      const gatewayCpTokenHeader = request.headers.get('x-gateway-cp-token');

      // Parse the requested read scope once. Attach it only when the header was
      // actually sent, so requests without it keep the original rawAuth shape.
      const parsedScope = parseBusinessScopeHeader(request.headers.get(BUSINESS_SCOPE_HEADER));
      const scopeFields: { requestedBusinessScope?: BusinessScopeParseResult } =
        parsedScope.kind === 'absent' ? {} : { requestedBusinessScope: parsedScope };

      // Dev bypass takes precedence when explicitly enabled and user is resolvable.
      if (allowDevAuth && devAuthHeader) {
        const userId = devAuthHeader.trim();
        if (userId.length > 0) {
          const pool = (yogaContext as YogaInitialContext & { pool?: QueryablePool }).pool;
          if (pool) {
            const db = {
              query: async (queryStatement: string, values?: unknown[]) => {
                const result = await pool.query(queryStatement, values);
                return {
                  ...(result as object),
                  rowCount:
                    typeof (result as { rowCount?: number | null }).rowCount === 'number'
                      ? (result as { rowCount: number }).rowCount
                      : 0,
                };
              },
            } as Pick<DBProvider, 'query'>;

            const context = await handleDevBypassAuth(db, userId);
            if (context) {
              return {
                rawAuth: {
                  authType: 'devBypass',
                  token: userId,
                  ...scopeFields,
                },
              };
            }
          }
        }
      }

      // Gateway control-plane service identity (no tenant context)
      if (gatewayCpTokenHeader) {
        const token = gatewayCpTokenHeader.trim();
        if (token.length > 0) {
          return {
            rawAuth: {
              authType: 'gatewayControlPlane',
              token,
              ...scopeFields,
            },
          };
        }
      }

      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        if (token.length > 0) {
          return {
            rawAuth: { ...bearerAuth(token, request, { auth0, signIn }), ...scopeFields },
          };
        }
      }

      // Fallback to API key (e.g., automated tools)
      if (apiKeyHeader) {
        const token = apiKeyHeader.trim();
        if (token.length > 0) {
          return {
            rawAuth: {
              authType: 'apiKey',
              token,
              ...scopeFields,
            },
          };
        }
      }

      if (signIn?.allowedOrigins.has(request.headers.get('origin') ?? '')) {
        const secret = readCookie(request, sessionCookieName(signIn));
        if (secret) {
          return { rawAuth: { authType: 'session', token: secret, ...scopeFields } };
        }
      }

      // Unauthenticated or malformed headers
      return {
        rawAuth: {
          authType: null,
          token: null,
          ...scopeFields,
        },
      };
    },
  );
};

/** Tells the kinds of bearer tokens apart by how they look. Nothing here says that one is valid. */
function bearerAuth(
  token: string,
  request: Request,
  {
    auth0,
    signIn,
  }: {
    auth0: { webClientId?: string } | undefined;
    signIn: Pick<SignInConfig, 'mcp' | 'publicUrl'> | null;
  },
): Pick<RawAuth, 'authType' | 'token'> {
  if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
    return { authType: 'accessToken', token };
  }
  const nobody = { authType: null, token: null };
  // An assistant's token always comes with the header that makes the rules for agents apply.
  const assistant = (authType: 'mcp' | 'auth0App') =>
    agentClientOf(request) ? { authType, token } : nobody;

  const claims = claimsOf(token);
  if (signIn?.mcp && claims?.iss === signIn.publicUrl) {
    // It is for the MCP server, which passes it on. By itself it opens nothing here.
    const secret = request.headers.get(MCP_SERVER_SECRET_HEADER);
    const isFromMcpServer = !!secret && isSameSecret(secret, signIn.mcp.serverSecret);
    return isFromMcpServer ? assistant('mcp') : nobody;
  }
  // Auth0 gives the web app and the assistants tokens for one and the same audience.
  if (claims && auth0?.webClientId && auth0AppOf(claims) !== auth0.webClientId) {
    return assistant('auth0App');
  }
  return { authType: 'jwt', token };
}

function claimsOf(token: string): JWTPayload | null {
  try {
    return decodeJwt(token);
  } catch {
    return null;
  }
}
