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
    {} as never,
  );
  return { provider, client, db, entityEnsure, adminBusinesses };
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

  it('refuses an owner role the application never grants, before opening the transaction', async () => {
    const { provider, db, entityEnsure } = setup();

    const error = await provider
      .bootstrapNewClient({ ...INPUT, ownerRole: 'demo_viewer' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    expect((error as GraphQLError).message).toBe(
      'The role demo_viewer cannot be granted through the application',
    );
    expect(db.transaction).not.toHaveBeenCalled();
    expect(entityEnsure.ensureFinancialEntity).not.toHaveBeenCalled();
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

/**
 * A tenant created for a workspace request (`workspaceRequestId`). These run the bootstrap to its
 * end, with every write mocked: what matters is who is invited, that no Auth0 user is created for
 * someone who already signed in, and that the request is approved with the tenant or not at all.
 */

const REQUEST_ID = '00000000-0000-0000-0000-00000000aa01';
const REQUESTER = {
  id: REQUEST_ID,
  auth0UserId: 'google-oauth2|asker',
  email: 'asker@example.com',
};

function setupThrough({ request = REQUESTER as typeof REQUESTER | Error } = {}) {
  const client = {
    query: vi.fn(async (text: unknown) => {
      const sql = String(text);
      if (sql.includes('FROM accounter_schema.businesses b')) {
        return { rows: [{ id: 'admin-id', name: 'Example Ltd.' }], rowCount: 1 };
      }
      if (sql.includes('default_tax_category_id IS NOT NULL')) {
        return { rows: [{ id: 'admin-id' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }),
  };
  const db = { transaction: vi.fn(async (run: (c: typeof client) => unknown) => run(client)) };
  const entityEnsure = {
    ensureCountry: vi.fn(async () => undefined),
    ensureFinancialEntity: vi.fn(async (entity: { name: string }) => ({ id: `id-${entity.name}` })),
    ensureBusinessForEntity: vi.fn(async () => undefined),
    ensureTaxCategoryForEntity: vi.fn(async () => undefined),
  };
  const adminContext = { normalizeContext: vi.fn((row: unknown) => row) };
  const businessUsers = { insertBusinessUser: vi.fn(async () => undefined) };
  const adminBusinesses = {
    insertAdminBusiness: vi.fn(async () => undefined),
    updateAdminBusiness: vi.fn(async () => ({})),
  };
  const auth0 = {
    createBlockedUser: vi.fn(async () => ({ userId: 'auth0|placeholder', created: true })),
  };
  const invitations = { insertInvitation: vi.fn(async (_invitation: object) => ({ token: 'token' })) };
  const superAdmin = {
    requireSuperAdmin: vi.fn(async () => ({ userId: 'super-admin', auth0UserId: 'auth0|super' })),
  };
  const workspaceRequests = {
    lockOpenRequest: vi.fn(async (_id: string, _client: unknown) => {
      if (request instanceof Error) {
        throw request;
      }
      return request;
    }),
    markApproved: vi.fn(async (_id: string, _businessId: string, _client: unknown) => undefined),
  };

  const provider = new AdminOnboardingProvider(
    db as never,
    entityEnsure as never,
    adminContext as never,
    businessUsers as never,
    adminBusinesses as never,
    auth0 as never,
    invitations as never,
    superAdmin as never,
    workspaceRequests as never,
  );
  return { provider, client, entityEnsure, auth0, invitations, workspaceRequests };
}

describe('AdminOnboardingProvider.bootstrapNewClient for a workspace request', () => {
  it('invites the login that asked, creates no Auth0 user, and approves the request with the tenant', async () => {
    const { provider, client, auth0, invitations, workspaceRequests } = setupThrough();

    const result = await provider.bootstrapNewClient({
      ...INPUT,
      // As a super-admin might type it: the request holds the address in lower case.
      ownerEmail: ' Asker@Example.com ',
      workspaceRequestId: REQUEST_ID,
    });

    expect(workspaceRequests.lockOpenRequest).toHaveBeenCalledWith(REQUEST_ID, client);
    // The requester signed in to ask, so their login exists: no lookup by email in Auth0, and no
    // blocked placeholder user beside the login they use.
    expect(auth0.createBlockedUser).not.toHaveBeenCalled();
    expect(invitations.insertInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'asker@example.com',
        auth0UserId: 'google-oauth2|asker',
        auth0UserCreated: false,
        roleId: 'business_owner',
        ownerId: result.adminEntityId,
      }),
    );
    expect(workspaceRequests.markApproved).toHaveBeenCalledWith(
      REQUEST_ID,
      result.adminEntityId,
      client,
    );
    // Approved only once the invitation exists.
    expect(workspaceRequests.markApproved.mock.invocationCallOrder[0]).toBeGreaterThan(
      invitations.insertInvitation.mock.invocationCallOrder[0]!,
    );
  });

  it('refuses an owner who is not the requester, before writing anything', async () => {
    const { provider, entityEnsure, invitations, workspaceRequests } = setupThrough();

    const error = await provider
      .bootstrapNewClient({
        ...INPUT,
        ownerEmail: 'someone-else@example.com',
        workspaceRequestId: REQUEST_ID,
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    expect((error as GraphQLError).message).toContain('asker@example.com');
    expect(entityEnsure.ensureFinancialEntity).not.toHaveBeenCalled();
    expect(invitations.insertInvitation).not.toHaveBeenCalled();
    expect(workspaceRequests.markApproved).not.toHaveBeenCalled();
  });

  it('refuses a request that is not open any more, before writing anything', async () => {
    const notOpen = new GraphQLError('This workspace request is not open', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
    const { provider, entityEnsure, workspaceRequests } = setupThrough({ request: notOpen });

    await expect(
      provider.bootstrapNewClient({
        ...INPUT,
        ownerEmail: 'asker@example.com',
        workspaceRequestId: REQUEST_ID,
      }),
    ).rejects.toBe(notOpen);

    expect(entityEnsure.ensureFinancialEntity).not.toHaveBeenCalled();
    expect(workspaceRequests.markApproved).not.toHaveBeenCalled();
  });

  it('without a request, finds or creates the owner in Auth0 as before and touches no request', async () => {
    const { provider, auth0, invitations, workspaceRequests } = setupThrough();

    await provider.bootstrapNewClient(INPUT);

    expect(auth0.createBlockedUser).toHaveBeenCalledWith('owner@example.com');
    expect(invitations.insertInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'owner@example.com',
        auth0UserId: 'auth0|placeholder',
        auth0UserCreated: true,
      }),
    );
    expect(workspaceRequests.lockOpenRequest).not.toHaveBeenCalled();
    expect(workspaceRequests.markApproved).not.toHaveBeenCalled();
  });
});
