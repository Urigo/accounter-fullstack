import type { Injector } from 'graphql-modules';
import type { Plugin } from 'graphql-yoga';
import zod from 'zod';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { AuthRateLimitsProvider } from '../modules/auth/providers/auth-rate-limits.provider.js';
import { GOOGLE_CALLBACK_PATH } from '../modules/auth/providers/google-sign-in.provider.js';
import {
  SignInProvider,
  type Browser,
  type SignInOutcome,
} from '../modules/auth/providers/sign-in.provider.js';
import { UserSessionsProvider } from '../modules/auth/providers/user-sessions.provider.js';
import { getLogger, serializeError } from '../observability/log.js';
import { clientInfoOf } from './client-info.js';
import type { SignInConfig } from './config.js';
import {
  clearedCookieHeader,
  cookieHeader,
  googleCookieName,
  readCookie,
  sessionCookieName,
} from './cookies.js';
import { safeReturnTo } from './return-to.js';
import { SignInError } from './sign-in-error.js';

const { log } = getLogger(import.meta.url);

const MAX_BODY_BYTES = 64 * 1024;
const GOOGLE_COOKIE_SECONDS = 10 * 60;

const emailAddress = zod.string().trim().max(320).pipe(zod.email());
/** What `navigator.credentials` answered. The WebAuthn library checks what is inside. */
const credential = zod.looseObject({ id: zod.string().min(1).max(2000) });

const bodies = {
  start: zod.object({ returnTo: zod.string().optional(), add: zod.boolean().default(false) }),
  startEmail: zod.object({
    email: emailAddress,
    returnTo: zod.string().optional(),
    add: zod.boolean().default(false),
  }),
  finishEmail: zod.object({ email: emailAddress, token: zod.string().min(20).max(200) }),
  passkeyOptions: zod.object({ add: zod.boolean().default(false) }),
  passkeySignIn: zod.object({ response: credential, returnTo: zod.string().optional() }),
  passkeyAdd: zod.object({ response: credential, name: zod.string().trim().min(1).max(60) }),
  auth0: zod.object({ token: zod.string().min(1).max(20_000), returnTo: zod.string().optional() }),
};

type Call = { request: Request; url: URL; browser: Browser };
type Handler = (call: Call) => Promise<Response>;

/**
 * The HTTP side of signing in, under `/auth/`. Not GraphQL, because these set the session cookie
 * and Google sends browsers back to one of them.
 *
 * - `GET /auth/config`: the ways to sign in this server offers.
 * - `POST /auth/google/start`, then Google, then `GET /auth/google/callback`.
 * - `POST /auth/email/start` sends a link; the page it opens calls `POST /auth/email/finish`.
 * - `POST /auth/passkey/options`, then `/auth/passkey/sign-in` or `/auth/passkey/add`.
 * - `POST /auth/auth0`: trades an Auth0 access token for a session.
 * - `POST /auth/sign-out`.
 *
 * Every `POST` must come from a page of ours: a browser always says which origin a request is from,
 * and another site cannot change that. This is the protection against cross-site request forgery.
 */
