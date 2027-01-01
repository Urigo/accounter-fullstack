import type { Injector } from 'graphql-modules';
import type { Plugin } from 'graphql-yoga';
import zod from 'zod';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { GOOGLE_CALLBACK_PATH } from '../modules/auth/providers/google-sign-in.provider.js';
import {
  SignInProvider,
  type Browser,
  type SignedInWithCodes,
  type SignInOutcome,
} from '../modules/auth/providers/sign-in.provider.js';
import type { SignInConfig } from './config.js';
import {
  clearedCookieHeader,
  cookieHeader,
  googleCookieName,
  readCookie,
  secondStepCookieName,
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
  secondStep: zod.object({ code: zod.string().max(100) }),
  authenticatorAdd: zod.object({
    token: zod.string().min(20).max(200),
    code: zod.string().max(100),
  }),
  passkeySetUp: zod.object({ response: credential }),
};

/** The cookie that the secret of each outcome goes into. */
const OUTCOME_COOKIES = {
  SIGNED_IN: sessionCookieName,
  SECOND_STEP: secondStepCookieName,
  CONFIRM_EMAIL: googleCookieName,
} satisfies Record<Exclude<SignInOutcome['kind'], 'ADDED'>, unknown>;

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
 * - `GET /auth/second-step`, then `POST` there, when the account asks for a second step. When it has
 *   none and needs one, the calls under `/auth/second-step/authenticator` and `/passkey` set it up.
 * - `POST /auth/authenticator/start`, then `/auth/authenticator/add`, to set that up.
 * - `POST /auth/sign-out`.
 *
 * {@link pageCalls} says which requests it accepts.
 */
export function signInPlugin(config: SignInConfig, injector: Pick<Injector, 'get'>): Plugin {
  const signIn = injector.get(SignInProvider);
  const call = pageCalls(config, injector);
  const returnTo = (path: string | undefined) => safeReturnTo(path, config.frontendUrl);

  /** The secret of the sign-in that waits for its second step in this browser. */
  const waitingToken = (request: Request) => readCookie(request, secondStepCookieName(config));
  const nothingWaits = clearedCookieHeader(config, secondStepCookieName(config));

  /** The secret of an outcome goes only into a cookie, where no script can read it. */
  const outcomeCookies = (outcome: SignInOutcome): string[] => {
    if (outcome.kind === 'ADDED') {
      return [];
    }
    const name = OUTCOME_COOKIES[outcome.kind](config);
    return [
      cookieHeader(config, name, outcome.secret, outcome.maxAgeSeconds),
      ...(outcome.kind === 'SIGNED_IN' ? [nothingWaits] : []),
    ];
  };

  /** The outcome for a page that called with `fetch`. */
  const answer = (outcome: SignInOutcome): Response => {
    const cookies = outcomeCookies(outcome);
    switch (outcome.kind) {
      case 'CONFIRM_EMAIL':
        return json({ status: outcome.kind, email: outcome.email }, { cookies });
      case 'SECOND_STEP':
        return json({ status: outcome.kind }, { cookies });
      default:
        return json({ status: outcome.kind, returnTo: outcome.returnTo }, { cookies });
    }
  };

  /** Signed in with a second step that was set up just now. */
  const answerWithCodes = (signedIn: SignedInWithCodes): Response => {
    const { kind, returnTo, recoveryCodes } = signedIn;
    return json({ status: kind, returnTo, recoveryCodes }, { cookies: outcomeCookies(signedIn) });
  };

  /** The page of the web app that a browser goes on to. */
  const pageAfter = (outcome: SignInOutcome): string => {
    switch (outcome.kind) {
      case 'CONFIRM_EMAIL':
        return `/login#${new URLSearchParams({ confirm: outcome.email })}`;
      case 'SECOND_STEP':
        return '/login#second-step';
      default:
        return outcome.returnTo;
    }
  };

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
        page = pageAfter(outcome);
      } catch (error) {
        // A person is looking at this response, so it leads back to a page that can explain.
        const { code } = report(error, browser);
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
          token: waitingToken(request),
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

    'GET /auth/second-step': async ({ request }) =>
      json(await signIn.getSecondStep(waitingToken(request))),

    'POST /auth/second-step': async ({ request, browser }) => {
      const { code } = await readBody(request, bodies.secondStep);
      const token = waitingToken(request);
      return answer(await signIn.finishSecondStep({ token, code, browser }));
    },

    'POST /auth/second-step/authenticator/start': async ({ request }) =>
      json(await signIn.startFirstApp(waitingToken(request))),

    'POST /auth/second-step/authenticator/add': async ({ request, browser }) => {
      const app = await readBody(request, bodies.authenticatorAdd);
      const token = waitingToken(request);
      return answerWithCodes(await signIn.finishWithFirstApp({ token, app, browser }));
    },

    'POST /auth/second-step/passkey/options': async ({ request }) =>
      json(await signIn.firstPasskeyOptions(waitingToken(request))),

    'POST /auth/second-step/passkey/add': async ({ request, browser }) => {
      const body = await readBody(request, bodies.passkeySetUp);
      const token = waitingToken(request);
      const response = body.response as unknown as RegistrationResponseJSON;
      return answerWithCodes(await signIn.finishWithFirstPasskey({ token, response, browser }));
    },

    'POST /auth/authenticator/start': async ({ browser }) =>
      json(await signIn.startAuthenticatorApp(browser)),

    'POST /auth/authenticator/add': async ({ request, browser }) => {
      const body = await readBody(request, bodies.authenticatorAdd);
      const recoveryCodes = await signIn.addAuthenticatorApp({ ...body, browser });
      return json({ status: 'ADDED', recoveryCodes });
    },

    'POST /auth/sign-out': async ({ browser }) => {
      await signIn.signOut(browser);
      return json(
        { status: 'SIGNED_OUT' },
        { cookies: [clearedCookieHeader(config, sessionCookieName(config)), nothingWaits] },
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
