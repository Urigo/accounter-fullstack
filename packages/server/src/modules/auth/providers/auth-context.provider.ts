import { createHash, timingSafeEqual } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose';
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

// Global cache for JWKS functions to prevent re-fetching on every request
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

type QueryableDB = Pick<DBProvider, 'query'>;

type JwtIdentity = {
  auth0UserId: string;
  email: string | null;
  emailVerified: boolean;
};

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
  private cachedContext: AuthContext | null | undefined = undefined;
  private handlingAuth: Promise<AuthContext | null> | null = null;
  private jwtIdentity: Promise<JwtIdentity | null> | null = null;

  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    @Inject(RAW_AUTH) private rawAuth: RawAuth,
    @Inject(DBProvider) private db: DBProvider,
    // Optional: absent when the provider is built directly (tests, scripts).
    @Optional() @Inject(CONTEXT) private requestContext?: GraphQLModules.GlobalContext,
  ) {}

  /**
   * The verified identity behind this request's JWT, or null.
   *
   * Memoized for the operation: the auth directives call this on every guarded
   * field that fails to resolve an auth context, so an unprovisioned user with a
   * multi-field query would otherwise pay for one `jwtVerify` per field. Caching
   * the promise (not the value) also collapses concurrent field resolution into a
   * single verification. Safe because `rawAuth` is fixed for the operation.
   */
  public getJwtIdentity(): Promise<JwtIdentity | null> {
    this.jwtIdentity ??= this.resolveJwtIdentity();
    return this.jwtIdentity;
  }

  private async resolveJwtIdentity(): Promise<JwtIdentity | null> {
    const token = this.rawAuth.token;
    if (this.rawAuth.authType !== 'jwt' || !token) {
      return null;
    }

    try {
      if (!this.env.auth0) {
        return null;
      }

      const domain = this.env.auth0.domain;
      let JWKS = jwksCache.get(domain);

      if (!JWKS) {
        JWKS = createRemoteJWKSet(new URL(`https://${domain}/.well-known/jwks.json`));
        jwksCache.set(domain, JWKS);
      }

      const { payload } = await jwtVerify(token, JWKS, {
        issuer: `https://${domain}/`,
        audience: this.env.auth0.audience,
      });

      const auth0UserId = payload.sub;
      if (!auth0UserId) {
        return null;
      }

      const jwtEmailClaim = payload['email'];
      const jwtEmailVerifiedClaim = payload['email_verified'];

      return {
        auth0UserId,
        email: typeof jwtEmailClaim === 'string' ? jwtEmailClaim : null,
        emailVerified: jwtEmailVerifiedClaim === true,
      };
    } catch {
      return null;
    }
  }

  public async getAuthContext(): Promise<AuthContext | null> {
    if (this.cachedContext !== undefined) {
      return this.cachedContext;
    }

    if (!this.rawAuth.authType) {
      return null;
    }

    if (this.handlingAuth) {
      return this.handlingAuth;
    }

    if (this.rawAuth.authType === 'jwt') {
      this.handlingAuth = this.recordingIdentity(this.handleJwtAuth());
      return this.handlingAuth;
    }

    if (this.rawAuth.authType === 'apiKey') {
      this.handlingAuth = this.recordingIdentity(this.handleApiKeyAuth());
      return this.handlingAuth;
    }

    if (this.rawAuth.authType === 'devBypass') {
      this.handlingAuth = this.recordingIdentity(this.handleDevBypassAuth());
      return this.handlingAuth;
    }

    if (this.rawAuth.authType === 'gatewayControlPlane') {
      this.handlingAuth = this.recordingIdentity(this.handleGatewayControlPlaneAuth());
      return this.handlingAuth;
    }

    return null;
  }

  /**
   * Records who the operation runs as on the request log (`requestLogPlugin`), once auth resolves.
   * Internal IDs only: never the email or the token.
   */
  private recordingIdentity(pending: Promise<AuthContext | null>): Promise<AuthContext | null> {
    return pending.then(context => {
      const state = this.requestContext?.requestLog;
      if (state && context) {
        state.userId = context.user?.userId ?? null;
        state.businessId = context.tenant.businessId || null;
      }
      return context;
    });
  }

  /**
   * Resolve the request's read scope and attach it to the context.
   *
   * - Defaults to every business the user belongs to.
   * - When a valid `X-Business-Scope` header is present, narrows to that subset;
   *   rejects (returns null) if it requests a business outside the memberships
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
      console.warn('AuthContext: rejecting request with malformed X-Business-Scope header', {
        errors: requested.errors,
        userId: context.user?.userId,
      });
      throw new GraphQLError('X-Business-Scope header is malformed', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const narrowed = narrowReadScope(memberships, requested.businessIds);
    if (!narrowed) {
      console.warn('AuthContext: rejecting X-Business-Scope outside of user memberships', {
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

  private async handleDevBypassAuth(): Promise<AuthContext | null> {
    const userId = this.rawAuth.token;
    if (!userId) {
      return null;
    }

    try {
      const context = await handleDevBypassAuth(this.db, userId);
      const scoped = context ? this.applyRequestedReadScope(context) : null;
      this.cachedContext = scoped;
      this.handlingAuth = null;
      return scoped;
    } catch (error) {
      this.handlingAuth = null;
      if (error instanceof GraphQLError) {
        throw error;
      }
      console.error('AuthContext: Failed to process dev bypass auth', error);
      return null;
    }
  }

  private async handleApiKeyAuth(): Promise<AuthContext | null> {
    const token = this.rawAuth.token;
    if (!token) {
      return null;
    }

    try {
      const context = await this.resolveApiKeyContext(token);
      const scoped = context ? this.applyRequestedReadScope(context) : null;
      this.cachedContext = scoped;
      this.handlingAuth = null;
      return scoped;
    } catch (error) {
      this.handlingAuth = null;
      if (error instanceof GraphQLError) {
        throw error;
      }
      console.error('AuthContext: Failed to process API key', error);
      return null;
    }
  }

  private async resolveApiKeyContext(plaintextKey: string): Promise<AuthContext | null> {
    const keyHash = createHash('sha256').update(plaintextKey).digest('hex');

    const { rows } = await this.db.query<{
      id: string;
      business_id: string;
      role_id: string;
    }>(
      `SELECT id, business_id, role_id
       FROM accounter_schema.api_keys
       WHERE key_hash = $1
         AND revoked_at IS NULL`,
      [keyHash],
    );

    if (!rows.length) {
      return null;
    }

    const apiKey = rows[0];

    if (!ALLOWED_API_KEY_ROLES.includes(apiKey.role_id as (typeof ALLOWED_API_KEY_ROLES)[number])) {
      console.warn(`AuthContext: API key has disallowed role '${apiKey.role_id}', rejecting`);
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

  private async handleGatewayControlPlaneAuth(): Promise<AuthContext | null> {
    // Yield to the microtask queue so getAuthContext can assign this.handlingAuth
    // before any early-return path clears it. Without this, the function runs
    // synchronously (no await), clearing this.handlingAuth before the caller's
    // assignment, which then overwrites null with the resolved promise.
    await Promise.resolve();

    const token = this.rawAuth.token;
    if (!token) {
      this.handlingAuth = null;
      this.cachedContext = null;
      return null;
    }

    const expectedToken = this.env.gatewayControlPlane?.token;
    if (!expectedToken) {
      // eslint-disable-next-line no-console
      console.warn(
        'AuthContext: GATEWAY_CP_TOKEN is not configured; rejecting gateway control-plane auth attempt',
      );
      this.handlingAuth = null;
      this.cachedContext = null;
      return null;
    }

    // Timing-safe comparison: hash both values to ensure equal-length buffers
    // and prevent token-length leakage.
    const tokenHash = createHash('sha256').update(token).digest();
    const expectedHash = createHash('sha256').update(expectedToken).digest();
    if (!timingSafeEqual(tokenHash, expectedHash)) {
      this.handlingAuth = null;
      this.cachedContext = null;
      return null;
    }

    const context: AuthContext = {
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

    this.cachedContext = context;
    this.handlingAuth = null;
    return context;
  }

  private async handleJwtAuth(): Promise<AuthContext | null> {
    const token = this.rawAuth.token;
    if (!token) {
      return null;
    }

    try {
      if (!this.env.auth0) {
        throw new Error('Auth0 configuration is missing');
      }

      // 1. Verify JWT signature using Auth0 JWKS
      const domain = this.env.auth0.domain;
      let JWKS = jwksCache.get(domain);

      if (!JWKS) {
        JWKS = createRemoteJWKSet(new URL(`https://${domain}/.well-known/jwks.json`));
        jwksCache.set(domain, JWKS);
      }

      const { payload } = await jwtVerify(token, JWKS, {
        issuer: `https://${domain}/`,
        audience: this.env.auth0.audience,
      });

      // 2. Extract Auth0 user ID
      const auth0UserId = payload.sub;

      if (!auth0UserId) {
        console.error('AuthContext: Missing sub claim in JWT');
        // Share the verdict with getJwtIdentity(): a token with no `sub` is
        // identity-less there too, and re-verifying it would reach the same
        // conclusion at the cost of a second signature check.
        this.jwtIdentity ??= Promise.resolve(null);
        this.handlingAuth = null;
        this.cachedContext = null;
        return null;
      }

      const jwtEmailClaim = payload['email'];
      const jwtEmailVerifiedClaim = payload['email_verified'];
      const jwtEmail = typeof jwtEmailClaim === 'string' ? jwtEmailClaim : null;
      const jwtEmailVerified = jwtEmailVerifiedClaim === true;

      // Hand this verification to getJwtIdentity(). The auth directives call
      // getAuthContext() first and only fall back to getJwtIdentity() when it
      // yields no user, which is exactly the unprovisioned case — without this,
      // every such request would verify the same signature twice.
      this.jwtIdentity ??= Promise.resolve({
        auth0UserId,
        email: jwtEmail,
        emailVerified: jwtEmailVerified,
      });

      // 3. Map to local user and business (with verified-email fallback relinking).
      const userContext = await this.mapAuth0UserToLocal(auth0UserId, jwtEmail, jwtEmailVerified);

      if (!userContext) {
        console.warn(`AuthContext: User not found/linked in local DB: ${auth0UserId}`);
        this.handlingAuth = null;
        this.cachedContext = null;
        return null;
      }

      // 4. Construct AuthContext
      const authContext: AuthContext = {
        authType: 'jwt', // Will be treated as AuthType
        token,
        user: {
          userId: userContext.userId,
          roleId: userContext.roleId,
          email: jwtEmail ?? '',
          auth0UserId,
          permissions: (payload['permissions'] as string[]) ?? [],
          emailVerified: jwtEmailVerified,
          permissionsVersion: 0,
        },
        tenant: {
          businessId: userContext.businessId,
          roleId: userContext.roleId,
        },
        memberships: userContext.memberships,
        accessTokenExpiresAt: payload.exp,
      };
      const scoped = this.applyRequestedReadScope(authContext);
      this.cachedContext = scoped;
      this.handlingAuth = null;
      return scoped;
    } catch (error) {
      this.handlingAuth = null;
      if (error instanceof GraphQLError) {
        throw error;
      }
      if (error instanceof joseErrors.JOSEError) {
        // jose errors carry the token's claims (`payload`, and again under `cause`), so only the
        // code and message are logged. An expired token is routine and isn't logged at all.
        if (!(error instanceof joseErrors.JWTExpired)) {
          console.warn('AuthContext: Rejected JWT', { code: error.code, message: error.message });
        }
        return null;
      }
      console.error('AuthContext: Failed to process authentication token', error);
      return null;
    }
  }

  /**
   * Point a local user (its account and every membership) at a new Auth0 subject.
   *
   * `user_accounts.auth0_user_id` is unique. The only other account that can hold this subject is one
   * left with no membership (removed from every business), since the caller found no membership for
   * it; that account gives the subject up and stays, unlinked, for the records that name it.
   */
  private async relinkAuth0Id(auth0UserId: string, userId: string): Promise<void> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE accounter_schema.user_accounts ua
         SET auth0_user_id = NULL
         WHERE ua.auth0_user_id = $1
           AND ua.id <> $2
           AND NOT EXISTS (
             SELECT 1 FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id
           )`,
        [auth0UserId, userId],
      );
      await client.query(
        `UPDATE accounter_schema.user_accounts SET auth0_user_id = $1 WHERE id = $2`,
        [auth0UserId, userId],
      );
      // Kept in sync until business_users.auth0_user_id is dropped.
      await client.query(
        `UPDATE accounter_schema.business_users
         SET auth0_user_id = $1, updated_at = NOW()
         WHERE user_id = $2`,
        [auth0UserId, userId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => null);
      throw error;
    } finally {
      client.release();
    }
  }

  private async mapAuth0UserToLocal(
    auth0UserId: string,
    email: string | null,
    emailVerified: boolean,
  ): Promise<{
    userId: string;
    businessId: string;
    roleId: string;
    memberships: BusinessMembership[];
  } | null> {
    // Every membership of the subject's account (one account per Auth0 subject).
    const byAuth0Query = `
      SELECT bu.user_id, bu.business_id, bu.role_id
      FROM accounter_schema.user_accounts ua
      JOIN accounter_schema.business_users bu ON bu.user_id = ua.id
      WHERE ua.auth0_user_id = $1
      ORDER BY bu.updated_at DESC
    `;

    // Identify the local user by a verified, accepted invitation email.
    const byVerifiedEmailQuery = `
      SELECT bu.user_id
      FROM accounter_schema.invitations i
      JOIN accounter_schema.business_users bu
        ON bu.user_id = i.user_id
       AND bu.business_id = i.business_id
      WHERE LOWER(i.email) = LOWER($1)
        AND i.accepted_at IS NOT NULL
      ORDER BY i.accepted_at DESC
      LIMIT 1
    `;

    // All memberships for a local user id, after relinking.
    const byUserIdQuery = `
      SELECT bu.user_id, bu.business_id, bu.role_id
      FROM accounter_schema.business_users bu
      WHERE bu.user_id = $1
      ORDER BY bu.updated_at DESC
    `;

    type MembershipRow = { user_id: string; business_id: string; role_id: string };

    const toResult = (rows: MembershipRow[]) => {
      const primary = rows[0];
      const memberships: BusinessMembership[] = rows.map(row => ({
        businessId: row.business_id,
        roleId: row.role_id,
        userId: row.user_id,
      }));
      return {
        userId: primary.user_id,
        businessId: primary.business_id,
        roleId: primary.role_id,
        memberships,
      };
    };

    try {
      const byAuth0Result = await this.db.query<MembershipRow>(byAuth0Query, [auth0UserId]);
      if (byAuth0Result.rowCount && byAuth0Result.rowCount > 0) {
        return toResult(byAuth0Result.rows);
      }

      if (!email || !emailVerified) {
        return null;
      }

      const byEmailResult = await this.db.query<{ user_id: string }>(byVerifiedEmailQuery, [email]);
      if (!byEmailResult.rowCount || byEmailResult.rowCount === 0) {
        return null;
      }

      const userId = byEmailResult.rows[0].user_id;

      // Sync newly authenticated Auth0 subject across all memberships of this local user.
      await this.relinkAuth0Id(auth0UserId, userId);

      const membershipsResult = await this.db.query<MembershipRow>(byUserIdQuery, [userId]);
      if (!membershipsResult.rowCount || membershipsResult.rowCount === 0) {
        return null;
      }

      return toResult(membershipsResult.rows);
    } catch (error) {
      console.error('AuthContext: DB lookup failed', error);
      throw error;
    }
  }
}
