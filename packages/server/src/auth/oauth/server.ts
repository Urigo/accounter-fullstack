import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Injector } from 'graphql-modules';
import type { Plugin } from 'graphql-yoga';
import { errors, type Provider } from 'oidc-provider';
import zod from 'zod';
import { AuthRateLimitsProvider } from '../../modules/auth/providers/auth-rate-limits.provider.js';
import { addressOf, pageOf } from '../../modules/auth/providers/connected-apps.provider.js';
import { OAuthRecordsProvider } from '../../modules/auth/providers/oauth-records.provider.js';
import { OAuthSigningKeysProvider } from '../../modules/auth/providers/oauth-signing-keys.provider.js';
import { PendingInvitationsProvider } from '../../modules/auth/providers/pending-invitations.provider.js';
import type { Browser } from '../../modules/auth/providers/sign-in.provider.js';
import { UserAccountsProvider } from '../../modules/auth/providers/user-accounts.provider.js';
import {
  isRecentSignIn,
  type UserSession,
} from '../../modules/auth/providers/user-sessions.provider.js';
import { getLogger, serializeError } from '../../observability/log.js';
import type { Environment } from '../../shared/types/index.js';
import { clientInfoOf, clientInfoOfNodeRequest, placeOf } from '../client-info.js';
import { json, notFound, pageCalls, readBody, report } from '../http.js';
import { hashSecret } from '../secrets.js';
import { SignInError } from '../sign-in-error.js';
import { ERROR_PAGE_HEADERS, oauthErrorPage } from './error-page.js';
import {
  AUTHORIZATION_PATH,
  createProvider,
  INTERACTION_PATH,
  isProviderPath,
  REGISTRATION_PATH,
} from './provider.js';
import { readRegistration } from './registration.js';
import { parseScopes, WRITE_SCOPE } from './scopes.js';

const { log } = getLogger(import.meta.url);

const INTERACTION_ROUTE = new RegExp(
  `^${INTERACTION_PATH}/(?<uid>[\\w-]{16,64})(?:/(?<step>details|allow|deny))?$`,
);

const allowBody = zod.object({
  access: zod.enum(['READ', 'READ_WRITE']),
  /** Whose access it is, as the page showed it. */
  accountId: zod.string(),
});

/** The request as Node has it, which Yoga passes along. The library reads its cookie from it. */
type NodeRequest = { req: IncomingMessage; res: ServerResponse };
type Interaction = Awaited<ReturnType<Provider['interactionDetails']>>;

type Step = (call: {
  library: Provider;
  interaction: Interaction;
  request: Request;
  node: NodeRequest;
  browser: Browser;
}) => Promise<Response>;

export type OAuthServer = {
  /** Registration, and what the page that asks the person calls. */
  plugin: Plugin;
  /** Whether {@link OAuthServer.handle} is to answer the request, and not GraphQL Yoga. */
  handles(req: IncomingMessage): boolean;
  handle(req: IncomingMessage, res: ServerResponse): Promise<void>;
};

/**
 * The OAuth server that AI assistants connect through; null when no MCP server is configured. The
 * library answers what the protocol defines, from the raw request. A plugin of GraphQL Yoga answers
 * the rest.
 *
 * An app is connected like this:
 * 1. It registers: `POST /oauth/register`.
 * 2. It opens `/oauth/authorize`. The library sends the browser on to `/oauth/interaction/<uid>`,
 *    which leads to the page `/connect/<uid>` of the web app.
 * 3. The page reads `<uid>/details`, has the person sign in first unless they just did, and sends
 *    their answer to `<uid>/allow` or `<uid>/deny`. That counts only with the cookie the library set
 *    in step 2, so only in the browser that the app opened.
 * 4. The browser goes back through the library to the app, which gets its tokens at `/oauth/token`.
 */
