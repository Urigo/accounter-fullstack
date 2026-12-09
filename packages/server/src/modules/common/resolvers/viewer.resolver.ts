import type { Injector } from 'graphql-modules';
import { resolveCallerEmail } from '../../auth/helpers/caller-email.helper.js';
import { AcceptInvitationsProvider } from '../../auth/providers/accept-invitations.provider.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { Auth0ManagementProvider } from '../../auth/providers/auth0-management.provider.js';
import {
  PendingInvitationsProvider,
  type PendingInvitation,
} from '../../auth/providers/pending-invitations.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import type { CommonModule } from '../types.js';

async function hasPendingInvitation(injector: Injector, email: string | null): Promise<boolean> {
  if (!email) {
    return false;
  }
  try {
    return await injector.get(AcceptInvitationsProvider).hasPendingInvitationForEmail(email);
  } catch (error) {
    // A hint for the welcome screen; never fail `viewer` (the boot request) over it.
    console.error('Failed to check pending invitations for viewer:', error);
    return false;
  }
}

/**
 * The invitations a caller may claim. Only ever called with an address the identity provider
 * has verified: an unverified one proves nothing about who the caller is, and matching on it
 * would hand a victim's invitation to whoever signed up with their address first.
 */
async function listPendingInvitations(
  injector: Injector,
  verifiedEmail: string,
): Promise<PendingInvitation[]> {
  try {
    return await injector
      .get(PendingInvitationsProvider)
      .getPendingInvitationsByVerifiedEmail(verifiedEmail);
  } catch (error) {
    // Never fail `viewer` (the boot request) over it; the welcome screen falls back to
    // asking for the invitation link.
    console.error('Failed to list pending invitations for viewer:', error);
    return [];
  }
}

async function isSuperAdmin(injector: Injector, auth0UserId: string | undefined): Promise<boolean> {
  if (!auth0UserId) {
    return false;
  }
  try {
    return await injector.get(SuperAdminProvider).isSuperAdmin(auth0UserId);
  } catch (error) {
    // Hides super-admin UI only; the operations themselves check again on the server.
    console.error('Failed to check super-admin status for viewer:', error);
    return false;
  }
}

/**
 * `viewer` is intentionally not `@requiresAuth`: its whole purpose is to describe
 * identities that have no auth context yet (a valid Auth0 login that is not linked
 * to any business). It therefore verifies the JWT itself via `getJwtIdentity()` and
 * returns nothing beyond the caller's own identity and provisioning state.
 */
export const viewerResolvers: CommonModule.Resolvers = {
  Query: {
    viewer: async (_, __, { injector }) => {
      const authProvider = injector.get(AuthContextProvider);

      // A resolvable auth context means the identity is linked to at least one
      // business. This also covers the non-JWT auth types (API key, dev bypass).
      const authContext = await authProvider.getAuthContext();
      if (authContext?.user) {
        return {
          email: authContext.user.email || null,
          emailVerified: authContext.user.emailVerified,
          status: 'ACTIVE',
          // API keys and the gateway identity carry no Auth0 subject, so they are never one.
          isSuperAdmin: await isSuperAdmin(injector, authContext.user.auth0UserId ?? undefined),
          // Already inside a workspace: further invitations are accepted through their link.
          hasPendingInvitation: false,
          pendingInvitations: [],
        };
      }

      // No context: fall back to the raw verified identity. Absent/invalid
      // credentials resolve to null here, and `viewer` stays null.
      const identity = await authProvider.getJwtIdentity();
      if (!identity) {
        return null;
      }

      const { email, emailVerified } = await resolveCallerEmail(
        injector.get(Auth0ManagementProvider),
        identity,
      );

      if (!emailVerified || !email) {
        return {
          email,
          emailVerified,
          status: 'EMAIL_UNVERIFIED',
          // Super-admin operations need a business membership (see `requireSuperAdmin`).
          isSuperAdmin: false,
          // Says only that an invitation exists, so the screen can point at the link.
          hasPendingInvitation: await hasPendingInvitation(injector, email),
          pendingInvitations: [],
        };
      }

      const pendingInvitations = await listPendingInvitations(injector, email);

      return {
        email,
        emailVerified,
        status: 'NO_WORKSPACE',
        isSuperAdmin: false,
        // Asked separately when the list is empty, so a list that failed to load still sends
        // the caller to their invitation link instead of telling them they have none.
        hasPendingInvitation:
          pendingInvitations.length > 0 || (await hasPendingInvitation(injector, email)),
        pendingInvitations,
      };
    },
  },
};
