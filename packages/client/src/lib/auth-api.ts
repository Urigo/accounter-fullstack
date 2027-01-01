import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { graphqlUrlFor } from '../helpers/graphql-url.js';

/**
 * The server's sign-in endpoints (`packages/server/src/auth/sign-in-plugin.ts`) and those that
 * connect an assistant to an account. They stand beside the GraphQL one, on the API's origin, and
 * read and set the session cookie, so every call sends credentials.
 */

/** Which ways of signing in the server offers. */
export type SignInMethods = Record<'google' | 'email' | 'passkey', boolean>;

/** `ADDED` is a new way into the account that was already signed in. */
export type SignedIn = { status: 'SIGNED_IN' | 'ADDED'; returnTo: string };

/** `SECOND_STEP` means that the account also asks for a code, which `ROUTES.SECOND_STEP` takes. */
export type SignInOutcome = SignedIn | { status: 'SECOND_STEP' };

/**
 * Why a call failed: the server's code (`sign-in-error.ts` there), or `UNREACHABLE` when it gave
 * no answer. `helpers/auth-error-text.ts` has the words for each.
 */
export class AuthApiError extends Error {
  constructor(
    readonly code: string,
    options?: ErrorOptions,
  ) {
    super(`Signing in failed: ${code}`, options);
    this.name = 'AuthApiError';
  }
}

/** The code of a failed call, whatever was thrown. */
export function authErrorCode(error: unknown): string {
  return error instanceof AuthApiError ? error.code : 'UNAVAILABLE';
}

/** An address on the API's origin. */
export const apiUrl = (path: string): URL =>
  new URL(
    path,
    new URL(
      graphqlUrlFor(import.meta.env.VITE_GRAPHQL_URL, import.meta.env.MODE),
      window.location.href,
    ),
  );

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(path), { ...init, credentials: 'include' }).catch(cause => {
    throw new AuthApiError('UNREACHABLE', { cause });
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const { error } = (body ?? {}) as { error?: { code?: string } };
    throw new AuthApiError(error?.code ?? 'UNAVAILABLE');
  }
  return body as T;
}

const get = <T>(path: string): Promise<T> => call(path, {});

const post = <T>(path: string, body: Record<string, unknown> = {}): Promise<T> =>
  call(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export async function fetchSignInMethods(): Promise<SignInMethods> {
  return (await get<{ methods: SignInMethods }>('/auth/config')).methods;
}

/** `add` makes it a new way into the account that is signed in, here and in the calls below. */
type Purpose = { returnTo: string; add?: boolean };

/** Where to send the browser to sign in with Google. */
export async function startGoogle(purpose: Purpose): Promise<string> {
  return (await post<{ url: string }>('/auth/google/start', purpose)).url;
}

/** Emails a link that signs in. The answer is the same whether or not the address has an account. */
export async function sendSignInLink(link: Purpose & { email: string }): Promise<void> {
  await post('/auth/email/start', link);
}

/** Uses an emailed link. It works once, whatever comes of it. */
export const redeemSignInLink = (link: { email: string; token: string }): Promise<SignInOutcome> =>
  post('/auth/email/finish', link);

export const passkeySignInOptions = (): Promise<PublicKeyCredentialRequestOptionsJSON> =>
  post('/auth/passkey/options');

export const passkeyCreationOptions = (): Promise<PublicKeyCredentialCreationOptionsJSON> =>
  post('/auth/passkey/options', { add: true });

export const signInWithPasskeyResponse = (passkey: {
  response: AuthenticationResponseJSON;
  returnTo: string;
}): Promise<SignedIn> => post('/auth/passkey/sign-in', passkey);

export async function addPasskeyResponse(passkey: {
  response: RegistrationResponseJSON;
  name: string;
}): Promise<void> {
  await post('/auth/passkey/add', passkey);
}

/**
 * A sign-in that waits for its second step in this browser. With neither an app nor a passkey, the
 * person sets one of them up to go on.
 */
export type WaitingSignIn = {
  /** The address of the login that was used. */
  email: string;
  returnTo: string;
  /** Whether the person has an authenticator app, whose code finishes it. */
  app: boolean;
  /** Whether the person has a passkey, which signs in without a code. */
  passkey: boolean;
};

export const fetchWaitingSignIn = (): Promise<WaitingSignIn> => get('/auth/second-step');

/** Finishes that sign-in, with a code from the authenticator app or a recovery code. */
export const sendSecondStep = (code: string): Promise<SignedIn> =>
  post('/auth/second-step', { code });

/** What an authenticator app needs to make the codes of an account. */
export type NewAuthenticatorApp = {
  /** Goes back with the first code. */
  token: string;
  /** What to type into the app. */
  secret: string;
  /** What the QR code says. */
  address: string;
};

export const startAuthenticatorApp = (): Promise<NewAuthenticatorApp> =>
  post('/auth/authenticator/start');

/** From then on, signing in takes a code. Returns the recovery codes, which are not shown again. */
export async function addAuthenticatorApp(app: { token: string; code: string }): Promise<string[]> {
  return (await post<{ recoveryCodes: string[] }>('/auth/authenticator/add', app)).recoveryCodes;
}

/** Signed in with a second step that was set up on the way. The codes are not shown again. */
export type SignedInWithCodes = SignedIn & { recoveryCodes: string[] };

/*
 * The same for a person who cannot sign in before they have a second step. Adding one signs them in.
 */

export const startFirstAuthenticatorApp = (): Promise<NewAuthenticatorApp> =>
  post('/auth/second-step/authenticator/start');

export const addFirstAuthenticatorApp = (app: {
  token: string;
  code: string;
}): Promise<SignedInWithCodes> => post('/auth/second-step/authenticator/add', app);

export const firstPasskeyOptions = (): Promise<PublicKeyCredentialCreationOptionsJSON> =>
  post('/auth/second-step/passkey/options');

export const addFirstPasskeyResponse = (
  response: RegistrationResponseJSON,
): Promise<SignedInWithCodes> => post('/auth/second-step/passkey/add', { response });

export async function endThisSession(): Promise<void> {
  await post('/auth/sign-out');
}

/** What an assistant asks for, and of whom. */
export type ConnectionRequest = {
  app: {
    /** What the app calls itself, which proves nothing. */
    name: string | null;
    /** Where the answer goes: a website, or the address of an app. Null for a local program. */
    address: string | null;
    /** The page of the website that it goes to. Null when it is no website. */
    page: string | null;
  };
  access: 'READ' | 'READ_WRITE';
  account: { id: string; email: string | null };
  /** The names of the businesses it would reach. */
  businesses: string[];
};

const interaction = (uid: string, step: string): string =>
  `/oauth/interaction/${encodeURIComponent(uid)}/${step}`;

export const fetchConnectionRequest = (uid: string): Promise<ConnectionRequest> =>
  get(interaction(uid, 'details'));

/** Both answers return the address, at the assistant, that finishes connecting. */
export async function allowConnection(
  uid: string,
  allowed: {
    access: ConnectionRequest['access'];
    /** The account that the person was shown, which the server checks they are still signed in to. */
    accountId: string;
  },
): Promise<string> {
  return (await post<{ redirectTo: string }>(interaction(uid, 'allow'), allowed)).redirectTo;
}

export async function denyConnection(uid: string): Promise<string> {
  return (await post<{ redirectTo: string }>(interaction(uid, 'deny'))).redirectTo;
}
