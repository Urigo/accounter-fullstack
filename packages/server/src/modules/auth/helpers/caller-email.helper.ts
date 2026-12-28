import type { Auth0ManagementProvider } from '../providers/auth0-management.provider.js';
import type { UserAccountsProvider } from '../providers/user-accounts.provider.js';

/** A person who is signed in, member of a business or not. */
export type CallerIdentity = {
  email: string | null;
  emailVerified: boolean;
} & (
  | { userId: string; auth0UserId: string | null }
  /** Someone who signed in with Auth0 and has no account here yet. */
  | { userId: null; auth0UserId: string }
);

export function normalizeEmail(email: string | null | undefined): string | null {
  return email?.trim().toLowerCase() || null;
}

/** Whether Google runs the mailbox. It never gives the address of one to another person. */
export function isGmailAddress(email: string): boolean {
  return /@(gmail|googlemail)\.com$/i.test(email);
}

/**
 * The caller's email and whether it is verified, for an identity linked to no business.
 *
 * Auth0's access tokens for a custom API often carry no `email` claim, or carry it without
 * `email_verified`. Unless the address is known to be verified, the Auth0 profile is read
 * instead, as `acceptInvitation` does. A failed lookup, or Auth0 management not being
 * configured, keeps what the token said.
 */
export async function resolveCallerEmail(
  auth0ManagementProvider: Pick<Auth0ManagementProvider, 'getUserEmailById'>,
  identity: Pick<CallerIdentity, 'auth0UserId' | 'email' | 'emailVerified'>,
): Promise<{ email: string | null; emailVerified: boolean }> {
  const { auth0UserId, email, emailVerified } = identity;
  if (!auth0UserId || (email && emailVerified)) {
    return { email, emailVerified };
  }
  try {
    const profile = await auth0ManagementProvider.getUserEmailById(auth0UserId);
    if (profile?.email) {
      return { email: profile.email, emailVerified: profile.emailVerified };
    }
  } catch {
    // Auth0 management not configured or unreachable: fall back to the token's claims.
  }
  return { email, emailVerified };
}

/**
 * The caller's email, as {@link resolveCallerEmail} finds it, and every address that was shown to be
 * theirs. An invitation to any of them is for this person: someone who signs in with two addresses
 * may be invited at either.
 *
 * `viewer` (which lists the caller's pending invitations) and the mutations that accept one all go
 * through this, so they always agree on who the caller is.
 */
export async function resolveCallerAddresses(
  auth0ManagementProvider: Pick<Auth0ManagementProvider, 'getUserEmailById'>,
  accounts: Pick<UserAccountsProvider, 'listAddresses'>,
  caller: CallerIdentity,
): Promise<{ email: string | null; emailVerified: boolean; addresses: string[] }> {
  const { email, emailVerified } = await resolveCallerEmail(auth0ManagementProvider, caller);
  const own = emailVerified ? normalizeEmail(email) : null;
  const known = caller.userId ? await accounts.listAddresses(caller.userId) : [];
  return { email, emailVerified, addresses: [...new Set([...(own ? [own] : []), ...known])] };
}
