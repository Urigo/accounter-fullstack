import { Inject, Injectable, Scope } from 'graphql-modules';
import type { PoolClient } from 'pg';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { auth0AppOf, isBadTokenError, verifyAuth0Token } from '../../../auth/auth0-token.js';
import { placeOf, type ClientInfo } from '../../../auth/client-info.js';
import {
  addEmailAddressEmail,
  confirmGoogleEmail,
  signInLinkEmail,
  signInMethodsChangedEmail,
} from '../../../auth/emails.js';
import { hashSecret, isSameSecret, newSecret } from '../../../auth/secrets.js';
import { SignInError } from '../../../auth/sign-in-error.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { normalizeEmail, resolveCallerEmail } from '../helpers/caller-email.helper.js';
import { AuthFlowsProvider, type AuthFlowData } from './auth-flows.provider.js';
import { AuthRateLimitsProvider } from './auth-rate-limits.provider.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';
import { EmailProvider } from './email.provider.js';
import { GoogleSignInProvider } from './google-sign-in.provider.js';
import { PasskeysProvider } from './passkeys.provider.js';
import {
  fromAuth0Id,
  UserAccountsProvider,
  type LoginProvider,
  type ProvenLogin,
  type WayIn,
} from './user-accounts.provider.js';
import {
  isRecentSignIn,
  UserSessionsProvider,
  type SignInMethod,
  type UserSession,
} from './user-sessions.provider.js';

const { log } = getLogger(import.meta.url);

const LINK_TTL_MINUTES = 15;
const GOOGLE_TTL_SECONDS = 10 * 60;
/** The page that gets a token from Auth0 trades it at once, so an older one was taken from it. */
const AUTH0_TOKEN_MAX_AGE_SECONDS = 5 * 60;

/** The browser a request came from. */
export type Browser = {
  client: ClientInfo;
  /** The session its cookie holds, if it is signed in. */
  session: UserSession | null;
};

export type SignInOutcome =
  /** The secret belongs in the session cookie. */
  | { kind: 'SIGNED_IN'; secret: string; maxAgeSeconds: number; returnTo: string }
  /** The login was added to the account the browser is signed in to. */
  | { kind: 'ADDED'; returnTo: string }
  /**
   * The address may not be the person's any more, so a link to confirm it was sent there. The secret
   * belongs in a cookie: it shows the link that it was opened in the same browser.
   */
  | { kind: 'CONFIRM_EMAIL'; email: string; secret: string; maxAgeSeconds: number };

const METHOD_NAMES: Record<
  LoginProvider | 'PASSKEY',
  (label: string) => { en: string; he: string }
> = {
  GOOGLE: label => ({ en: `the Google account ${label}`, he: `חשבון ה-Google ${label}` }),
  EMAIL: label => ({ en: `a link sent to ${label}`, he: `קישור שנשלח אל ${label}` }),
  AUTH0: label => ({ en: `the earlier login ${label}`, he: `הכניסה הקודמת ${label}` }),
  PASSKEY: label => ({ en: `the passkey “${label}”`, he: `מפתח הכניסה “${label}”` }),
};

