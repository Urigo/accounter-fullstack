import type { Auth0ManagementProvider } from '../providers/auth0-management.provider.js';

/** A signed-in caller as the verified access token describes them. */
export type CallerIdentity = {
  auth0UserId: string;
  email: string | null;
  emailVerified: boolean;
};

export function normalizeEmail(email: string | null | undefined): string | null {
  return email?.trim().toLowerCase() || null;
}

/**
 * The caller's email and whether it is verified, for an identity linked to no business.
 *
 * Access tokens for a custom API often carry no `email` claim, or carry it without
 * `email_verified`. Unless the token itself says the address is verified, the Auth0 profile
 * is read instead, as `acceptInvitation` does. A failed lookup, or Auth0 management not
 * being configured, keeps what the token said.
 *
 * `viewer` (which lists the caller's pending invitations) and `claimInvitation` (which
 * accepts one of them) both go through this, so the list and the claim always agree on the
 * caller's address.
 */
export async function resolveCallerEmail(
  auth0ManagementProvider: Pick<Auth0ManagementProvider, 'getUserEmailById'>,
  identity: CallerIdentity,
): Promise<{ email: string | null; emailVerified: boolean }> {
  if (identity.email && identity.emailVerified) {
    return { email: identity.email, emailVerified: true };
  }
  try {
    const profile = await auth0ManagementProvider.getUserEmailById(identity.auth0UserId);
    if (profile?.email) {
      return { email: profile.email, emailVerified: profile.emailVerified };
    }
  } catch {
    // Auth0 management not configured or unreachable: fall back to the token's claims.
  }
  return { email: identity.email, emailVerified: identity.emailVerified };
}
