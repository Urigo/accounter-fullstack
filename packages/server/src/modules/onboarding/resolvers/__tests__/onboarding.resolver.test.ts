import { describe, expect, it, vi } from 'vitest';
import { AdminTenantsProvider } from '../../providers/admin-tenants.provider.js';
import type { IListAdminTenantsResult } from '../../types.js';
import { onboardingResolvers } from '../onboarding.resolver.js';

type AnyResolver = (parent: unknown, args: unknown, context: unknown, info: unknown) => unknown;

const DAY = 24 * 60 * 60 * 1000;

const TENANT: IListAdminTenantsResult = {
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Example Ltd.',
  country: 'ISR',
  registration_date: null,
  created_at: new Date('2026-01-01T00:00:00Z'),
  member_count: 1,
  pending_invitation_count: 0,
  viewer_is_member: false,
  invitation_id: '00000000-0000-0000-0000-0000000000f1',
  invitation_email: 'owner@example.com',
  invitation_role_id: 'business_owner',
  invitation_created_at: new Date(Date.now() - DAY),
  invitation_expires_at: new Date(Date.now() + DAY),
  invitation_accepted_at: null,
};

const latestInvitation = (tenant: IListAdminTenantsResult) =>
  (onboardingResolvers.AdminTenant!.latestInvitation as AnyResolver)(tenant, {}, {}, {});

describe('AdminTenant.latestInvitation', () => {
  it('is pending until it expires', () => {
    expect(latestInvitation(TENANT)).toMatchObject({
      email: 'owner@example.com',
      roleId: 'business_owner',
      status: 'PENDING',
    });
  });

  it('is expired once past its expiry without being accepted', () => {
    expect(
      latestInvitation({ ...TENANT, invitation_expires_at: new Date(Date.now() - 1000) }),
    ).toMatchObject({ status: 'EXPIRED' });
  });

  it('is accepted once accepted, whatever its expiry', () => {
    expect(
      latestInvitation({
        ...TENANT,
        invitation_accepted_at: new Date(Date.now() - 2 * DAY),
        invitation_expires_at: new Date(Date.now() - DAY),
      }),
    ).toMatchObject({ status: 'ACCEPTED' });
  });

  it('is null for a tenant that was never invited into', () => {
    expect(
      latestInvitation({
        ...TENANT,
        invitation_id: null,
        invitation_email: null,
        invitation_role_id: null,
        invitation_created_at: null,
        invitation_expires_at: null,
      }),
    ).toBeNull();
  });
});

describe('Query.adminTenants', () => {
  it('returns what the provider lists', async () => {
    const listTenants = vi.fn(async () => [TENANT]);
    const injector = {
      get: (token: unknown) => (token === AdminTenantsProvider ? { listTenants } : undefined),
    };

    const result = await (onboardingResolvers.Query!.adminTenants as AnyResolver)(
      {},
      {},
      { injector },
      {},
    );

    expect(result).toEqual([TENANT]);
    expect(listTenants).toHaveBeenCalledOnce();
  });
});
