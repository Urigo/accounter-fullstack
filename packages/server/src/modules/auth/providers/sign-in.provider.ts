import { Inject, Injectable, Scope } from 'graphql-modules';
import type { PoolClient } from 'pg';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { placeOf, type ClientInfo } from '../../../auth/client-info.js';
import {
  addEmailAddressEmail,
  authenticatorAppChangedEmail,
  confirmGoogleEmail,
  recoveryCodesCreatedEmail,
  signInLinkEmail,
  signInMethodsChangedEmail,
  type EmailMessage,
} from '../../../auth/emails.js';
import { hashSecret, isSameSecret, newSecret } from '../../../auth/secrets.js';
import { SignInError } from '../../../auth/sign-in-error.js';
import { describeUserAgent } from '../../../auth/user-agent.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { AuthFlowsProvider, type AuthFlowData } from './auth-flows.provider.js';
import { AuthRateLimitsProvider } from './auth-rate-limits.provider.js';
import { EmailProvider } from './email.provider.js';
import { GoogleSignInProvider } from './google-sign-in.provider.js';
import { PasskeysProvider } from './passkeys.provider.js';
import { SecondStepProvider, type SecondStep } from './second-step.provider.js';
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
const SECOND_STEP_TTL_SECONDS = 15 * 60;

/** The browser a request came from. */
export type Browser = {
  client: ClientInfo;
  /** The session its cookie holds, if it is signed in. */
  session: UserSession | null;
};

export type SignInOutcome =
  /** The secret belongs in the session cookie. */
  | { kind: 'SIGNED_IN'; secret: string; maxAgeSeconds: number; returnTo: string }
  /**
   * The account also asks for a second step. The secret belongs in a cookie: it shows that the first
   * one was done in the same browser.
   */
  | { kind: 'SECOND_STEP'; secret: string; maxAgeSeconds: number }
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
  PASSKEY: label => ({ en: `the passkey “${label}”`, he: `מפתח הכניסה “${label}”` }),
};

/** A login that was proven in a browser, and waits there for the second step. */
type WaitingSignIn = { token: string; userId: string; login: ProvenLogin; returnTo: string };

type SignedIn = Extract<SignInOutcome, { kind: 'SIGNED_IN' }>;

/** Signed in with a second step that was set up on the way. The codes cannot be read back later. */
export type SignedInWithCodes = SignedIn & { recoveryCodes: string[] };

