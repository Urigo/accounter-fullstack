import type { Injector } from 'graphql-modules';
import { AcceptInvitationsProvider } from '../../auth/providers/accept-invitations.provider.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  PendingInvitationsProvider,
  type PendingInvitation,
} from '../../auth/providers/pending-invitations.provider.js';
import { SecondStepProvider } from '../../auth/providers/second-step.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import { UserAccountsProvider } from '../../auth/providers/user-accounts.provider.js';
import type { CommonModule } from '../types.js';

async function hasPendingInvitation(injector: Injector, addresses: string[]): Promise<boolean> {
  try {
    return await injector.get(AcceptInvitationsProvider).hasPendingInvitation(addresses);
  } catch (error) {
    // A hint for the welcome screen; never fail `viewer` (the boot request) over it.
    console.error('Failed to check pending invitations for viewer:', error);
    return false;
  }
}

/**
 * The invitations a caller may claim. Only ever called with addresses that were shown to be
 * theirs: another one proves nothing about who the caller is, and matching on it would hand a
 * victim's invitation to whoever signed up with their address first.
 */
async function listPendingInvitations(
  injector: Injector,
  addresses: string[],
): Promise<PendingInvitation[]> {
  try {
    return await injector
      .get(PendingInvitationsProvider)
      .getPendingInvitationsByVerifiedEmails(addresses);
  } catch (error) {
    // Never fail `viewer` (the boot request) over it; the welcome screen falls back to
    // asking for the invitation link.
    console.error('Failed to list pending invitations for viewer:', error);
    return [];
  }
}

async function isSuperAdmin(injector: Injector): Promise<boolean> {
  try {
    return await injector.get(SuperAdminProvider).isSuperAdmin();
  } catch (error) {
    // Hides super-admin UI only; the operations themselves check again on the server.
    console.error('Failed to check super-admin status for viewer:', error);
    return false;
  }
}

async function getSecondStepDue(injector: Injector, userId: string): Promise<Date | null> {
  try {
    return await injector.get(SecondStepProvider).getDueDate(userId);
  } catch (error) {
    // A reminder only. Signing in checks for itself.
    console.error('Failed to check the second step for viewer:', error);
    return null;
  }
}

/**
 * `viewer` is intentionally not `@requiresAuth`: its whole purpose is to describe
 * people who have no auth context yet, because they are signed in and belong to no
 * business. It asks `getCallerIdentity()` for those, and returns nothing beyond the
 * caller's own identity and provisioning state.
 */
export const viewerResolvers: CommonModule.Resolvers = {
  Query: {
    viewer: async (_, __, { injector }) => {
      const authProvider = injector.get(AuthContextProvider);

      // A resolvable auth context means the caller is linked to at least one
      // business. This also covers programs, such as one with an API key.
      const authContext = await authProvider.getAuthContext();
      if (authContext?.user) {
        return {
          email: authContext.user.email || null,
          emailVerified: authContext.user.emailVerified,
          status: 'ACTIVE',
          isSuperAdmin: await isSuperAdmin(injector),
          secondStepDue: await getSecondStepDue(injector, authContext.user.userId),
          // Already inside a workspace: further invitations are accepted through their link.
          hasPendingInvitation: false,
          pendingInvitations: [],
        };
      }

      // No context: fall back to whoever is signed in. Absent/invalid
      // credentials resolve to null here, and `viewer` stays null.
      const identity = await authProvider.getCallerIdentity();
      if (!identity) {
        return null;
      }

      const { userId, email } = identity;
      if (!email) {
        // None of their logins has an address, as when only a passkey is left. Invitations are
        // sent to an address, so there is none to look for.
        return {
          email: null,
          emailVerified: false,
          status: 'EMAIL_UNVERIFIED',
          isSuperAdmin: false,
          secondStepDue: await getSecondStepDue(injector, userId),
          hasPendingInvitation: false,
          pendingInvitations: [],
        };
      }

      const addresses = await injector.get(UserAccountsProvider).listAddresses(userId);
      const pendingInvitations = await listPendingInvitations(injector, addresses);

      return {
        email,
        emailVerified: true,
        status: 'NO_WORKSPACE',
        // Super-admin operations need a business membership (see `requireSuperAdmin`).
        isSuperAdmin: false,
        secondStepDue: await getSecondStepDue(injector, userId),
        // Asked separately when the list is empty, so a list that failed to load still sends
        // the caller to their invitation link instead of telling them they have none.
        hasPendingInvitation:
          pendingInvitations.length > 0 || (await hasPendingInvitation(injector, addresses)),
        pendingInvitations,
      };
    },
  },
};