/** Signing in and out, and changing how a person signs in. The HTTP side is `src/auth`. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class SignInProvider {
  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    private db: DBProvider,
    private accounts: UserAccountsProvider,
    private sessions: UserSessionsProvider,
    private flows: AuthFlowsProvider,
    private rateLimits: AuthRateLimitsProvider,
    private google: GoogleSignInProvider,
    private passkeys: PasskeysProvider,
    private email: EmailProvider,
    private auth0Management: Auth0ManagementProvider,
  ) {}

  /** What the sign-in page can offer. */
  public methods(): Record<'google' | 'email' | 'passkey' | 'auth0', boolean> {
    return {
      google: this.google.isConfigured,
      email: this.email.isConfigured,
      passkey: !!this.env.signIn,
      auth0: !!this.env.auth0?.webClientId,
    };
  }

  public async startGoogle(params: {
    returnTo: string;
    /** Add the Google account to the one the browser is signed in to, instead of signing in. */
    add: boolean;
    browser: Browser;
  }): Promise<{ url: string; state: string }> {
    const userId = params.add ? this.requireRecentSession(params.browser).userId : null;
    const state = newSecret();
    const { url, codeVerifier, nonce } = await this.google.start(state);
    await this.flows.start({
      kind: 'GOOGLE',
      token: state,
      userId,
      data: { codeVerifier, nonce, returnTo: params.returnTo },
      ttlSeconds: GOOGLE_TTL_SECONDS,
    });
    return { url, state };
  }

  public async finishGoogle(params: {
    /** The query string Google sent the browser back with. */
    query: string;
    /** The state the browser was given when it started. */
    state: string | null;
    browser: Browser;
  }): Promise<SignInOutcome> {
    const query = new URLSearchParams(params.query);
    const returned = query.get('state');
    // Without the match, a link could finish a sign-in someone else started: theirs, in this browser.
    if (!params.state || !returned || !isSameSecret(params.state, returned)) {
      throw new SignInError('GOOGLE_FAILED');
    }
    const flow = await this.flows.take('GOOGLE', params.state);
    if (!flow) {
      throw new SignInError('LINK_EXPIRED');
    }
    if (query.get('error') === 'access_denied') {
      throw new SignInError('GOOGLE_CANCELLED');
    }
    const { codeVerifier, nonce, returnTo } = flow.data;
    const profile = await this.google.finish({
      query: params.query,
      state: params.state,
      codeVerifier,
      nonce,
    });

    const { subject, email, displayName } = profile;
    // Whoever could once read a mailbox may have made a Google account with its address.
    const outcome = await this.finish({
      login: {
        provider: 'GOOGLE',
        subject,
        email,
        emailProof: profile.vouchesForEmail ? 'CURRENT' : 'EARLIER',
        displayName,
      },
      forUserId: flow.userId,
      returnTo,
      browser: params.browser,
    });
    return (
      outcome ??
      this.confirmAddress({
        email,
        google: { subject, displayName },
        userId: flow.userId,
        returnTo,
        from: params.browser.client,
      })
    );
  }

  /**
   * Sends a link that signs in, or adds the address to the signed-in account. It is sent to anyone
   * who asks, and the answer is always the same, so this does not tell who has an account.
   */
  public async startEmail(params: {
    email: string;
    returnTo: string;
    add: boolean;
    browser: Browser;
  }): Promise<void> {
    if (!this.email.isConfigured) {
      throw new SignInError('METHOD_UNAVAILABLE');
    }
    const userId = params.add ? this.requireRecentSession(params.browser).userId : null;
    await this.sendLink({
      data: { email: params.email.trim().toLowerCase(), returnTo: params.returnTo },
      userId,
      from: params.browser.client,
    });
  }

  public async finishEmail(params: {
    token: string;
    /** The address the page showed, so that it cannot have shown another one. */
    email: string;
    /** The secret the browser got when a sign-in in it had to confirm an address. */
    browserSecret: string | null;
    browser: Browser;
  }): Promise<SignInOutcome> {
    const flow = await this.flows.take('EMAIL', params.token);
    if (!flow || flow.data.email !== params.email.trim().toLowerCase()) {
      throw new SignInError('LINK_EXPIRED');
    }
    const { email, google, returnTo } = flow.data;
    // The link shows that the mailbox is theirs, and nothing about the Google account: somebody else
    // may have signed in with it to get this link sent. In another browser it signs in by itself.
    const isTheirGoogle =
      google &&
      (flow.userId !== null ||
        isSameSecret(hashSecret(params.browserSecret ?? ''), google.browserHash));
    const login: ProvenLogin = {
      ...(isTheirGoogle
        ? { provider: 'GOOGLE', subject: google.subject, displayName: google.displayName }
        : { provider: 'EMAIL', subject: email }),
      email,
      emailProof: 'CURRENT',
    };
    const outcome = await this.finish({
      login,
      forUserId: flow.userId,
      returnTo,
      browser: params.browser,
    });
    if (!outcome) {
      throw new SignInError('LINK_EXPIRED');
    }
    return outcome;
  }

  public passkeySignInOptions() {
    return this.passkeys.signInOptions();
  }

  public async signInWithPasskey(params: {
    response: AuthenticationResponseJSON;
    returnTo: string;
    browser: Browser;
  }): Promise<SignInOutcome> {
    const passkey = await this.passkeys.verify(params.response);
    const session = await this.db.transaction(async client => {
      await this.accounts.usePasskey(passkey, client);
      return this.startSession(passkey.userId, 'PASSKEY', params.browser, client);
    });
    return { kind: 'SIGNED_IN', ...session, returnTo: params.returnTo };
  }

  public passkeyRegistrationOptions(browser: Browser) {
    return this.passkeys.registrationOptions(this.requireRecentSession(browser).userId);
  }

  public async registerPasskey(params: {
    response: RegistrationResponseJSON;
    name: string;
    browser: Browser;
  }): Promise<void> {
    const { userId } = this.requireRecentSession(params.browser);
    const { response, name } = params;
    await this.passkeys.register({ userId, response, name, client: params.browser.client });
    this.announce({ userId, change: 'added', way: { kind: 'PASSKEY', label: name } });
  }

  /**
   * Trades an Auth0 access token for a session here, while people still have logins there. Only one
   * of the web app: an AI assistant has a token of its owner too, and must not become them.
   */
  public async exchangeAuth0Token(params: {
    token: string;
    returnTo: string;
    browser: Browser;
  }): Promise<SignInOutcome> {
    const { auth0 } = this.env;
    if (!auth0?.webClientId) {
      throw new SignInError('METHOD_UNAVAILABLE');
    }
    let claims;
    try {
      claims = await verifyAuth0Token(params.token, auth0, {
        maxAgeSeconds: AUTH0_TOKEN_MAX_AGE_SECONDS,
      });
    } catch (error) {
      if (isBadTokenError(error)) {
        throw new SignInError('UNAUTHENTICATED');
      }
      throw error;
    }
    const auth0UserId = claims.sub;
    if (!auth0UserId || auth0AppOf(claims) !== auth0.webClientId) {
      throw new SignInError('UNAUTHENTICATED');
    }
    const profile = await resolveCallerEmail(this.auth0Management, {
      auth0UserId,
      email: typeof claims['email'] === 'string' ? claims['email'] : null,
      emailVerified: claims['email_verified'] === true,
    });
    const email = normalizeEmail(profile.email);
    const login = {
      provider: 'AUTH0',
      subject: auth0UserId,
      email,
      emailProof: profile.emailVerified ? 'EARLIER' : 'NONE',
    } satisfies ProvenLogin;
    const { returnTo, browser } = params;
    const outcome = await this.finish({ login, forUserId: null, returnTo, browser });
    if (outcome) {
      return outcome;
    }
    if (!email || !profile.emailVerified) {
      throw new SignInError('EMAIL_UNVERIFIED');
    }
    // Nobody used this login here before. One with Google can go on being used, so the link adds it.
    const { provider, subject } = fromAuth0Id(auth0UserId);
    return this.confirmAddress({
      email,
      google: provider === 'GOOGLE' ? { subject, displayName: null } : null,
      userId: null,
      returnTo,
      from: browser.client,
    });
  }

  public async signOut(browser: Browser): Promise<void> {
    const { session, client } = browser;
    if (session && (await this.sessions.end(session.userId, session.id))) {
      await this.accounts.recordForUser('USER_LOGOUT', session.userId, {
        client,
        entityId: session.id,
      });
    }
  }

  /**
   * Removes a way to sign in, and ends every other session: one that came in through it must not
   * outlive it. Null when the account has no such login or passkey.
   */
  public async removeWayIn(params: { id: string; browser: Browser }): Promise<WayIn | null> {
    const { id: sessionId, userId } = this.requireRecentSession(params.browser);
    const methods = this.methods();
    const offered: LoginProvider[] = [
      ...(methods.google ? (['GOOGLE'] as const) : []),
      ...(methods.email ? (['EMAIL'] as const) : []),
      ...(methods.auth0 ? (['AUTH0'] as const) : []),
    ];
    const from = params.browser.client;
    const { removed, addresses } = await this.db.transaction(async client => {
      // Read before the removal, so that the address that goes is told as well.
      const addresses = await this.accounts.listAddresses(userId, client);
      const removed = await this.accounts.removeWayIn(
        { userId, id: params.id, offered, from },
        client,
      );
      if (removed) {
        await this.sessions.endOthers(userId, sessionId, client);
      }
      return { removed, addresses };
    });
    if (removed) {
      this.announce({ userId, change: 'removed', way: removed, addresses });
    }
    return removed;
  }

  /**
   * The end of a sign-in that proved a login: signs in with it, or adds it to an account. Null for a
   * login nobody used before whose address may not be theirs any more.
   */
  private async finish(params: {
    login: ProvenLogin;
    /** Set when a signed-in person asked to add the login. Only they may finish that. */
    forUserId: string | null;
    returnTo: string;
    browser: Browser;
  }): Promise<SignInOutcome | null> {
    const { login, forUserId, returnTo, browser } = params;
    const way: WayIn = { kind: login.provider, label: login.email ?? '' };
    if (forUserId) {
      if (browser.session?.userId !== forUserId) {
        throw new SignInError('UNAUTHENTICATED');
      }
      if (!(await this.accounts.add(forUserId, login, browser.client))) {
        return null;
      }
      this.announce({ userId: forUserId, change: 'added', way });
      return { kind: 'ADDED', returnTo };
    }
    // In one transaction with the session: a login that is removed meanwhile must not leave one.
    const signedIn = await this.db.transaction(async client => {
      const account = await this.accounts.open(login, browser.client, client);
      return (
        account && {
          account,
          session: await this.startSession(account.userId, login.provider, browser, client),
        }
      );
    });
    if (!signedIn) {
      return null;
    }
    const { account, session } = signedIn;
    if (account.connected) {
      this.announce({ userId: account.userId, change: 'added', way });
    }
    return { kind: 'SIGNED_IN', ...session, returnTo };
  }

  /** Signs the browser in, in the transaction that found out whose account it is. */
  private async startSession(
    userId: string,
    method: SignInMethod,
    browser: Browser,
    client: PoolClient,
  ): Promise<{ secret: string; maxAgeSeconds: number }> {
    const from = browser.client;
    const { id, secret, maxAgeSeconds } = await this.sessions.start(
      { userId, method, from },
      client,
    );
    // Its cookie is about to be replaced, so nobody could end the old one from this browser again.
    if (browser.session) {
      await this.sessions.end(browser.session.userId, browser.session.id, client);
    }
    await this.accounts.recordForUser(
      'USER_LOGIN',
      userId,
      { client: from, entityId: id, details: { method, user_agent: from.userAgent } },
      client,
    );
    return { secret, maxAgeSeconds };
  }

  /** Sends a link that shows whether the address is still theirs. Opening it finishes the sign-in. */
  private async confirmAddress(params: {
    email: string;
    /** The Google account they came with, which the link also adds. */
    google: { subject: string; displayName: string | null } | null;
    userId: string | null;
    returnTo: string;
    from: ClientInfo;
  }): Promise<SignInOutcome> {
    if (!this.email.isConfigured) {
      throw new SignInError('EMAIL_UNCONFIRMED');
    }
    const { email, google, userId, returnTo, from } = params;
    const secret = newSecret();
    await this.sendLink({
      data: {
        email,
        returnTo,
        ...(google ? { google: { ...google, browserHash: hashSecret(secret) } } : {}),
      },
      userId,
      from,
    });
    return { kind: 'CONFIRM_EMAIL', email, secret, maxAgeSeconds: LINK_TTL_MINUTES * 60 };
  }

  private async sendLink(params: {
    data: AuthFlowData['EMAIL'];
    userId: string | null;
    from: ClientInfo;
  }): Promise<void> {
    const { data, userId, from } = params;
    const place = placeOf(from);
    const window = { windowSeconds: 15 * 60 };
    const allowed = await this.rateLimits.allow([
      { action: 'email-links-from', key: place, limit: 20, ...window },
      // Tighter than the last one, so that one place cannot use up what the owner of the address has.
      { action: 'email-links-from-to', key: `${place} ${data.email}`, limit: 5, ...window },
      { action: 'email-links-to', key: data.email, limit: 15, ...window },
    ]);
    if (!allowed) {
      throw new SignInError('RATE_LIMITED');
    }
    const token = await this.flows.start({
      kind: 'EMAIL',
      userId,
      data,
      ttlSeconds: LINK_TTL_MINUTES * 60,
    });
    // In the fragment, which a browser never sends: not to a server, and not as a referrer.
    const fragment = new URLSearchParams({
      token,
      email: data.email,
      ...(userId ? { add: '1' } : {}),
      ...(data.google ? { google: '1' } : {}),
    });
    const link = `${this.env.signIn!.frontendUrl}/sign-in/email#${fragment}`;
    const compose = userId
      ? addEmailAddressEmail
      : data.google
        ? confirmGoogleEmail
        : signInLinkEmail;
    try {
      await this.email.send(compose({ to: data.email, link, minutes: LINK_TTL_MINUTES }));
    } catch (error) {
      throw new SignInError('EMAIL_NOT_SENT', { cause: error });
    }
  }

  /**
   * Tells the person by email, at every address of theirs: whoever got into the account may read one
   * of them. Not awaited: the change is done, whether or not the emails arrive.
   */
  private announce(event: {
    userId: string;
    change: 'added' | 'removed';
    way: WayIn;
    /** When they are not the ones the account has now. */
    addresses?: string[];
  }): void {
    if (!this.email.isConfigured || !this.env.signIn) {
      return;
    }
    const { userId, change, way } = event;
    const notice = {
      change,
      method: METHOD_NAMES[way.kind](way.label),
      accountUrl: `${this.env.signIn.frontendUrl}/account`,
    };
    const logFailure = (error: unknown) =>
      log('error', 'sign-in-change-notice-failed', { change, error: serializeError(error) });
    const send = async () => {
      const addresses = event.addresses ?? (await this.accounts.listAddresses(userId));
      await Promise.all(
        addresses.map(to =>
          this.email.send(signInMethodsChangedEmail({ to, ...notice })).catch(logFailure),
        ),
      );
    };
    void send().catch(logFailure);
  }

  private requireRecentSession({ session }: Browser): UserSession {
    if (!isRecentSignIn(session)) {
      throw new SignInError('REAUTH_REQUIRED');
    }
    return session;
  }
}