export function createOAuthServer(
  env: Environment,
  injector: Pick<Injector, 'get'>,
): OAuthServer | null {
  const { signIn } = env;
  if (!signIn?.mcp) {
    return null;
  }
  const { mcp, publicUrl, frontendUrl } = signIn;
  const records = injector.get(OAuthRecordsProvider);
  const accounts = injector.get(UserAccountsProvider);
  const signingKeys = injector.get(OAuthSigningKeysProvider);
  const rateLimits = injector.get(AuthRateLimitsProvider);
  const businesses = injector.get(PendingInvitationsProvider);
  const call = pageCalls(signIn, injector);

  async function build() {
    const library = createProvider({
      publicUrl,
      mcp,
      signingKeys: await signingKeys.list(),
      secret: env.credentialsEncryptionKey,
      records,
      accounts,
    });
    return { library, handle: library.callback() };
  }
  // Built for the first request that needs it: that takes the database, and starting must not.
  let built: ReturnType<typeof build> | null = null;
  const getServer = () => {
    built ??= build().catch(error => {
      built = null;
      throw error;
    });
    return built;
  };

  async function register(request: Request, serverContext: unknown): Promise<Response> {
    const client = clientInfoOf(request, serverContext);
    try {
      const key = placeOf(client);
      // Generous: an assistant that runs on a server registers for all of its users from there.
      const limit = { action: 'oauth-register', key, limit: 200, windowSeconds: 60 * 60 };
      if (!(await rateLimits.allow([limit]))) {
        throw new SignInError('RATE_LIMITED');
      }
      const { library } = await getServer();
      const registration = await readRegistration(await readBody(request, zod.unknown()), library);
      if ('refused' in registration) {
        return json(registration.refused, 400);
      }
      const { client: app } = registration;
      await library.Client.adapter.upsert(app.client_id, app);
      return json(app, 201);
    } catch (error) {
      const { message, status } = report(error, { client, session: null });
      return json(
        {
          error: status === 400 ? 'invalid_client_metadata' : 'temporarily_unavailable',
          error_description: message,
        },
        status,
      );
    }
  }

  const steps: Record<string, Step> = {
    async details({ library, interaction, browser }) {
      const { userId, email } = justSignedIn(browser);
      const memberships = await accounts.listMemberships(userId);
      const ids = memberships.map(({ businessId }) => businessId);
      const names = await businesses.getBusinessNames(ids);
      return json({
        app: await appOf(library, interaction),
        access: scopesOf(interaction).access.includes(WRITE_SCOPE) ? 'READ_WRITE' : 'READ',
        account: { id: userId, email },
        businesses: ids.map(id => names.get(id) ?? id),
      });
    },

    async allow({ library, interaction, request, node, browser }) {
      const { userId } = justSignedIn(browser);
      const { access, accountId } = await readBody(request, allowBody);
      if (accountId !== userId) {
        // Somebody else signed in in another tab since the page asked.
        throw new SignInError('BAD_REQUEST');
      }
      const app = await appOf(library, interaction);
      const clientId = String(interaction.params['client_id']);
      const requested = scopesOf(interaction);
      const allowed = requested.access.filter(
        scope => scope !== WRITE_SCOPE || access === 'READ_WRITE',
      );
      const refused = requested.access.filter(scope => !allowed.includes(scope));

      const grant = new library.Grant({ accountId: userId, clientId });
      for (const resource of [interaction.params['resource'] ?? mcp.resourceUrl].flat()) {
        grant.addResourceScope(String(resource), allowed);
        if (refused.length) {
          // What was neither allowed nor refused, the library asks about again.
          grant.rejectResourceScope(String(resource), refused);
        }
      }
      grant.addOIDCScope(requested.other);
      const grantId = await grant.save();
      await records.noteRedirect(grantId, redirectUriOf(interaction));

      const redirectTo = await library.interactionResult(
        node.req,
        node.res,
        { login: { accountId: userId, remember: false }, consent: { grantId } },
        { mergeWithLastSubmission: false },
      );
      // Connecting an app again replaces its connection, so that the list has each app once.
      await records.deleteOtherGrants({ userId, clientId, keep: grantId });
      await accounts.recordForUser('APP_CONNECTED', userId, {
        client: browser.client,
        entityId: hashSecret(grantId),
        details: { ...app, access: allowed.includes(WRITE_SCOPE) ? 'READ_WRITE' : 'READ' },
      });
      return json({ redirectTo });
    },

    async deny({ library, node }) {
      const redirectTo = await library.interactionResult(
        node.req,
        node.res,
        { error: 'access_denied', error_description: 'The person did not allow it' },
        { mergeWithLastSubmission: false },
      );
      return json({ redirectTo });
    },
  };

  /** The request of an app that the browser holds the cookie of. */
  async function findInteraction(library: Provider, uid: string, { req, res }: NodeRequest) {
    try {
      const interaction = await library.interactionDetails(req, res);
      if (interaction.uid === uid) {
        return interaction;
      }
    } catch (error) {
      if (!(error instanceof errors.SessionNotFound)) {
        throw error;
      }
    }
    throw new SignInError('LINK_EXPIRED');
  }

  async function answer(request: Request, path: string, serverContext: unknown): Promise<Response> {
    if (path === REGISTRATION_PATH && request.method === 'POST') {
      return register(request, serverContext);
    }
    const { uid, step } = INTERACTION_ROUTE.exec(path)?.groups ?? {};
    const method = step === 'allow' || step === 'deny' ? 'POST' : 'GET';
    if (!uid || request.method !== method) {
      return notFound();
    }
    if (!step) {
      return new Response(null, {
        status: 303,
        headers: { Location: `${frontendUrl}/connect/${uid}`, 'Cache-Control': 'no-store' },
      });
    }
    return call(request, serverContext, async browser => {
      const node = serverContext as NodeRequest;
      const { library } = await getServer();
      const interaction = await findInteraction(library, uid, node);
      return steps[step]({ library, interaction, request, node, browser });
    });
  }

  return {
    plugin: {
      async onRequest({ request, url, serverContext, endResponse }) {
        // Preflights were answered by the CORS plugin, which runs first.
        if (url.pathname.startsWith('/oauth/') && request.method !== 'OPTIONS') {
          endResponse(await answer(request, url.pathname, serverContext));
        }
      },
    },
    handles: req => isProviderPath(pathOf(req)),
    async handle(req, res) {
      // The library takes its own address from the request, and anyone can send any host.
      const { host, protocol } = new URL(publicUrl);
      req.headers.host = host;
      req.headers['x-forwarded-proto'] = protocol.slice(0, -1);
      delete req.headers['x-forwarded-host'];
      try {
        // Anyone may start a request, and each is kept until it is answered or expires.
        if (pathOf(req) === AUTHORIZATION_PATH) {
          const client = clientInfoOfNodeRequest(req);
          const key = placeOf(client);
          const limit = { action: 'oauth-authorize', key, limit: 100, windowSeconds: 60 * 60 };
          if (!(await rateLimits.allow([limit]))) {
            const code = 'rate_limited';
            const { ipAddress } = client;
            log('info', 'oauth-request-refused', { route: 'authorization', code, ipAddress });
            refuse(req, res, 429, code);
            return;
          }
        }
        await (await getServer()).handle(req, res);
      } catch (error) {
        log('error', 'oauth-server-failed', { error: serializeError(error) });
        refuse(req, res, 503, 'temporarily_unavailable');
      }
    },
  };
}

