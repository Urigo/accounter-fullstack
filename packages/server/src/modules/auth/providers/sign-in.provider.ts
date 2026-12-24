import { Inject, Injectable, Scope } from 'graphql-modules';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { auth0AppOf, isBadTokenError, verifyAuth0Token } from '../../../auth/auth0-token.js';
import type { ClientInfo } from '../../../auth/client-info.js';
import {
  addEmailAddressEmail,
  confirmGoogleEmail,
  signInLinkEmail,
  signInMethodsChangedEmail,
} from '../../../auth/emails.js';
import { isSameSecret, newSecret } from '../../../auth/secrets.js';
import { SignInError } from '../../../auth/sign-in-error.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { resolveCallerEmail } from '../helpers/caller-email.helper.js';
import { AuthFlowsProvider, type AuthFlowData } from './auth-flows.provider.js';
import { AuthRateLimitsProvider } from './auth-rate-limits.provider.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';
import { EmailProvider } from './email.provider.js';
import { GoogleSignInProvider } from './google-sign-in.provider.js';
import { PasskeysProvider } from './passkeys.provider.js';
import {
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
  /** Google does not vouch for the address, so a link to confirm it was sent there. */
  | { kind: 'CONFIRM_EMAIL'; email: string };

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
    // Whoever could once read a mailbox may have made a Google account with its address. Unless
    // Google runs the mailbox, the address must not lead to an account, or make one that its owner
    // would later land in.
    const outcome = await this.finish({
      login: {
        provider: 'GOOGLE',
        subject,
        email: profile.vouchesForEmail ? email : null,
        displayName,
      },
      forUserId: flow.userId,
      returnTo,
      browser: params.browser,
    });
    if (outcome) {
      return outcome;
    }
    if (!this.email.isConfigured) {
      throw new SignInError('GOOGLE_EMAIL_UNCONFIRMED');
    }
    await this.sendLink({
      data: { email, returnTo, google: { subject, displayName } },
      userId: flow.userId,
      client: params.browser.client,
    });
    return { kind: 'CONFIRM_EMAIL', email };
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
      client: params.browser.client,
    });
  }

  public async finishEmail(params: {
    token: string;
    /** The address the page showed, so that it cannot have shown another one. */
    email: string;
    browser: Browser;
  }): Promise<SignInOutcome> {
    const flow = await this.flows.take('EMAIL', params.token);
    if (!flow || flow.data.email !== params.email.trim().toLowerCase()) {
      throw new SignInError('LINK_EXPIRED');
    }
    const { email, google, returnTo } = flow.data;
    const login: ProvenLogin = google
      ? { provider: 'GOOGLE', subject: google.subject, email, displayName: google.displayName }
      : { provider: 'EMAIL', subject: email, email };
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
    const { userId } = await this.passkeys.signIn(params.response);
    return this.signIn(userId, 'PASSKEY', params.returnTo, params.browser);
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
    this.announce(userId, 'added', { kind: 'PASSKEY', label: name });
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
      claims = await verifyAuth0Token(params.token, auth0);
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
    const { email, emailVerified } = await resolveCallerEmail(this.auth0Management, {
      auth0UserId,
      email: typeof claims['email'] === 'string' ? claims['email'] : null,
      emailVerified: claims['email_verified'] === true,
    });
    const outcome = await this.finish({
      login: { provider: 'AUTH0', subject: auth0UserId, email: emailVerified ? email : null },
      forUserId: null,
      returnTo: params.returnTo,
      browser: params.browser,
    });
    if (!outcome) {
      throw new SignInError('EMAIL_UNVERIFIED');
    }
    return outcome;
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
    const session = this.requireRecentSession(params.browser);
    const methods = this.methods();
    const removed = await this.accounts.removeWayIn({
      userId: session.userId,
      id: params.id,
      offered: [
        ...(methods.google ? (['GOOGLE'] as const) : []),
        ...(methods.email ? (['EMAIL'] as const) : []),
        ...(methods.auth0 ? (['AUTH0'] as const) : []),
      ],
      client: params.browser.client,
    });
    if (removed) {
      await this.sessions.endOthers(session.userId, session.id);
      this.announce(session.userId, 'removed', removed);
    }
    return removed;
  }

  /**
   * The end of a sign-in that proved a login: signs in with it, or adds it to an account. Null for a
   * login nobody used before whose address is not vouched for.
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
      this.announce(forUserId, 'added', way);
      return { kind: 'ADDED', returnTo };
    }
    const opened = await this.accounts.open(login, browser.client);
    if (!opened) {
      return null;
    }
    if (opened.connected) {
      this.announce(opened.userId, 'added', way);
    }
    return this.signIn(opened.userId, login.provider, returnTo, browser);
  }

  private async signIn(
    userId: string,
    method: SignInMethod,
    returnTo: string,
    browser: Browser,
  ): Promise<SignInOutcome> {
    const { id, secret, maxAgeSeconds } = await this.sessions.start({
      userId,
      method,
      client: browser.client,
    });
    // Its cookie is about to be replaced, so nobody could end the old one from this browser again.
    if (browser.session) {
      await this.sessions.end(browser.session.userId, browser.session.id);
    }
    await this.accounts.recordForUser('USER_LOGIN', userId, {
      client: browser.client,
      entityId: id,
      details: { method, user_agent: browser.client.userAgent },
    });
    return { kind: 'SIGNED_IN', secret, maxAgeSeconds, returnTo };
  }

  private async sendLink(params: {
    data: AuthFlowData['EMAIL'];
    userId: string | null;
    client: ClientInfo;
  }): Promise<void> {
    const { data, userId, client } = params;
    const allowed = await this.rateLimits.allow([
      { action: 'email-link-to', key: data.email, limit: 5, windowSeconds: 15 * 60 },
      {
        action: 'email-link-from',
        key: client.ipAddress ?? 'unknown',
        limit: 20,
        windowSeconds: 15 * 60,
      },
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

  /** Tells the person by email. Not awaited: the change is done, whether or not the email arrives. */
  private announce(userId: string, change: 'added' | 'removed', way: WayIn): void {
    if (!this.email.isConfigured || !this.env.signIn) {
      return;
    }
    const accountUrl = `${this.env.signIn.frontendUrl}/account`;
    void this.accounts
      .get(userId)
      .then(account =>
        account?.email
          ? this.email.send(
              signInMethodsChangedEmail({
                to: account.email,
                change,
                method: METHOD_NAMES[way.kind](way.label),
                accountUrl,
              }),
            )
          : undefined,
      )
      .catch(error =>
        log('error', 'sign-in-change-notice-failed', { userId, error: serializeError(error) }),
      );
  }

  private requireRecentSession({ session }: Browser): UserSession {
    if (!isRecentSignIn(session)) {
      throw new SignInError('REAUTH_REQUIRED');
    }
    return session;
  }
}
