import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import { isBadTokenError, verifyAuth0Token } from '../../../auth/auth0-token.js';
import { hashSecret, isSameSecret } from '../../../auth/secrets.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import type { RawAuth } from '../../../plugins/auth-plugin.js';
import {
  narrowReadScope,
  readScopeFromMemberships,
  resolveWriteTargetBusinessId,
} from '../../../shared/helpers/auth-scope.js';
import { ENVIRONMENT, RAW_AUTH } from '../../../shared/tokens.js';
import type { AuthContext, BusinessMembership } from '../../../shared/types/auth.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { ALLOWED_API_KEY_ROLES } from '../helpers/api-keys.helper.js';
import type { CallerIdentity } from '../helpers/caller-email.helper.js';
import { AccessTokensProvider, type AccessTokenUse } from './access-tokens.provider.js';
import { McpTokensProvider } from './mcp-tokens.provider.js';
import { UserAccountsProvider } from './user-accounts.provider.js';
import { UserSessionsProvider, type UserSession } from './user-sessions.provider.js';

const { log } = getLogger(import.meta.url);

type QueryableDB = Pick<DBProvider, 'query'>;

/** Whoever signed in to make the request, whether or not they belong to a business. */
type Person = CallerIdentity & {
  memberships: BusinessMembership[];
  /** The browser session, when they signed in here and not with Auth0. */
  session: UserSession | null;
};

function tokenEnded(): GraphQLError {
  // As an HTTP status too: that is how a program learns that it needs another token.
  return new GraphQLError('This access token does not work. It expired or was revoked.', {
    extensions: { code: 'UNAUTHENTICATED', http: { status: 401 } },
  });
}

function tokenReachesNothing(): GraphQLError {
  return new GraphQLError('This access token does not reach any business of its owner.', {
    extensions: { code: 'FORBIDDEN' },
  });
}