const pathOf = (req: IncomingMessage) => (req.url ?? '').split('?')[0];

/** Answers in place of the library: a page where a person looks at it, JSON where an app does. */
function refuse(req: IncomingMessage, res: ServerResponse, status: number, error: string): void {
  if (res.headersSent) {
    res.destroy();
  } else if (pathOf(req).startsWith(AUTHORIZATION_PATH)) {
    res.writeHead(status, ERROR_PAGE_HEADERS).end(oauthErrorPage({ error }));
  } else {
    res
      .writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify({ error }));
  }
}

/**
 * An app keeps its access long after the browser is closed. So, like adding a way to sign in, it
 * takes more than finding a browser open that somebody signed in with long ago.
 */
function justSignedIn({ session }: Browser): UserSession {
  if (!session) {
    throw new SignInError('UNAUTHENTICATED');
  }
  if (!isRecentSignIn(session)) {
    throw new SignInError('REAUTH_REQUIRED');
  }
  return session;
}

const redirectUriOf = (interaction: Interaction) => String(interaction.params['redirect_uri']);

const scopesOf = (interaction: Interaction) =>
  parseScopes(interaction.params['scope'] as string | undefined);

/** The app that asks. Its name can be anything, so the page also shows where the answer goes. */
async function appOf(library: Provider, interaction: Interaction) {
  const client = await library.Client.find(String(interaction.params['client_id']));
  if (!client) {
    throw new SignInError('LINK_EXPIRED');
  }
  const redirectUri = redirectUriOf(interaction);
  return {
    name: client.clientName ?? null,
    address: addressOf(redirectUri),
    page: pageOf(redirectUri),
  };
}
