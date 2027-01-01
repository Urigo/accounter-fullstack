import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Scope } from 'graphql-modules';
import type { CreateAccessTokenInput, SignInMethodKind } from '../../../__generated__/types.js';
import { clientInfoOf, type ClientInfo } from '../../../auth/client-info.js';
import { SignInError } from '../../../auth/sign-in-error.js';
import { describeUserAgent } from '../../../auth/user-agent.js';
import type { MyAccountProto } from '../types.js';
import { AccessTokensProvider, type AccessTokenAccess } from './access-tokens.provider.js';
import { AuthContextProvider } from './auth-context.provider.js';
import { ConnectedAppsProvider } from './connected-apps.provider.js';
import { SecondStepProvider, type SecondStep } from './second-step.provider.js';
import { SignInProvider, type Browser } from './sign-in.provider.js';
import { UserAccountsProvider, type LoginProvider } from './user-accounts.provider.js';
import {
  isRecentSignIn,
  UserSessionsProvider,
  type UserSession,
} from './user-sessions.provider.js';

const MAX_PASSKEY_NAME_LENGTH = 60;
const DEFAULT_TOKEN_EXPIRY_DAYS = 90;

/** What whoever is signed in can see and change about their own account. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class MyAccountProvider {
  constructor(
    private authContext: AuthContextProvider,
    private accounts: UserAccountsProvider,
    private sessions: UserSessionsProvider,
    private signIn: SignInProvider,
    private secondStep: SecondStepProvider,
    private accessTokens: AccessTokensProvider,
    private connectedApps: ConnectedAppsProvider,
    @Inject(CONTEXT) private context: GraphQLModules.GlobalContext & { request: Request },
  ) {}

  public async get(): Promise<MyAccountProto> {
    const account = await this.accounts.get(await this.requireUserId());
    if (!account) {
      throw new SignInError('UNAUTHENTICATED');
    }
    return { userId: account.id, email: account.email, name: account.display_name };
  }

  public async listSignInMethods({ userId }: MyAccountProto) {
    const [logins, passkeys] = await Promise.all([
      this.accounts.listLogins(userId),
      this.accounts.listPasskeys(userId),
    ]);
    return [
      ...logins.map(login => ({
        id: login.id,
        kind: login.provider as LoginProvider,
        label: login.email,
        addedAt: login.created_at,
        lastUsedAt: login.last_used_at,
      })),
      ...passkeys.map(passkey => ({
        id: passkey.id,
        kind: 'PASSKEY' as const,
        label: passkey.name,
        addedAt: passkey.created_at,
        lastUsedAt: passkey.last_used_at,
      })),
    ].sort((a, b) => a.addedAt.getTime() - b.addedAt.getTime());
  }

  public get secondStepRequiredFrom(): Date | null {
    return this.secondStep.requiredFrom;
  }

  public getAuthenticatorApp({ userId }: MyAccountProto) {
    return this.secondStep.getApp(userId);
  }

  public countRecoveryCodes({ userId }: MyAccountProto): Promise<number> {
    return this.secondStep.countRecoveryCodes(userId);
  }

  public async listSessions({ userId }: MyAccountProto) {
    const [current, sessions] = await Promise.all([
      this.authContext.getSession(),
      this.sessions.listOpen(userId),
    ]);
    return sessions.map(session => ({
      id: session.id,
      method: session.method as SignInMethodKind,
      ...describeUserAgent(session.user_agent),
      ipAddress: session.ip_address,
      signedInAt: session.created_at,
      lastSeenAt: session.last_seen_at,
      expiresAt: session.expires_at,
      isCurrent: session.id === current?.id,
    }));
  }

  public async listRecentSignIns({ userId }: MyAccountProto) {
    const signIns = await this.accounts.listSignIns(userId);
    return signIns.map(signIn => ({
      id: signIn.id,
      method: signIn.method as SignInMethodKind,
      secondStep: signIn.second_step as SecondStep | null,
      ...describeUserAgent(signIn.user_agent),
      ipAddress: signIn.ip_address,
      signedInAt: signIn.created_at,
    }));
  }

  public async listAccessTokens({ userId }: MyAccountProto) {
    const tokens = await this.accessTokens.list(userId);
    return tokens.map(token => ({
      id: token.id,
      name: token.name,
      hint: token.token_hint,
      access: token.access as AccessTokenAccess,
      businessIds: token.business_ids,
      createdAt: token.created_at,
      expiresAt: token.expires_at,
      lastUsedAt: token.last_used_at,
    }));
  }

  public listConnectedApps({ userId }: MyAccountProto) {
    return this.connectedApps.list(userId);
  }

  public async removeSignInMethod(id: string): Promise<void> {
    await this.signIn.removeWayIn({ id, browser: await this.browser() });
  }

  public async removeAuthenticatorApp(): Promise<void> {
    await this.signIn.removeAuthenticatorApp(await this.browser());
  }

  /** Returns the codes, which cannot be read back later. */
  public async createRecoveryCodes(): Promise<string[]> {
    return this.signIn.createRecoveryCodes(await this.browser());
  }

  public async renamePasskey(id: string, name: string): Promise<void> {
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > MAX_PASSKEY_NAME_LENGTH) {
      throw new GraphQLError(
        `The name of a passkey must have 1 to ${MAX_PASSKEY_NAME_LENGTH} characters`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    }
    await this.accounts.renamePasskey(await this.requireUserId(), id, trimmedName);
  }

  public async endSession(id: string): Promise<void> {
    const userId = await this.requireUserId();
    if (await this.sessions.end(userId, id)) {
      await this.recordEndedSessions(userId, 1);
    }
  }

  public async endOtherSessions(): Promise<void> {
    const userId = await this.requireUserId();
    const current = await this.authContext.getSession();
    const ended = current
      ? await this.signIn.endOtherSessions(current)
      : await this.sessions.endOthers(userId, null);
    if (ended) {
      await this.recordEndedSessions(userId, ended);
    }
  }

  /** Returns the token, which cannot be read back later. */
  public async createAccessToken(input: CreateAccessTokenInput): Promise<string> {
    // It works for longer than a session, so a session someone left open must not be enough.
    const { userId } = await this.requireRecentSignIn();
    const context = await this.authContext.getAuthContext();
    return this.accessTokens.create({
      userId,
      name: input.name,
      access: input.access ?? 'READ',
      businessIds: input.businessIds ?? null,
      ownBusinessIds: context?.memberships?.map(({ businessId }) => businessId) ?? [],
      expiresInDays: input.expiresInDays ?? DEFAULT_TOKEN_EXPIRY_DAYS,
      client: this.client(),
    });
  }

  public async revokeAccessToken(id: string): Promise<void> {
    await this.accessTokens.revoke(await this.requireUserId(), id, this.client());
  }

  public async disconnectApp(id: string): Promise<void> {
    await this.connectedApps.disconnect(await this.requireUserId(), id, this.client());
  }

  private async requireUserId(): Promise<string> {
    const caller = await this.authContext.getCallerIdentity();
    if (!caller) {
      throw new SignInError('REAUTH_REQUIRED');
    }
    return caller.userId;
  }

  private async requireRecentSignIn(): Promise<UserSession> {
    const session = await this.authContext.getSession();
    if (!isRecentSignIn(session)) {
      throw new SignInError('REAUTH_REQUIRED');
    }
    return session;
  }

  private async browser(): Promise<Browser> {
    return { client: this.client(), session: await this.authContext.getSession() };
  }

  private recordEndedSessions(userId: string, count: number): Promise<void> {
    return this.accounts.recordForUser('USER_SESSIONS_ENDED', userId, {
      client: this.client(),
      details: { count },
    });
  }

  private client(): ClientInfo {
    return clientInfoOf(this.context.request, this.context);
  }
}
