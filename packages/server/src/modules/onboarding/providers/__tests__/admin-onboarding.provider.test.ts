import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminOnboardingProvider, type BootstrapClientInput } from '../admin-onboarding.provider.js';

/**
 * `AdminBusiness.governmentId` and `registrationDate` are non-null, so a tenant is never created
 * without them. These tests stop the bootstrap right after the admin business is written: what
 * follows (authorities, tax categories, Auth0, the invitation) is not about these two values.
 */

const STOP = new Error('stop after the admin business');

const INPUT: BootstrapClientInput = {
  businessName: 'Example Ltd.',
  governmentId: ' 515555555 ',
  registrationDate: '2024-03-01' as TimelessDateString,
  countryCode: 'ISR',
  ownerEmail: 'owner@example.com',
  ownerRole: 'business_owner',
};

function setup({ existingTenant = false } = {}) {
  const client = {
    query: vi.fn(async (text: unknown) =>
      existingTenant && String(text).includes('FROM accounter_schema.businesses_admin WHERE id')
        ? { rows: [{ id: 'admin-id' }], rowCount: 1 }
        : { rows: [], rowCount: 0 },
    ),
  };
  const db = { transaction: vi.fn(async (run: (c: typeof client) => unknown) => run(client)) };
  const entityEnsure = {
    ensureCountry: vi.fn(async () => undefined),
    ensureFinancialEntity: vi.fn(async (entity: { type: string; ownerId?: string }) => {
      // The first call creates the admin entity itself; the next one starts the authorities.
      if (entity.ownerId) throw STOP;
      return { id: 'admin-id' };
    }),
    ensureBusinessForEntity: vi.fn(async () => undefined),
  };
  const adminBusinesses = {
    insertAdminBusiness: vi.fn(async () => undefined),
    updateAdminBusiness: vi.fn(async () => ({})),
  };
  const superAdmin = { requireSuperAdmin: vi.fn(async () => ({ userId: 'super-admin' })) };

  const provider = new AdminOnboardingProvider(
    db as never,
    entityEnsure as never,
    {} as never,
    {} as never,
    adminBusinesses as never,
    {} as never,
    {} as never,
    superAdmin as never,
  );
  return { provider, client, entityEnsure, adminBusinesses };
}

describe('AdminOnboardingProvider.bootstrapNewClient', () => {
  it('stores the government ID on the business and the registration date on the admin record', async () => {
    const { provider, client, entityEnsure, adminBusinesses } = setup();

    await expect(provider.bootstrapNewClient(INPUT)).rejects.toBe(STOP);

    const [adminId, businessOptions] = entityEnsure.ensureBusinessForEntity.mock
      .calls[0] as unknown as [string, { governmentId?: string; country?: string }];
    expect(businessOptions).toMatchObject({ governmentId: '515555555', country: 'ISR' });
    expect(adminBusinesses.insertAdminBusiness).toHaveBeenCalledWith(adminId, client);
    expect(adminBusinesses.updateAdminBusiness).toHaveBeenCalledWith(
      { id: adminId, registrationDate: '2024-03-01' },
      client,
    );
  });

  it('refuses a blank government ID before writing anything', async () => {
    const { provider, entityEnsure, adminBusinesses } = setup();

    const error = await provider
      .bootstrapNewClient({ ...INPUT, governmentId: '   ' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    expect(entityEnsure.ensureFinancialEntity).not.toHaveBeenCalled();
    expect(adminBusinesses.insertAdminBusiness).not.toHaveBeenCalled();
  });

  it('refuses a dateEstablished that differs from the registration date, before writing anything', async () => {
    const { provider, entityEnsure, adminBusinesses } = setup();

    const error = await provider
      .bootstrapNewClient({ ...INPUT, dateEstablished: '2023-01-01' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    expect((error as GraphQLError).message).toContain('registrationDate');
    expect(entityEnsure.ensureFinancialEntity).not.toHaveBeenCalled();
    expect(adminBusinesses.insertAdminBusiness).not.toHaveBeenCalled();
  });

  it('accepts a dateEstablished equal to the registration date, storing the one date', async () => {
    const { provider, client, adminBusinesses } = setup();

    await expect(
      provider.bootstrapNewClient({ ...INPUT, dateEstablished: '2024-03-01' }),
    ).rejects.toBe(STOP);

    expect(adminBusinesses.updateAdminBusiness).toHaveBeenCalledWith(
      { id: expect.any(String), registrationDate: '2024-03-01' },
      client,
    );
  });

  it('refuses a name that already belongs to a tenant, before writing to it', async () => {
    const { provider, entityEnsure, adminBusinesses } = setup({ existingTenant: true });

    const error = await provider.bootstrapNewClient(INPUT).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    expect((error as GraphQLError).message).toContain('Example Ltd.');
    expect(entityEnsure.ensureFinancialEntity).not.toHaveBeenCalled();
    expect(adminBusinesses.insertAdminBusiness).not.toHaveBeenCalled();
  });
});