/** Undoes what a login did to an account that asks for a second step first. */
class SecondStepNeeded extends Error {
  constructor(readonly userId: string) {
    super('The account asks for a second step');
  }
}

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
    private secondStep: SecondStepProvider,
    private email: EmailProvider,
  ) {}

  /** What the sign-in page can offer. */
  public methods(): Record<'google' | 'email' | 'passkey', boolean> {
    return {
      google: this.google.isConfigured,
      email: this.email.isConfigured,
      passkey: !!this.env.signIn,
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

  /** What the page that asks for the second step has to know. */
  public async getSecondStep(token: string | null): Promise<{
    email: string;
    returnTo: string;
    /** Whether the person has an app whose code finishes it. */
    app: boolean;
    /** Whether they have a passkey, which signs in by itself. With neither, they set one up. */
    passkey: boolean;
  }> {
    const { userId, login, returnTo } = await this.findWaiting(token);
    const steps = await this.secondStep.getSetUp(userId);
    if (!steps.app && !this.secondStep.isRequired) {
      // The person removed their app meanwhile, in another browser. A login is enough again.
      throw new SignInError('STEP_EXPIRED');
    }
    return { email: login.email, returnTo, ...steps };
  }

  /** Finishes a sign-in with a code from the authenticator app, or with a recovery code. */
  public async finishSecondStep(params: {
    /** The secret the browser got when it did the first step. */
    token: string | null;
    code: string;
    browser: Browser;
  }): Promise<SignInOutcome> {
    const { code, browser } = params;
    const waiting = await this.findWaiting(params.token);
    await this.secondStep.countTry(waiting.userId, code);
    return this.finishWaiting(waiting, browser, (userId, client) =>
      this.secondStep.useCode(userId, code, client),
    );
  }

  /** As {@link startAuthenticatorApp}, for a person who cannot sign in before they have one. */
  public async startFirstApp(token: string | null) {
    const { userId, login } = await this.findSetUp(token);
    return this.secondStep.startApp(userId, login.email);
  }

  public async finishWithFirstApp(params: {
    token: string | null;
    app: { token: string; code: string };
    browser: Browser;
  }): Promise<SignedInWithCodes> {
    const { app, browser } = params;
    const waiting = await this.findSetUp(params.token);
    const { userId } = waiting;
    const finished = await this.finishSetUp(waiting, browser, async client => {
      const { recoveryCodes } = await this.saveApp({ userId, ...app, browser }, client);
      return { step: 'AUTHENTICATOR_APP', recoveryCodes };
    });
    this.announceAuthenticatorApp(userId, 'added');
    return finished;
  }

  /** As {@link passkeyRegistrationOptions}, for a person who cannot sign in before they have one. */
  public async firstPasskeyOptions(token: string | null) {
    const { userId } = await this.findSetUp(token);
    return this.passkeys.registrationOptions(userId);
  }

  public async finishWithFirstPasskey(params: {
    token: string | null;
    response: RegistrationResponseJSON;
    browser: Browser;
  }): Promise<SignedInWithCodes> {
    const { response, browser } = params;
    const waiting = await this.findSetUp(params.token);
    const { userId } = waiting;
    // They can give it another name on their account page.
    const { browser: program, system } = describeUserAgent(browser.client.userAgent);
    const name = [program, system].filter(Boolean).join(', ') || 'Passkey';
    const passkey = await this.passkeys.verifyNew({ userId, response, name });
    const finished = await this.finishSetUp(waiting, browser, async client => {
      const event = { client: browser.client, reason: 'set_up_to_sign_in' } as const;
      await this.accounts.addPasskey(passkey, event, client);
      const recoveryCodes = await this.secondStep.createRecoveryCodes(userId, client);
      return { step: 'PASSKEY', recoveryCodes };
    });
    this.announce({ userId, change: 'added', way: { kind: 'PASSKEY', label: name } });
    return finished;
  }

  /** What the person's authenticator app needs. {@link addAuthenticatorApp} finishes it. */
  public async startAuthenticatorApp(browser: Browser) {
    const { userId, email } = this.requireRecentSession(browser);
    return this.secondStep.startApp(userId, email ?? 'Accounter');
  }

  /**
   * From now on, a login alone does not sign in to the account. Ends every other session: one that a
   * login alone had opened must not outlive that. Returns the recovery codes, which cannot be read
   * back later.
   */
  public async addAuthenticatorApp(params: {
    token: string;
    code: string;
    browser: Browser;
  }): Promise<string[]> {
    const session = this.requireRecentSession(params.browser);
    const { userId } = session;
    const { recoveryCodes, isReplacement } = await this.change(session, async client => {
      const saved = await this.saveApp({ userId, ...params }, client);
      await this.sessions.addSecondStep(session.id, 'AUTHENTICATOR_APP', client);
      await this.sessions.endOthers(userId, session.id, client);
      return saved;
    });
    this.announceAuthenticatorApp(userId, isReplacement ? 'replaced' : 'added');
    return recoveryCodes;
  }

  private async saveApp(
    params: { userId: string; token: string; code: string; browser: Browser },
    client: PoolClient,
  ): Promise<{ recoveryCodes: string[]; isReplacement: boolean }> {
    const { userId, token, code, browser } = params;
    const saved = await this.secondStep.addApp({ userId, token, code }, client);
    const event = { client: browser.client, details: { replaced: saved.isReplacement } };
    await this.accounts.recordForUser('AUTHENTICATOR_APP_ADDED', userId, event, client);
    return saved;
  }

  public async removeAuthenticatorApp(browser: Browser): Promise<void> {
    const session = this.requireRecentSession(browser);
    const { userId } = session;
    const removed = await this.change(session, async client => {
      const removed = await this.secondStep.removeApp(userId, client);
      if (removed) {
        const event = { client: browser.client };
        await this.accounts.recordForUser('AUTHENTICATOR_APP_REMOVED', userId, event, client);
      }
      return removed;
    });
    if (removed) {
      this.announceAuthenticatorApp(userId, 'removed');
    }
  }

  /** Returns new recovery codes, which cannot be read back later. The earlier ones stop working. */
  public async createRecoveryCodes(browser: Browser): Promise<string[]> {
    const session = this.requireRecentSession(browser);
    const { userId } = session;
    const codes = await this.change(session, async client => {
      const codes = await this.secondStep.createRecoveryCodes(userId, client);
      const event = { client: browser.client };
      await this.accounts.recordForUser('RECOVERY_CODES_CREATED', userId, event, client);
      return codes;
    });
    this.notify(userId, (to, accountUrl) => recoveryCodesCreatedEmail({ to, accountUrl }));
    return codes;
  }

  public passkeySignInOptions() {
    return this.passkeys.signInOptions();
  }

  public async signInWithPasskey(params: {
    response: AuthenticationResponseJSON;
    returnTo: string;
    /** The secret of a login that waits for its second step in this browser, if there is one. */
    token: string | null;
    browser: Browser;
  }): Promise<SignInOutcome> {
    const { response, returnTo, token, browser } = params;
    const passkey = await this.passkeys.verify(response);
    const { userId } = passkey;
    const flow = token ? await this.flows.find('SECOND_STEP', token) : null;
    if (token && flow?.userId === userId) {
      try {
        // This is that second step, so the login now opens the account too.
        const waiting = { token, userId, ...flow.data };
        const signedIn = await this.finishWaiting(waiting, browser, async (_, client) => {
          await this.accounts.usePasskey(passkey, client);
          return 'PASSKEY';
        });
        // They may have left the page of that login, and want to go somewhere else by now.
        return { ...signedIn, returnTo };
      } catch (error) {
        // The login may have been removed meanwhile. A passkey does not need it.
        if (!(error instanceof SignInError)) {
          throw error;
        }
      }
    }
    const session = await this.db.transaction(async client => {
      await this.accounts.usePasskey(passkey, client);
      return this.startSession({ userId, method: 'PASSKEY', browser }, client);
    });
    return { kind: 'SIGNED_IN', ...session, returnTo };
  }

  public passkeyRegistrationOptions(browser: Browser) {
    return this.passkeys.registrationOptions(this.requireRecentSession(browser).userId);
  }

  public async registerPasskey(params: {
    response: RegistrationResponseJSON;
    name: string;
    browser: Browser;
  }): Promise<void> {
    const { response, name, browser } = params;
    const session = this.requireRecentSession(browser);
    const { userId } = session;
    const passkey = await this.passkeys.verifyNew({ userId, response, name });
    const event = { client: browser.client, reason: 'added_while_signed_in' } as const;
    await this.change(session, client => this.accounts.addPasskey(passkey, event, client));
    this.announce({ userId, change: 'added', way: { kind: 'PASSKEY', label: name } });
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

  /** Signs the person out of every browser but the one with this session. Returns of how many. */
  public endOtherSessions(session: UserSession): Promise<number> {
    const { id, userId } = session;
    return this.change(session, client => this.sessions.endOthers(userId, id, client));
  }

  /**
   * Removes a way to sign in, and ends every other session: one that came in through it must not
   * outlive it. Null when the account has no such login or passkey.
   */
  public async removeWayIn(params: { id: string; browser: Browser }): Promise<WayIn | null> {
    const session = this.requireRecentSession(params.browser);
    const { userId } = session;
    const methods = this.methods();
    const offered: LoginProvider[] = [
      ...(methods.google ? (['GOOGLE'] as const) : []),
      ...(methods.email ? (['EMAIL'] as const) : []),
    ];
    const from = params.browser.client;
    const { removed, addresses } = await this.change(session, async client => {
      // Read before the removal, so that the address that goes is told as well.
      const addresses = await this.accounts.listAddresses(userId, client);
      const removed = await this.accounts.removeWayIn(
        { userId, id: params.id, offered, from },
        client,
      );
      if (removed) {
        await this.secondStep.afterRemoval(userId, client);
        await this.sessions.endOthers(userId, session.id, client);
      }
      return { removed, addresses };
    });
    if (removed) {
      this.announce({ userId, change: 'removed', way: removed, addresses });
    }
    return removed;
  }

  /**
   * Changes how the person gets in, or where they are signed in. The changes of one account wait for
   * each other, and one may have ended the session of the next.
   */
  private change<T>(session: UserSession, run: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.db.transaction(async client => {
      await this.accounts.lock(session.userId, client);
      await this.requireOpen(session, client);
      return run(client);
    });
  }

  private async requireOpen(session: UserSession, client: PoolClient): Promise<void> {
    if (!(await this.sessions.isOpen(session.id, client))) {
      throw new SignInError('UNAUTHENTICATED');
    }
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
    const way: WayIn = { kind: login.provider, label: login.email };
    if (forUserId) {
      const { session } = browser;
      if (session?.userId !== forUserId) {
        throw new SignInError('UNAUTHENTICATED');
      }
      const added = await this.accounts.add(forUserId, login, browser.client, client =>
        this.requireOpen(session, client),
      );
      if (!added) {
        return null;
      }
      this.announce({ userId: forUserId, change: 'added', way });
      return { kind: 'ADDED', returnTo };
    }
    try {
      return await this.signIn({
        login,
        returnTo,
        browser,
        check: async (userId, client) => {
          const { app, passkey } = await this.secondStep.getSetUp(userId, client);
          const { isRequired } = this.secondStep;
          if (app || (passkey && isRequired)) {
            throw new SecondStepNeeded(userId);
          }
          return isRequired ? 'SET_UP_FIRST' : null;
        },
      });
    } catch (error) {
      if (error instanceof SecondStepNeeded) {
        const { userId } = error;
        return this.askForSecondStep({ userId, login, returnTo, browser, isSetUp: true });
      }
      throw error;
    }
  }

  /** Signs in to the account the login opens. Null as in {@link finish}. */
  private async signIn(params: {
    login: ProvenLogin;
    returnTo: string;
    browser: Browser;
    /**
     * Says what was shown besides the login. If it throws, the login changed nothing either. With
     * `SET_UP_FIRST` it did, since what the person sets up belongs to the account, which may be new.
     */
    check: (
      userId: string,
      client: PoolClient,
    ) => Promise<SecondStep | 'PASSKEY' | 'SET_UP_FIRST' | null>;
  }): Promise<SignInOutcome | null> {
    const { login, returnTo, browser, check } = params;
    // In one transaction with the session: a login that is removed meanwhile must not leave one.
    const opened = await this.db.transaction(async client => {
      const account = await this.accounts.open(login, browser.client, client);
      if (!account) {
        return null;
      }
      const { userId } = account;
      const shown = await check(userId, client);
      if (shown === 'SET_UP_FIRST') {
        return { account, session: null };
      }
      const how =
        shown === 'PASSKEY'
          ? { method: shown, secondStep: null }
          : { method: login.provider, secondStep: shown };
      return { account, session: await this.startSession({ userId, ...how, browser }, client) };
    });
    if (!opened) {
      return null;
    }
    const { account, session } = opened;
    if (account.connected) {
      const way: WayIn = { kind: login.provider, label: login.email };
      this.announce({ userId: account.userId, change: 'added', way });
    }
    return session
      ? { kind: 'SIGNED_IN', ...session, returnTo }
      : this.askForSecondStep({
          userId: account.userId,
          login,
          returnTo,
          browser,
          isSetUp: false,
        });
  }

  private async askForSecondStep(params: {
    userId: string;
    login: ProvenLogin;
    returnTo: string;
    browser: Browser;
    /** Whether there is one to ask for. If not, the person sets one up. */
    isSetUp: boolean;
  }): Promise<SignInOutcome> {
    const { userId, login, returnTo, browser, isSetUp } = params;
    const secret = await this.flows.start({
      kind: 'SECOND_STEP',
      userId,
      data: { login, returnTo },
      ttlSeconds: SECOND_STEP_TTL_SECONDS,
    });
    // One that never goes on can mean that somebody else has the login.
    const { ipAddress } = browser.client;
    log('info', 'second-step-asked', { userId, method: login.provider, isSetUp, ipAddress });
    return { kind: 'SECOND_STEP', secret, maxAgeSeconds: SECOND_STEP_TTL_SECONDS };
  }

  /** The sign-in that waits for its second step in the browser with this secret. */
  private async findWaiting(token: string | null): Promise<WaitingSignIn> {
    const flow = token ? await this.flows.find('SECOND_STEP', token) : null;
    if (!token || !flow?.userId) {
      throw new SignInError('STEP_EXPIRED');
    }
    return { token, userId: flow.userId, ...flow.data };
  }

  /** The same, for one that waits because the account has no second step yet. */
  private async findSetUp(token: string | null): Promise<WaitingSignIn> {
    const waiting = await this.findWaiting(token);
    await this.requireNothingSetUp(waiting.userId);
    return waiting;
  }

  /** Whoever has only the login must not add a second step beside the one that keeps them out. */
  private async requireNothingSetUp(userId: string, client?: PoolClient): Promise<void> {
    const { app, passkey } = await this.secondStep.getSetUp(userId, client);
    if (app || passkey) {
      throw new SignInError('STEP_EXPIRED');
    }
  }

  /** Signs in with the login that waits. A refusal undoes all of it, so the person can try again. */
  private async finishWaiting(
    { token, login, returnTo }: WaitingSignIn,
    browser: Browser,
    showStep: (userId: string, client: PoolClient) => Promise<SecondStep | 'PASSKEY'>,
  ): Promise<SignedIn> {
    const outcome = await this.signIn({
      login,
      returnTo,
      browser,
      check: async (userId, client) => {
        const flow = await this.flows.take('SECOND_STEP', token, client);
        if (flow?.userId !== userId) {
          throw new SignInError('STEP_EXPIRED');
        }
        return showStep(userId, client);
      },
    });
    if (outcome?.kind !== 'SIGNED_IN') {
      throw new SignInError('STEP_EXPIRED');
    }
    return outcome;
  }

  /** The same, with the second step that the person is setting up. */
  private async finishSetUp(
    waiting: WaitingSignIn,
    browser: Browser,
    add: (client: PoolClient) => Promise<{ step: SecondStep | 'PASSKEY'; recoveryCodes: string[] }>,
  ): Promise<SignedInWithCodes> {
    let recoveryCodes: string[] = [];
    const signedIn = await this.finishWaiting(waiting, browser, async (userId, client) => {
      // Of two that are set up at once, the later one finds the other.
      await this.accounts.lock(userId, client);
      await this.requireNothingSetUp(userId, client);
      const added = await add(client);
      // One that still counts took a second step that is gone by now, such as on a phone they lost.
      await this.sessions.endOthers(userId, null, client);
      ({ recoveryCodes } = added);
      return added.step;
    });
    return { ...signedIn, recoveryCodes };
  }

  /** Signs the browser in, in the transaction that found out whose account it is. */
  private async startSession(
    params: {
      userId: string;
      method: SignInMethod;
      secondStep?: SecondStep | null;
      browser: Browser;
    },
    client: PoolClient,
  ): Promise<{ secret: string; maxAgeSeconds: number }> {
    const { userId, method, secondStep = null, browser } = params;
    const from = browser.client;
    const { id, secret, maxAgeSeconds } = await this.sessions.start(
      { userId, method, secondStep, from },
      client,
    );
    // Its cookie is about to be replaced, so nobody could end the old one from this browser again.
    if (browser.session) {
      await this.sessions.end(browser.session.userId, browser.session.id, client);
    }
    const details = { method, second_step: secondStep, user_agent: from.userAgent };
    await this.accounts.recordForUser(
      'USER_LOGIN',
      userId,
      { client: from, entityId: id, details },
      client,
    );
    return { secret, maxAgeSeconds };
  }

  /** Sends a link that shows whether the address is still theirs. Opening it finishes the sign-in. */
  private async confirmAddress(params: {
    email: string;
    /** The Google account they came with, which the link also adds. */
    google: { subject: string; displayName: string | null };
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
      data: { email, returnTo, google: { ...google, browserHash: hashSecret(secret) } },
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

  private announce(event: {
    userId: string;
    change: 'added' | 'removed';
    way: WayIn;
    /** When they are not the ones the account has now. */
    addresses?: string[];
  }): void {
    const { userId, change, way, addresses } = event;
    const method = METHOD_NAMES[way.kind](way.label);
    this.notify(
      userId,
      (to, accountUrl) => signInMethodsChangedEmail({ to, change, method, accountUrl }),
      addresses,
    );
  }

  private announceAuthenticatorApp(userId: string, change: 'added' | 'replaced' | 'removed'): void {
    this.notify(userId, (to, accountUrl) =>
      authenticatorAppChangedEmail({ to, change, accountUrl }),
    );
  }

  /**
   * Tells the person by email, at every address of theirs: whoever got into the account may read one
   * of them. Not awaited: the change is done, whether or not the emails arrive.
   */
  private notify(
    userId: string,
    compose: (to: string, accountUrl: string) => EmailMessage,
    addresses?: string[],
  ): void {
    if (!this.email.isConfigured || !this.env.signIn) {
      return;
    }
    const accountUrl = `${this.env.signIn.frontendUrl}/account`;
    const logFailure = (error: unknown) =>
      log('error', 'sign-in-change-notice-failed', { error: serializeError(error) });
    const send = async () => {
      await Promise.all(
        (addresses ?? (await this.accounts.listAddresses(userId))).map(to =>
          this.email.send(compose(to, accountUrl)).catch(logFailure),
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
