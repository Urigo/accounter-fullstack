import iconv from 'iconv-lite';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { AdminOnboardingProvider } from '../providers/admin-onboarding.provider.js';
import { AdminTenantsProvider } from '../providers/admin-tenants.provider.js';
import { ShaamImportProvider } from '../providers/shaam-import.provider.js';
import type { IListAdminTenantsResult, OnboardingModule } from '../types.js';

async function decodeWindows1255(file: File | Blob): Promise<string> {
  const buffer = Buffer.from(await file.arrayBuffer());
  return iconv.decode(buffer, 'windows-1255');
}

type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED';

function invitationStatus(
  acceptedAt: Date | null,
  expiresAt: Date,
  now = new Date(),
): InvitationStatus {
  if (acceptedAt) {
    return 'ACCEPTED';
  }
  return expiresAt.getTime() > now.getTime() ? 'PENDING' : 'EXPIRED';
}

function latestInvitation(tenant: IListAdminTenantsResult) {
  if (
    !tenant.invitation_id ||
    !tenant.invitation_email ||
    !tenant.invitation_role_id ||
    !tenant.invitation_created_at ||
    !tenant.invitation_expires_at
  ) {
    return null;
  }
  return {
    id: tenant.invitation_id,
    email: tenant.invitation_email,
    roleId: tenant.invitation_role_id,
    status: invitationStatus(tenant.invitation_accepted_at, tenant.invitation_expires_at),
    createdAt: tenant.invitation_created_at,
    expiresAt: tenant.invitation_expires_at,
  };
}

export const onboardingResolvers: OnboardingModule.Resolvers = {
  Query: {
    adminTenants: async (_parent, _args, { injector }) =>
      injector.get(AdminTenantsProvider).listTenants(),
  },

  AdminTenant: {
    id: tenant => tenant.id,
    name: tenant => tenant.name,
    countryCode: tenant => tenant.country,
    registrationDate: tenant => tenant.registration_date,
    createdAt: tenant => tenant.created_at,
    memberCount: tenant => tenant.member_count,
    pendingInvitationCount: tenant => tenant.pending_invitation_count,
    viewerIsMember: tenant => tenant.viewer_is_member,
    latestInvitation: tenant => latestInvitation(tenant),
  },

  Mutation: {
    bootstrapNewClient: async (_parent, { input }, { injector }) => {
      const { business, invitationToken, adminContext } = await injector
        .get(AdminOnboardingProvider)
        .bootstrapNewClient(input);

      return { id: business.id, business, invitationToken, adminContext };
    },

    importShaamFile: async (_parent, { bkmvdata, ini, ownerId }, { injector }) => {
      // Validate owner against the write scope (throws if out of scope)
      await injector.get(ScopeProvider).resolveWriteTarget(ownerId);

      const bkmvdataContent = await decodeWindows1255(bkmvdata as File | Blob);
      const iniContent = ini ? await decodeWindows1255(ini as File | Blob) : null;

      return injector
        .get(ShaamImportProvider)
        .importShaamFile(ownerId, bkmvdataContent, iniContent);
    },
  },
};