export function signInPlugin(config: SignInConfig, injector: Pick<Injector, 'get'>): Plugin {
  const signIn = injector.get(SignInProvider);
  const sessions = injector.get(UserSessionsProvider);
  const rateLimits = injector.get(AuthRateLimitsProvider);
  const returnTo = (path: string | undefined) => safeReturnTo(path, config.frontendUrl);

  const sessionCookie = (outcome: SignInOutcome): string[] =>
    outcome.kind === 'SIGNED_IN'
      ? [cookieHeader(config, sessionCookieName(config), outcome.secret, outcome.maxAgeSeconds)]
      : [];

  /** The outcome for a page that called with `fetch`. The secret goes only into the cookie. */
  const answer = (outcome: SignInOutcome): Response =>
    json(
      outcome.kind === 'CONFIRM_EMAIL'
        ? { status: outcome.kind, email: outcome.email }
        : { status: outcome.kind, returnTo: outcome.returnTo },
      { cookies: sessionCookie(outcome) },
    );

  const routes: Record<string, Handler> = {
    'GET /auth/config': async () => json({ methods: signIn.methods() }),

    'POST /auth/google/start': async ({ request, browser }) => {
      const body = await readBody(request, bodies.start);
      const { url, state } = await signIn.startGoogle({
        returnTo: returnTo(body.returnTo),
        add: body.add,
        browser,
      });
      const cookie = cookieHeader(config, googleCookieName(config), state, GOOGLE_COOKIE_SECONDS);
      return json({ url }, { cookies: [cookie] });
    },

    [`GET ${GOOGLE_CALLBACK_PATH}`]: async ({ request, url, browser }) => {
      const spent = clearedCookieHeader(config, googleCookieName(config));
      let page: string;
      let cookies: string[] = [];
      try {
        const outcome = await signIn.finishGoogle({
          query: url.search,
          state: readCookie(request, googleCookieName(config)),
          browser,
        });
        cookies = sessionCookie(outcome);
        page =
          outcome.kind === 'CONFIRM_EMAIL'
            ? `/login#${new URLSearchParams({ confirm: outcome.email })}`
            : outcome.returnTo;
      } catch (error) {
        // A person is looking at this response, so it leads back to a page that can explain.
        const { code } = report(error);
        page = `${browser.session ? '/account' : '/login'}?${new URLSearchParams({ error: code })}`;
      }
      return withCookies(
        new Response(null, { status: 303, headers: { Location: `${config.frontendUrl}${page}` } }),
        [spent, ...cookies],
      );
    },

    'POST /auth/email/start': async ({ request, browser }) => {
      const body = await readBody(request, bodies.startEmail);
      await signIn.startEmail({ ...body, returnTo: returnTo(body.returnTo), browser });
      return json({ status: 'SENT' });
    },

    'POST /auth/email/finish': async ({ request, browser }) => {
      const body = await readBody(request, bodies.finishEmail);
      return answer(await signIn.finishEmail({ ...body, browser }));
    },

    'POST /auth/passkey/options': async ({ request, browser }) => {
      const { add } = await readBody(request, bodies.passkeyOptions);
      return json(
        add
          ? await signIn.passkeyRegistrationOptions(browser)
          : await signIn.passkeySignInOptions(),
      );
    },

    'POST /auth/passkey/sign-in': async ({ request, browser }) => {
      const body = await readBody(request, bodies.passkeySignIn);
      return answer(
        await signIn.signInWithPasskey({
          response: body.response as unknown as AuthenticationResponseJSON,
          returnTo: returnTo(body.returnTo),
          browser,
        }),
      );
    },

    'POST /auth/passkey/add': async ({ request, browser }) => {
      const body = await readBody(request, bodies.passkeyAdd);
      await signIn.registerPasskey({
        response: body.response as unknown as RegistrationResponseJSON,
        name: body.name,
        browser,
      });
      return json({ status: 'ADDED' });
    },

    'POST /auth/auth0': async ({ request, browser }) => {
      const body = await readBody(request, bodies.auth0);
      return answer(
        await signIn.exchangeAuth0Token({
          token: body.token,
          returnTo: returnTo(body.returnTo),
          browser,
        }),
      );
    },

    'POST /auth/sign-out': async ({ browser }) => {
      await signIn.signOut(browser);
      return json(
        { status: 'SIGNED_OUT' },
        { cookies: [clearedCookieHeader(config, sessionCookieName(config))] },
      );
    },
  };

  async function handle(request: Request, url: URL, serverContext: unknown): Promise<Response> {
    const route = routes[`${request.method} ${url.pathname}`];
    if (!route) {
      return json({ error: { code: 'NOT_FOUND', message: 'There is nothing here.' } }, 404);
    }
    const origin = request.headers.get('origin') ?? '';
    if (request.method === 'POST' && !config.allowedOrigins.has(origin)) {
      const message = 'This request does not come from a page of Accounter.';
      return json({ error: { code: 'FORBIDDEN_ORIGIN', message } }, 403);
    }
    const client = clientInfoOf(request, serverContext);
    try {
      if (url.pathname !== '/auth/config') {
        // Generous, since an office shares one address. Emails have a tighter limit of their own.
        const allowed = await rateLimits.allow([
          {
            action: 'auth',
            key: client.ipAddress ?? 'unknown',
            limit: 100,
            windowSeconds: 5 * 60,
          },
        ]);
        if (!allowed) {
          throw new SignInError('RATE_LIMITED');
        }
      }
      const secret = readCookie(request, sessionCookieName(config));
      const browser = { client, session: secret ? await sessions.find(secret) : null };
      return await route({ request, url, browser });
    } catch (error) {
      const { code, message, status } = report(error);
      return json({ error: { code, message } }, status);
    }
  }

  return {
    async onRequest({ request, url, serverContext, endResponse }) {
      // Preflights were answered by the CORS plugin, which runs first.
      if (url.pathname.startsWith('/auth/') && request.method !== 'OPTIONS') {
        endResponse(await handle(request, url, serverContext));
      }
    },
  };
}

async function readBody<Schema extends zod.ZodType>(
  request: Request,
  schema: Schema,
): Promise<zod.output<Schema>> {
  const length = Number(request.headers.get('content-length') ?? Number.NaN);
  const isJson = request.headers.get('content-type')?.split(';')[0].trim() === 'application/json';
  if (!isJson || !(length <= MAX_BODY_BYTES)) {
    throw new SignInError('BAD_REQUEST');
  }
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    throw new SignInError('BAD_REQUEST');
  }
  return body.data;
}

/** What to tell the caller about a failure. Ours to fix is logged; a refusal is not a failure. */
function report(error: unknown): { code: string; message: string; status: number } {
  if (error instanceof SignInError) {
    if (error.cause) {
      log('warn', 'sign-in-refused', { code: error.code, error: serializeError(error.cause) });
    }
    return error;
  }
  log('error', 'sign-in-failed', { error: serializeError(error) });
  const message = 'Signing in is not possible right now. Try again in a minute.';
  return { code: 'UNAVAILABLE', message, status: 503 };
}

function json(body: unknown, init: number | { cookies: string[] } = 200): Response {
  const status = typeof init === 'number' ? init : 200;
  const response = Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  return typeof init === 'number' ? response : withCookies(response, init.cookies);
}

function withCookies(response: Response, cookies: string[]): Response {
  for (const cookie of cookies) {
    response.headers.append('Set-Cookie', cookie);
  }
  return response;
}
