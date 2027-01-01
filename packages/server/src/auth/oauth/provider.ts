import { createHmac } from 'node:crypto';
import type { EventEmitter } from 'node:events';
import type { JWK } from 'jose';
import Provider, { errors, type KoaContextWithOIDC } from 'oidc-provider';
import type { OAuthRecordsProvider } from '../../modules/auth/providers/oauth-records.provider.js';
import type { UserAccountsProvider } from '../../modules/auth/providers/user-accounts.provider.js';
import { getLogger, serializeError } from '../../observability/log.js';
import { clientInfoOfNodeRequest } from '../client-info.js';
import type { McpConfig } from '../config.js';
import { hashSecret } from '../secrets.js';
import { oauthAdapter } from './adapter.js';
import { ERROR_PAGE_HEADERS, oauthErrorPage, type OAuthError } from './error-page.js';
import { GRANT_CLAIM, parseScopes, READ_SCOPE, WRITE_SCOPE } from './scopes.js';

const { log } = getLogger(import.meta.url);

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const AUTHORIZATION_PATH = '/oauth/authorize';
export const REGISTRATION_PATH = '/oauth/register';
export const INTERACTION_PATH = '/oauth/interaction';

const DISCOVERY_PATHS = new Set([
  '/.well-known/oauth-authorization-server',
  '/.well-known/openid-configuration',
]);

/** Where the browser goes on to the app once the person answered: the id of the request at the end. */
const RESUME_PATH = new RegExp(`^${AUTHORIZATION_PATH}/[\\w-]+$`);

/**
 * Whether `oidc-provider` answers this path. The rest of `/oauth/` is ours. Written out in full: the
 * library's router also takes a slash at the end, which what is checked of a path here would miss.
 */
export function isProviderPath(path: string): boolean {
  return (
    DISCOVERY_PATHS.has(path) ||
    RESUME_PATH.test(path) ||
    [AUTHORIZATION_PATH, '/oauth/token', '/oauth/jwks', '/oauth/revoke'].includes(path)
  );
}

/**
 * The OAuth server that AI assistants sign in through to the MCP server. `oidc-provider` implements
 * the protocol; this says what it may do:
 *
 * - One flow: an authorization code with PKCE, for apps that keep no secret.
 * - Tokens only for the MCP server. They last an hour, and refresh tokens change with every use.
 * - It asks the person every time, on a page of the web app. That they allowed the app before is no
 *   reason to connect it again without them.
 * - Until they answered, nobody is sent to the app. Anyone can register one, so a link to us would
 *   otherwise lead to any website, past a person who looks at where it goes.
 */
