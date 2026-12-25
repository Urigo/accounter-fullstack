import type { Injector } from 'graphql-modules';
import type { Plugin } from 'graphql-yoga';
import zod from 'zod';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { GOOGLE_CALLBACK_PATH } from '../modules/auth/providers/google-sign-in.provider.js';
import {
  SignInProvider,
  type Browser,
  type SignInOutcome,
} from '../modules/auth/providers/sign-in.provider.js';
import type { SignInConfig } from './config.js';
import {
  clearedCookieHeader,
  cookieHeader,
  googleCookieName,
  readCookie,
  sessionCookieName,
} from './cookies.js';
import { json, notFound, pageCalls, readBody, report, withCookies } from './http.js';
import { safeReturnTo } from './return-to.js';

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
 * {@link pageCalls} says which requests it accepts.
 */
export function signInPlugin(config: SignInConfig, injector: Pick<Injector, 'get'>): Plugin {
  const signIn = injector.get(SignInProvider);
  const call = pageCalls(config, injector);
  const returnTo = (path: string | undefined) => safeReturnTo(path, config.frontendUrl);

  /** The secret of an outcome goes only into a cookie, where no script can read it. */
  const outcomeCookies = (outcome: SignInOutcome): string[] => {
    if (outcome.kind === 'ADDED') {
      return [];
    }
    const cookieName = outcome.kind === 'SIGNED_IN' ? sessionCookieName : googleCookieName;
    return [cookieHeader(config, cookieName(config), outcome.secret, outcome.maxAgeSeconds)];
  };

  /** The outcome for a page that called with `fetch`. */
  const answer = (outcome: SignInOutcome): Response =>
    json(
      outcome.kind === 'CONFIRM_EMAIL'
        ? { status: outcome.kind, email: outcome.email }
        : { status: outcome.kind, returnTo: outcome.returnTo },
      { cookies: outcomeCookies(outcome) },
    );

  const routes: Record<string, Handler> = {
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
      let page: string;
      let cookies = [clearedCookieHeader(config, googleCookieName(config))];
      try {
        const outcome = await signIn.finishGoogle({
          query: url.search,
          state: readCookie(request, googleCookieName(config)),
          browser,
        });
        // One to confirm an address replaces the spent one: a response sets a cookie only once.
        cookies = [
          ...(outcome.kind === 'CONFIRM_EMAIL' ? [] : cookies),
          ...outcomeCookies(outcome),
        ];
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
        cookies,
      );
    },

    'POST /auth/email/start': async ({ request, browser }) => {
      const body = await readBody(request, bodies.startEmail);
      await signIn.startEmail({ ...body, returnTo: returnTo(body.returnTo), browser });
      return json({ status: 'SENT' });
    },

    'POST /auth/email/finish': async ({ request, browser }) => {
      const body = await readBody(request, bodies.finishEmail);
      const browserSecret = readCookie(request, googleCookieName(config));
      return answer(await signIn.finishEmail({ ...body, browserSecret, browser }));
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

  return {
    async onRequest({ request, url, serverContext, endResponse }) {
      // Preflights were answered by the CORS plugin, which runs first.
      if (!url.pathname.startsWith('/auth/') || request.method === 'OPTIONS') {
        return;
      }
      const endpoint = `${request.method} ${url.pathname}`;
      if (endpoint === 'GET /auth/config') {
        endResponse(json({ methods: signIn.methods() }));
        return;
      }
      const route = routes[endpoint];
      endResponse(
        route
          ? await call(request, serverContext, browser => route({ request, url, browser }))
          : notFound(),
      );
    },
  };
}