export async function handleDevBypassAuth(
  db: QueryableDB,
  userId: string,
): Promise<AuthContext | null> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    return null;
  }

  // Resolve ALL memberships for the user (previously LIMIT 1). The primary
  // membership (most recently updated) still backs the single-business tenant
  // context for now; scope rules are applied in a later step.
  const { rows } = await db.query<{
    user_id: string;
    business_id: string;
    role_id: string;
    auth0_user_id: string | null;
  }>(
    `SELECT bu.user_id, bu.business_id, bu.role_id, ua.auth0_user_id
     FROM accounter_schema.business_users bu
     JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
     WHERE bu.user_id = $1
     ORDER BY bu.updated_at DESC`,
    [normalizedUserId],
  );

  if (!rows.length) {
    return null;
  }

  const primary = rows[0];
  const memberships: BusinessMembership[] = rows.map(row => ({
    businessId: row.business_id,
    roleId: row.role_id,
    userId: row.user_id,
  }));

  return {
    authType: 'devBypass',
    token: normalizedUserId,
    user: {
      userId: primary.user_id,
      auth0UserId: primary.auth0_user_id,
      email: 'dev-user',
      roleId: primary.role_id,
      permissions: [],
      emailVerified: true,
      permissionsVersion: 0,
    },
    tenant: {
      businessId: primary.business_id,
      roleId: primary.role_id,
    },
    memberships,
    // Default read scope is every accessible business; the provider narrows it
    // when a valid X-Business-Scope header is requested.
    activeReadScope: readScopeFromMemberships(memberships),
  };
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AuthContextProvider {
  private readonly accounts: UserAccountsProvider;
  private readonly sessions: UserSessionsProvider;
  private readonly accessTokens: AccessTokensProvider;
  // Each is resolved once per operation, whoever asks and however often: `rawAuth` does not change
  // while it runs, and fields that ask at the same time share one lookup.
  private person: Promise<Person | null> | null = null;
  private context: Promise<AuthContext | null> | null = null;

  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    @Inject(RAW_AUTH) private rawAuth: RawAuth,
    @Inject(DBProvider) private db: DBProvider,
    // Optional: absent when the provider is built directly (tests, scripts).
    @Optional() @Inject(CONTEXT) private requestContext?: GraphQLModules.GlobalContext,
    // The same, and shared between operations because it keeps the keys it verifies with.
    @Optional() @Inject(McpTokensProvider) private mcpTokens?: McpTokensProvider,
  ) {
    // These only wrap the pool. Building them here lets tests and scripts build this from a database.
    this.accounts = new UserAccountsProvider(db);
    this.sessions = new UserSessionsProvider(db);
    this.accessTokens = new AccessTokensProvider(db, this.accounts);
  }

  /**
   * Who signed in to make this request, member of a business or not. Null when nobody did: no
   * credentials, expired ones, or a program with a key or token, even when it acts for a person.
   *
   * Throws `AUTH_UNAVAILABLE` when that could not be found out. That is not an answer: whoever sent
   * the request may well be signed in, and must not be sent to sign in again.
   */
  public async getCallerIdentity(): Promise<CallerIdentity | null> {
    const person = await this.getPerson();
    if (!person) {
      return null;
    }
    const { memberships: _memberships, session: _session, ...identity } = person;
    return identity;
  }

  /** The browser session behind this request; null for every other way to authenticate. */
  public async getSession(): Promise<UserSession | null> {
    return (await this.getPerson())?.session ?? null;
  }

  /**
   * Who the request acts as, and for which businesses. Null for whoever belongs to none, and when
   * {@link getCallerIdentity} is null and there is no other valid credential either. Throws
   * `AUTH_UNAVAILABLE` under the same conditions.
   */
  public getAuthContext(): Promise<AuthContext | null> {
    this.context ??= this.resolveContext();
    return this.context;
  }

  private async resolveContext(): Promise<AuthContext | null> {
    const authenticated = await this.orUnavailable(() => this.authenticate());
    const context = authenticated && this.applyRequestedReadScope(authenticated);

    // Who the operation runs as, for the request log (`requestLogPlugin`). Internal ids only: never
    // the email or the token.
    const state = this.requestContext?.requestLog;
    if (state && context) {
      state.userId = context.user?.userId ?? null;
      state.businessId = context.tenant.businessId || null;
    }
    return context;
  }

  private async authenticate(): Promise<AuthContext | null> {
    const { authType, token } = this.rawAuth;
    if (!authType || !token) {
      return null;
    }
    switch (authType) {
      case 'apiKey':
        return this.resolveApiKeyContext(token);
      case 'devBypass':
        return handleDevBypassAuth(this.db, token);
      case 'gatewayControlPlane':
        return this.resolveGatewayControlPlaneContext(token);
      case 'accessToken':
        return this.resolveTokenContext(await this.accessTokens.find(token));
      case 'mcp':
        return this.resolveTokenContext((await this.mcpTokens?.find(token)) ?? null);
      case 'auth0App':
        return this.resolveAuth0AppContext(token);
      case 'jwt':
      case 'session': {
        const person = await this.getPerson();
        return person && this.toContext(person);
      }
    }
  }

  /** The context of someone who acts for themselves or through a program; null without a business. */
  private toContext(person: Omit<Person, 'session'>): AuthContext | null {
    const { userId, auth0UserId, email, emailVerified, memberships } = person;
    const [primary] = memberships;
    if (!userId || !primary) {
      return null;
    }
    return {
      authType: this.rawAuth.authType,
      token: this.rawAuth.token,
      user: {
        userId,
        auth0UserId,
        email: email ?? '',
        emailVerified,
        roleId: primary.roleId,
        permissions: [],
        permissionsVersion: 0,
      },
      tenant: { businessId: primary.businessId, roleId: primary.roleId },
      memberships,
    };
  }

  /**
   * A program that acts for the person who made its token, or an assistant for the person who
   * connected it. It gets the access they have now, or less, never more.
   */
  private async resolveTokenContext(use: AccessTokenUse | null): Promise<AuthContext> {
    if (!use) {
      throw tokenEnded();
    }
    const { userId, email, access, businessIds } = use;
    const memberships = await this.accounts.listMemberships(userId);
    const context = this.toContext({
      userId,
      auth0UserId: null,
      email,
      emailVerified: email !== null,
      memberships: memberships.filter(
        ({ businessId }) => !businessIds || businessIds.includes(businessId),
      ),
    });
    if (!context) {
      throw tokenReachesNothing();
    }
    return { ...context, readOnly: access === 'READ' };
  }

  /** The same for an assistant that someone connected with Auth0, which knows no lesser access. */
  private async resolveAuth0AppContext(token: string): Promise<AuthContext> {
    const person = await this.resolveAuth0Person(token);
    if (!person) {
      throw tokenEnded();
    }
    const context = this.toContext(person);
    if (!context) {
      throw tokenReachesNothing();
    }
    return context;
  }

  private getPerson(): Promise<Person | null> {
    this.person ??= this.orUnavailable(() => this.resolvePerson());
    return this.person;
  }

  private async resolvePerson(): Promise<Person | null> {
    const { authType, token } = this.rawAuth;
    if (!token) {
      return null;
    }
    switch (authType) {
      case 'jwt':
        return this.resolveAuth0Person(token);
      case 'session':
        return this.resolveSessionPerson(token);
      case 'devBypass': {
        const context = await handleDevBypassAuth(this.db, token);
        return context?.user
          ? {
              userId: context.user.userId,
              auth0UserId: context.user.auth0UserId ?? null,
              email: null,
              emailVerified: false,
              memberships: context.memberships ?? [],
              session: null,
            }
          : null;
      }
      default:
        return null;
    }
  }

  private async resolveSessionPerson(secret: string): Promise<Person | null> {
    const session = await this.sessions.find(secret);
    if (!session) {
      return null;
    }
    const { userId, auth0UserId, email } = session;
    return {
      userId,
      auth0UserId,
      email,
      // An account only ever gets an address that its owner proved to be theirs.
      emailVerified: email !== null,
      memberships: await this.accounts.listMemberships(userId),
      session,
    };
  }

  private async resolveAuth0Person(token: string): Promise<Person | null> {
    if (!this.env.auth0) {
      return null;
    }
    let claims;
    try {
      claims = await verifyAuth0Token(token, this.env.auth0);
    } catch (error) {
      if (!isBadTokenError(error)) {
        throw error;
      }
      // These errors carry the token's claims (`payload`, and again under `cause`), so only the
      // code and message are logged. An expired token is routine and not logged at all.
      if (error.code !== 'ERR_JWT_EXPIRED') {
        log('warn', 'auth0-token-rejected', { code: error.code, reason: error.message });
      }
      return null;
    }
    const auth0UserId = claims.sub;
    if (!auth0UserId) {
      log('warn', 'auth0-token-rejected', { code: 'NO_SUBJECT' });
      return null;
    }
    const email = typeof claims['email'] === 'string' ? claims['email'] : null;
    const emailVerified = claims['email_verified'] === true;
    const identity = { auth0UserId, email, emailVerified, session: null };

    const memberships = await this.accounts.listMembershipsByAuth0Login(auth0UserId);
    if (memberships.length) {
      return { ...identity, userId: memberships[0].userId, memberships };
    }
    // Nobody has used this login here yet, or its account has no workspace. The same verified
    // address leads to the person's account, and connects the login to it.
    const account = await this.accounts.find({
      provider: 'AUTH0',
      subject: auth0UserId,
      email: emailVerified ? email : null,
    });
    return {
      ...identity,
      userId: account?.userId ?? null,
      memberships: account ? await this.accounts.listMemberships(account.userId) : [],
    };
  }

  /** Runs a check of the credentials, and tells a check that failed apart from bad credentials. */
  private async orUnavailable<T>(check: () => Promise<T>): Promise<T> {
    try {
      return await check();
    } catch (error) {
      if (error instanceof GraphQLError) {
        throw error;
      }
      log('error', 'auth-check-failed', {
        authType: this.rawAuth.authType,
        error: serializeError(error),
      });
      throw new GraphQLError('Checking who is signed in failed. Try again in a moment.', {
        extensions: { code: 'AUTH_UNAVAILABLE' },
      });
    }
  }

  /**
   * Resolve the request's read scope and attach it to the context.
   *
   * - Defaults to every business the user belongs to.
   * - When a valid `X-Business-Scope` header is present, narrows to that subset;
   *   rejects it if it requests a business outside the memberships
   *   or if the header was malformed.
   * - API keys are pinned to their single business and ignore the header.
   */
  private applyRequestedReadScope(context: AuthContext): AuthContext {
    const memberships = context.memberships ?? [];
    const defaultScope = readScopeFromMemberships(memberships);

    if (context.authType === 'apiKey') {
      return { ...context, activeReadScope: defaultScope };
    }

    const requested = this.rawAuth.requestedBusinessScope;
    if (!requested || requested.kind === 'absent') {
      return { ...context, activeReadScope: defaultScope };
    }

    if (requested.kind === 'invalid') {
      log('warn', 'business-scope-malformed', {
        errors: requested.errors.map(({ code }) => code),
        userId: context.user?.userId,
      });
      throw new GraphQLError('X-Business-Scope header is malformed', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const narrowed = narrowReadScope(memberships, requested.businessIds);
    if (!narrowed) {
      log('warn', 'business-scope-outside-memberships', {
        requested: requested.businessIds,
        allowed: memberships.map(m => m.businessId),
        userId: context.user?.userId,
      });
      throw new GraphQLError('X-Business-Scope contains businesses outside your membership', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    // Re-point the single write-target / owning business to stay consistent with
    // the narrowed scope. Without this, `tenant.businessId` keeps pointing at the
    // primary membership even when it falls outside the requested scope, so any
    // consumer reading `tenant.businessId` directly would operate on the wrong
    // business. When the primary is still in scope this is a no-op.
    const writeTargetId = resolveWriteTargetBusinessId(context.tenant.businessId, narrowed);
    const targetMembership = writeTargetId
      ? memberships.find(m => m.businessId === writeTargetId)
      : undefined;
    if (!writeTargetId || writeTargetId === context.tenant.businessId) {
      return { ...context, activeReadScope: narrowed };
    }

    const tenant = {
      ...context.tenant,
      businessId: writeTargetId,
      roleId: targetMembership?.roleId ?? context.tenant.roleId,
      businessName: targetMembership?.businessName,
    };

    // The user acts through their membership in the write-target business too. Its role is what
    // authorization checks must see, and its local user id is the one `business_users` holds for
    // that business: one Auth0 subject can map to a different user id per business, and the audit
    // log and invitation foreign keys reference the (user, business) pair.
    const user = context.user
      ? {
          ...context.user,
          userId: targetMembership?.userId ?? context.user.userId,
          roleId: targetMembership?.roleId ?? context.user.roleId,
        }
      : context.user;

    return { ...context, user, tenant, activeReadScope: narrowed };
  }

  private async resolveApiKeyContext(plaintextKey: string): Promise<AuthContext | null> {
    const { rows } = await this.db.query<{
      id: string;
      business_id: string;
      role_id: string;
    }>(
      `SELECT id, business_id, role_id
       FROM accounter_schema.api_keys
       WHERE key_hash = $1
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [hashSecret(plaintextKey)],
    );

    if (!rows.length) {
      return null;
    }

    const apiKey = rows[0];

    if (!ALLOWED_API_KEY_ROLES.includes(apiKey.role_id as (typeof ALLOWED_API_KEY_ROLES)[number])) {
      log('warn', 'api-key-role-not-allowed', { apiKeyId: apiKey.id, roleId: apiKey.role_id });
      return null;
    }

    // Reduce write amplification by touching usage timestamp at most once per hour.
    await this.db.query(
      `UPDATE accounter_schema.api_keys
       SET last_used_at = NOW()
       WHERE id = $1
         AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '1 hour')`,
      [apiKey.id],
    );

    return {
      authType: 'apiKey',
      token: plaintextKey,
      tenant: {
        businessId: apiKey.business_id,
      },
      user: {
        userId: `api-key:${apiKey.id}`,
        auth0UserId: null,
        email: '',
        roleId: apiKey.role_id,
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
      // API keys are pinned to a single business, so the membership set is
      // exactly that one business.
      memberships: [{ businessId: apiKey.business_id, roleId: apiKey.role_id }],
    };
  }

  private resolveGatewayControlPlaneContext(token: string): AuthContext | null {
    const expectedToken = this.env.gatewayControlPlane?.token;
    if (!expectedToken) {
      log('warn', 'gateway-token-not-configured', {
        hint: 'Set GATEWAY_CP_TOKEN to accept requests from the email gateway.',
      });
      return null;
    }
    if (!isSameSecret(token, expectedToken)) {
      return null;
    }
    return {
      authType: 'gatewayControlPlane',
      token,
      user: {
        userId: 'gateway-control-plane',
        auth0UserId: null,
        email: '',
        roleId: 'gateway_control_plane',
        permissions: [],
        emailVerified: false,
        permissionsVersion: 0,
      },
      // Empty businessId: no real tenant context for the control-plane identity.
      // TenantAwareDBClient will fail if called with this context, enforcing that
      // control-plane operations only use the raw DBProvider pool.
      tenant: { businessId: '' },
    };
  }
}
