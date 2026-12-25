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
export type SignInMethods = Record<'google' | 'email' | 'passkey' | 'auth0', boolean>;

/** `ADDED` is a new way into the account that was already signed in. */
export type SignInOutcome = { status: 'SIGNED_IN' | 'ADDED'; returnTo: string };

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
const apiUrl = (path: string): URL =>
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
}): Promise<SignInOutcome> => post('/auth/passkey/sign-in', passkey);

export async function addPasskeyResponse(passkey: {
  response: RegistrationResponseJSON;
  name: string;
}): Promise<void> {
  await post('/auth/passkey/add', passkey);
}

/**
 * Trades an access token of the login somebody had with Auth0 for a session. `CONFIRM_EMAIL` when
 * nobody used that login here before: a link that signs in was sent to its address.
 */
export const tradeAuth0Token = (login: {
  token: string;
  returnTo: string;
}): Promise<SignInOutcome | { status: 'CONFIRM_EMAIL'; email: string }> =>
  post('/auth/auth0', login);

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
