import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import { clientInfoOf } from '../../../auth/client-info.js';
import { hashSecret, isSameSecret } from '../../../auth/secrets.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import type { RawAuth } from '../../../plugins/auth-plugin.js';
import {
  leaveOutEmployers,
  narrowReadScope,
  readScopeFromMemberships,
  resolveWriteTargetBusinessId,
} from '../../../shared/helpers/auth-scope.js';
import { ENVIRONMENT, RAW_AUTH } from '../../../shared/tokens.js';
import type {
  AuthContext,
  AuthorizedReadScope,
  BusinessMembership,
} from '../../../shared/types/auth.js';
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
  /** The browser session. Local dev auth has none. */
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
  }>(
    `SELECT user_id, business_id, role_id
     FROM accounter_schema.business_users
     WHERE user_id = $1
     ORDER BY updated_at DESC`,
    [normalizedUserId],
  );

  if (!rows.length) {
    return null;
  }

  const primary = rows[0];
  const memberships: BusinessMembership[] = rows.map(row => ({
    businessId: row.business_id,
    roleId: row.role_id,
  }));

  return {
    authType: 'devBypass',
    token: normalizedUserId,
    user: {
      userId: primary.user_id,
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
    @Optional()
    @Inject(CONTEXT)
    private requestContext?: GraphQLModules.GlobalContext & { request?: Request },
    // The same, and shared between operations because it keeps the keys it verifies with.
    @Optional() @Inject(McpTokensProvider) private mcpTokens?: McpTokensProvider,
  ) {
    // These only wrap the pool. Building them here lets tests and scripts build this from a database.
    this.accounts = new UserAccountsProvider(db);
    this.sessions = new UserSessionsProvider(env, db);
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
    return person && { userId: person.userId, email: person.email };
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
    const { authType, token, refusedToken } = this.rawAuth;
    if (!authType || !token) {
      if (refusedToken) {
        this.logRefused(refusedToken);
      }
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
      case 'session': {
        const person = await this.getPerson();
        return person && this.toContext(person);
      }
    }
  }

  /** The context of someone who acts for themselves or through a program; null without a business. */
  private toContext({ userId, email, memberships }: Omit<Person, 'session'>): AuthContext | null {
    const [primary] = memberships;
    if (!primary) {
      return null;
    }
    return {
      authType: this.rawAuth.authType,
      token: this.rawAuth.token,
      user: {
        userId,
        email: email ?? '',
        emailVerified: email !== null,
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
      this.logRefused();
      throw tokenEnded();
    }
    const { userId, email, access, businessIds } = use;
    const memberships = await this.accounts.listMemberships(userId);
    const context = this.toContext({
      userId,
      email,
      memberships: memberships.filter(
        ({ businessId }) => !businessIds || businessIds.includes(businessId),
      ),
    });
    if (!context) {
      throw tokenReachesNothing();
    }
    return { ...context, readOnly: access === 'READ' };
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
      case 'session':
        return this.resolveSessionPerson(token);
      case 'devBypass': {
        const context = await handleDevBypassAuth(this.db, token);
        return context?.user
          ? {
              userId: context.user.userId,
              email: null,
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
      this.logRefused();
      return null;
    }
    const { userId, email } = session;
    return { userId, email, memberships: await this.accounts.listMemberships(userId), session };
  }

  /** The record of credentials that open nothing: unknown ones, or ones that ended. */
  private logRefused(
    authType: RawAuth['authType'] | RawAuth['refusedToken'] = this.rawAuth.authType,
  ): void {
    log('info', 'credentials-refused', {
      authType,
      ipAddress: this.ipAddress(),
    });
  }

  private ipAddress(): string | null {
    const request = this.requestContext?.request;
    return request ? clientInfoOf(request, this.requestContext).ipAddress : null;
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
   * - Defaults to every business the user belongs to, and never includes one they are only an
   *   employee of, unless it is the one the request acts in: an employee does not read the books,
   *   and the role that is checked is the one in the business the request acts in.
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
      return this.withReadScope(context, defaultScope);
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
        ipAddress: this.ipAddress(),
      });
      throw new GraphQLError('X-Business-Scope contains businesses outside your membership', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    return this.withReadScope(context, narrowed);
  }

  /**
   * The context reading `scope`, less the businesses the person is only an employee of
   * (`leaveOutEmployers`).
   */
  private withReadScope(context: AuthContext, scope: AuthorizedReadScope): AuthContext {
    const memberships = context.memberships ?? [];
    const activeReadScope = leaveOutEmployers(scope, memberships, context.tenant.businessId);

    // Re-point the single write-target / owning business to stay consistent with
    // the narrowed scope. Without this, `tenant.businessId` keeps pointing at the
    // primary membership even when it falls outside the requested scope, so any
    // consumer reading `tenant.businessId` directly would operate on the wrong
    // business. When the primary is still in scope this is a no-op.
    const writeTargetId = resolveWriteTargetBusinessId(context.tenant.businessId, activeReadScope);
    const targetMembership = writeTargetId
      ? memberships.find(m => m.businessId === writeTargetId)
      : undefined;
    if (!writeTargetId || writeTargetId === context.tenant.businessId) {
      return { ...context, activeReadScope };
    }

    const tenant = {
      ...context.tenant,
      businessId: writeTargetId,
      roleId: targetMembership?.roleId ?? context.tenant.roleId,
      businessName: targetMembership?.businessName,
    };

    // The role the user has in that business is the one authorization checks must see.
    const user = context.user && {
      ...context.user,
      roleId: targetMembership?.roleId ?? context.user.roleId,
    };

    return { ...context, user, tenant, activeReadScope };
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
      this.logRefused();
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
      this.logRefused();
      return null;
    }
    return {
      authType: 'gatewayControlPlane',
      token,
      user: {
        userId: 'gateway-control-plane',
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