export function createProvider(params: {
  publicUrl: string;
  mcp: McpConfig;
  signingKeys: JWK[];
  /** What the key of the cookies is derived from. */
  secret: string;
  records: OAuthRecordsProvider;
  accounts: UserAccountsProvider;
}): Provider {
  const { publicUrl, mcp, signingKeys, secret, records, accounts } = params;

  const provider = new Provider(publicUrl, {
    adapter: model => oauthAdapter(records, model),
    jwks: { keys: signingKeys as { kty: string }[] },
    cookies: {
      keys: [createHmac('sha256', secret).update('accounter/oauth-cookies/v1').digest('base64url')],
      names: {
        session: 'accounter_oauth_session',
        interaction: 'accounter_oauth_interaction',
        resume: 'accounter_oauth_resume',
      },
    },
    routes: {
      authorization: AUTHORIZATION_PATH,
      token: '/oauth/token',
      jwks: '/oauth/jwks',
      revocation: '/oauth/revoke',
    },
    discovery: { registration_endpoint: `${publicUrl}${REGISTRATION_PATH}` },

    responseTypes: ['code'],
    scopes: ['offline_access'],
    clientAuthMethods: ['none'],
    clientDefaults: {
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    pkce: { required: () => true },
    // Pages may call the token endpoint: it reads no cookie, so they cannot misuse a browser.
    clientBasedCORS: () => true,

    ttl: {
      AuthorizationCode: MINUTE,
      AccessToken: HOUR,
      IdToken: HOUR,
      RefreshToken: 30 * DAY,
      Grant: 180 * DAY,
      // Long enough to sign in with an emailed link on the way.
      Interaction: HOUR,
      // Not kept at all, see the adapter.
      Session: MINUTE,
    },
    issueRefreshToken: async (_ctx, client) => client.grantTypeAllowed('refresh_token'),
    rotateRefreshToken: true,
    // A connection outlives the browser that made it, until the person ends it.
    expiresWithSession: async () => false,
    extraTokenClaims: async (_ctx, token) =>
      'grantId' in token && token.grantId
        ? { [GRANT_CLAIM]: hashSecret(String(token.grantId)) }
        : undefined,

    findAccount: async (_ctx, id) =>
      (await accounts.get(id)) ? { accountId: id, claims: async () => ({ sub: id }) } : undefined,
    interactions: { url: (_ctx, interaction) => `${INTERACTION_PATH}/${interaction.uid}` },
    // Only the grant that the person just gave. Without one the library asks.
    loadExistingGrant: async ctx => {
      const grantId = ctx.oidc.result?.consent?.grantId;
      return grantId ? ctx.oidc.provider.Grant.find(grantId) : undefined;
    },

    features: {
      devInteractions: { enabled: false },
      dPoP: { enabled: false },
      pushedAuthorizationRequests: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      userinfo: { enabled: false },
      revocation: { enabled: true },
      resourceIndicators: {
        enabled: true,
        defaultResource: async () => mcp.resourceUrl,
        useGrantedResource: async () => true,
        getResourceServerInfo: async (_ctx, resource) => {
          if (!isMcpServer(resource, mcp)) {
            throw new errors.InvalidTarget('tokens for this resource are not issued here');
          }
          return {
            scope: `${READ_SCOPE} ${WRITE_SCOPE}`,
            audience: mcp.resourceUrl,
            accessTokenTTL: HOUR,
            accessTokenFormat: 'jwt',
            jwt: { sign: { alg: 'RS256' } },
          };
        },
      },
    },

    renderError: async (ctx, out) => showError(ctx, out),
  });

  // Trusts the headers that `createOAuthServer` sets, and only those.
  provider.proxy = true;

  provider.use(async (ctx, next) => {
    if (ctx.path === AUTHORIZATION_PATH && !Array.isArray(ctx.query['scope'])) {
      const { access, other } = parseScopes(ctx.query['scope']);
      ctx.query = { ...ctx.query, scope: [...access, ...other].join(' ') };
    }
    await next();
    // 404 is a method that the library does not answer there.
    if (ctx.path === AUTHORIZATION_PATH && ctx.status !== 404 && !asksPerson(ctx)) {
      // By the protocol the app would be told, which sends the browser there (RFC 9700, 4.11.2).
      const refusal = ctx.state['refusal'] as errors.OIDCProviderError | undefined;
      ctx.remove('Location');
      // What it would redirect for, the library also gives the status of a redirect.
      ctx.status = refusal?.expose ? Math.max(refusal.statusCode, 400) : 500;
      showError(ctx, refusal?.expose ? refusal : { error: 'server_error' });
    }
    if (DISCOVERY_PATHS.has(ctx.path) && ctx.status === 200) {
      // The library lists only the scopes of OAuth itself.
      ctx.body = {
        ...(ctx.body as object),
        scopes_supported: [READ_SCOPE, WRITE_SCOPE, 'offline_access'],
      };
    }
  });

  const logRefusal = (ctx: KoaContextWithOIDC, error: errors.OIDCProviderError) =>
    log('info', 'oauth-request-refused', {
      route: ctx.oidc?.route,
      code: error.error,
      reason: error.error_detail ?? error.error_description,
      ipAddress: clientInfoOfNodeRequest(ctx.req).ipAddress,
    });
  provider.on('authorization.error', (ctx, error) => {
    ctx.state['refusal'] = error;
    logRefusal(ctx, error);
  });
  provider.on('grant.error', logRefusal);
  provider.on('revocation.error', logRefusal);
  provider.on('server_error', (ctx, error) =>
    log('error', 'oauth-request-failed', { route: ctx.oidc?.route, error: serializeError(error) }),
  );
  // Koa's own event, which the types of the library leave out. Without a listener it prints.
  const koa: EventEmitter = provider;
  koa.on('error', (error: Error) =>
    log('error', 'oauth-server-failed', { error: serializeError(error) }),
  );
  return provider;
}

type Context = Parameters<Parameters<Provider['use']>[0]>[0];

/** Whether the answer leads to the page where the person decides. */
const asksPerson = (ctx: Context) =>
  ctx.status === 303 && ctx.response.get('Location').startsWith(`${INTERACTION_PATH}/`);

function showError(ctx: Context, error: OAuthError): void {
  ctx.set(ERROR_PAGE_HEADERS);
  ctx.body = oauthErrorPage(error);
}

/** Apps name the MCP server by its endpoint or by its origin, with or without a slash at the end. */
function isMcpServer(resource: string, mcp: McpConfig): boolean {
  const named = URL.parse(resource);
  const ours = new URL(mcp.resourceUrl);
  const path = (url: URL) => url.pathname.replace(/\/$/, '');
  return named?.origin === ours.origin && !named.search && ['', path(ours)].includes(path(named));
}
