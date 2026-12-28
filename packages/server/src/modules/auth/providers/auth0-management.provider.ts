import { ManagementClient } from 'auth0';
import { Inject, Injectable, Scope } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';

const { log } = getLogger(import.meta.url);

const REGISTERED_BY_ACCOUNTER = 'accounter';

/**
 * What Accounter still asks Auth0 about the people who sign in with it. Without Auth0's settings it
 * knows nobody, and every answer is empty.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class Auth0ManagementProvider {
  private readonly client: ManagementClient | null;

  // Short-lived cache of Auth0 profile lookups. The provider is a Singleton, so
  // this is shared across requests to avoid hammering the Auth0 Management API
  // (and its rate limits) when listing users. The TTL bounds staleness so
  // profile changes in Auth0 still propagate within a few minutes.
  private profileCache = new Map<
    string,
    { profile: { email: string | null; name: string | null }; expiresAt: number }
  >();
  private readonly PROFILE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

  constructor(@Inject(ENVIRONMENT) env: Environment) {
    this.client = env.auth0
      ? new ManagementClient({
          domain: env.auth0.domain,
          clientId: env.auth0.clientId,
          clientSecret: env.auth0.clientSecret,
          audience: env.auth0.managementAudience,
        })
      : null;
  }

  /**
   * Every Auth0 user with this email whose email Auth0 reports as verified: the logins that can
   * prove they own the address. One person may have several (database, Google, ...).
   */
  async getVerifiedUserIdsByEmail(email: string): Promise<string[]> {
    if (!this.client) {
      return [];
    }
    const users = await this.client.users.listUsersByEmail({ email });
    return (users ?? [])
      .filter(user => user.email_verified === true && typeof user.user_id === 'string')
      .map(user => user.user_id as string);
  }

  async getUserEmailById(
    auth0UserId: string,
  ): Promise<{ email: string | null; emailVerified: boolean } | null> {
    if (!this.client) {
      return null;
    }
    try {
      const user = await this.client.users.get(auth0UserId);
      return {
        email: typeof user?.email === 'string' ? user.email : null,
        emailVerified: user?.email_verified === true,
      };
    } catch (error) {
      log('error', 'auth0-user-lookup-failed', { error: serializeError(error) });
      return null;
    }
  }

  /**
   * Fetch the display identity (email + name) for an Auth0 user.
   * Returns null when the lookup fails so callers can degrade gracefully
   * instead of failing the whole request.
   */
  async getUserProfileById(
    auth0UserId: string,
  ): Promise<{ email: string | null; name: string | null } | null> {
    if (!this.client) {
      return null;
    }
    const cached = this.profileCache.get(auth0UserId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.profile;
    }

    try {
      const user = await this.client.users.get(auth0UserId);
      const profile = {
        email: typeof user?.email === 'string' ? user.email : null,
        name: typeof user?.name === 'string' ? user.name : null,
      };
      // Only successful lookups are cached, so transient failures are retried.
      this.profileCache.set(auth0UserId, {
        profile,
        expiresAt: Date.now() + this.PROFILE_CACHE_TTL_MS,
      });
      return profile;
    } catch (error) {
      log('error', 'auth0-user-lookup-failed', { error: serializeError(error) });
      return null;
    }
  }

  /**
   * Invitations used to create a blocked Auth0 user with the invited address, which then kept the
   * owner of the address from signing up with it. This deletes such a user, unless someone has
   * signed in with it.
   */
  async deleteInvitationUser(auth0UserId: string): Promise<void> {
    if (!this.client) {
      return;
    }
    const user = await this.client.users.get(auth0UserId);
    if (isUnusedInvitationUser(user)) {
      await this.client.users.delete(auth0UserId);
    }
  }

  /** The same for whichever users have this address. */
  async deleteInvitationUsersByEmail(email: string): Promise<void> {
    if (!this.client) {
      return;
    }
    const users = await this.client.users.listUsersByEmail({ email });
    for (const user of users ?? []) {
      if (user.user_id && isUnusedInvitationUser(user)) {
        await this.client.users.delete(user.user_id);
      }
    }
  }
}

function isUnusedInvitationUser(user: {
  app_metadata?: Record<string, unknown>;
  logins_count?: unknown;
  last_login?: unknown;
}): boolean {
  return (
    user.app_metadata?.['registered_by'] === REGISTERED_BY_ACCOUNTER &&
    !user.logins_count &&
    !user.last_login
  );
}
