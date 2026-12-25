import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessUsersProvider } from '../business-users.provider.js';

const OWNER_BUSINESS_ID = 'business-123';

function ownerAuthContext() {
  return {
    authType: 'jwt',
    token: 'owner-token',
    user: {
      userId: 'owner-user-id',
      roleId: 'business_owner',
      email: 'owner@example.com',
      auth0UserId: 'auth0|owner-user-id',
      permissions: [],
      emailVerified: true,
      permissionsVersion: 1,
    },
    tenant: {
      businessId: OWNER_BUSINESS_ID,
      roleId: 'business_owner',
    },
  };
}

describe('BusinessUsersProvider.listBusinessUsers', () => {
  const row = {
    user_id: 'user-1',
    auth0_user_id: 'auth0|user-1',
    email: null,
    display_name: null,
    role_id: 'accountant',
    created_at: new Date('2030-02-01T00:00:00.000Z'),
    fallback_email: 'invited-1@example.com',
  };
  let mockDb: { query: ReturnType<typeof vi.fn>; transaction: ReturnType<typeof vi.fn> };
  let mockAuthProvider: { getAuthContext: ReturnType<typeof vi.fn> };
  let mockAuth0Provider: { getUserProfileById: ReturnType<typeof vi.fn> };
  let mockAuditProvider: { log: ReturnType<typeof vi.fn> };

  function buildManagementProvider() {
    return new BusinessUsersProvider(
      mockDb as never,
      mockAuthProvider as never,
      mockAuth0Provider as never,
      mockAuditProvider as never,
    );
  }

  beforeEach(() => {
    mockDb = {
      query: vi.fn(),
      transaction: vi.fn().mockImplementation(async callback => callback(mockDb)),
    };
    mockAuthProvider = {
      getAuthContext: vi.fn().mockResolvedValue(ownerAuthContext()),
    };
    mockAuth0Provider = {
      getUserProfileById: vi.fn().mockResolvedValue(null),
    };
    mockAuditProvider = {
      log: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('enriches users with Auth0 identity and scopes the query to the caller tenant', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [row], rowCount: 1 });
    mockAuth0Provider.getUserProfileById.mockResolvedValueOnce({
      email: 'auth0-1@example.com',
      name: 'Ada Lovelace',
    });

    const provider = buildManagementProvider();
    const result = await provider.listBusinessUsers();

    expect(result).toEqual([
      {
        id: 'user-1',
        email: 'auth0-1@example.com',
        name: 'Ada Lovelace',
        roleId: 'accountant',
        createdAt: new Date('2030-02-01T00:00:00.000Z'),
      },
    ]);

    // The list query must be scoped to the authenticated owner's business id.
    expect(mockDb.query).toHaveBeenCalledTimes(1);
    const [, params] = mockDb.query.mock.calls[0];
    expect(params).toContain(OWNER_BUSINESS_ID);
  });

  it('names people as their account does, without asking Auth0', async () => {
    mockDb.query.mockResolvedValueOnce({
      rows: [{ ...row, email: 'ada@example.com', display_name: 'Ada Lovelace' }],
      rowCount: 1,
    });

    await expect(buildManagementProvider().listBusinessUsers()).resolves.toMatchObject([
      { email: 'ada@example.com', name: 'Ada Lovelace' },
    ]);
    expect(mockAuth0Provider.getUserProfileById).not.toHaveBeenCalled();
  });

  it('falls back to the invitation email for someone who never signed in', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ ...row, auth0_user_id: null }], rowCount: 1 });

    await expect(buildManagementProvider().listBusinessUsers()).resolves.toMatchObject([
      { email: 'invited-1@example.com', name: null },
    ]);
    expect(mockAuth0Provider.getUserProfileById).not.toHaveBeenCalled();
  });

  it('rejects non-owners with FORBIDDEN and never queries the database', async () => {
    mockAuthProvider.getAuthContext.mockResolvedValueOnce({
      ...ownerAuthContext(),
      user: { ...ownerAuthContext().user, roleId: 'accountant' },
      tenant: { businessId: OWNER_BUSINESS_ID, roleId: 'accountant' },
    });

    const provider = buildManagementProvider();
    await expect(provider.listBusinessUsers()).rejects.toSatisfy(
      error => error instanceof Error && (error as any).extensions?.code === 'FORBIDDEN',
    );
    expect(mockDb.query).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated callers with UNAUTHENTICATED', async () => {
    mockAuthProvider.getAuthContext.mockResolvedValueOnce(null);

    const provider = buildManagementProvider();
    await expect(provider.listBusinessUsers()).rejects.toSatisfy(
      error => error instanceof Error && (error as any).extensions?.code === 'UNAUTHENTICATED',
    );
    expect(mockDb.query).not.toHaveBeenCalled();
  });
});

/** `removeBusinessUser` and `changeBusinessUserRole`, over a business with these members. */
describe('BusinessUsersProvider: changing who belongs to the business', () => {
  const MEMBERS = [
    { user_id: 'owner-user-id', role_id: 'business_owner' },
    { user_id: 'user-1', role_id: 'employee' },
  ];

  function setup({ members = MEMBERS, roleId = 'business_owner' } = {}) {
    /** Every statement that changes something, with its parameters. */
    const writes: [string, unknown[]][] = [];
    const db = {
      query: vi.fn(async (text: string, values: unknown[]) => {
        if (text.includes('FOR UPDATE')) {
          return { rows: members };
        }
        if (/^\s*(UPDATE|DELETE)/.test(text)) {
          writes.push([text, values]);
          return { rows: members.filter(({ user_id }) => values.includes(user_id)) };
        }
        return { rows: members.map(member => ({ ...member, auth0_user_id: null })) };
      }),
      transaction: vi.fn(async (run: (client: unknown) => unknown) => run(db)),
    };
    const audit = { log: vi.fn() };
    const context = ownerAuthContext();
    const provider = new BusinessUsersProvider(
      db as never,
      {
        getAuthContext: async () => ({
          ...context,
          user: { ...context.user, roleId },
          tenant: { ...context.tenant, roleId },
        }),
      } as never,
      { getUserProfileById: vi.fn() } as never,
      audit as never,
    );
    return { provider, db, writes, audit };
  }

  const changes: [string, (provider: BusinessUsersProvider, userId: string) => Promise<unknown>][] =
    [
      ['removeBusinessUser', (provider, userId) => provider.removeBusinessUser(userId)],
      [
        'changeBusinessUserRole',
        (provider, userId) => provider.changeBusinessUserRole(userId, 'accountant'),
      ],
    ];

  it.each(changes)('%s is for owners', async (_, change) => {
    const { provider, db } = setup({ roleId: 'accountant' });
    await expect(change(provider, 'user-1')).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    expect(db.query).not.toHaveBeenCalled();
  });

  it.each(changes)('%s refuses an owner who stopped being one meanwhile', async (_, change) => {
    const { provider, writes, audit } = setup({
      members: [{ user_id: 'owner-user-id', role_id: 'employee' }, MEMBERS[1]],
    });
    await expect(change(provider, 'user-1')).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    expect(writes).toEqual([]);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('nobody does either to themself, so a business always keeps an owner', async () => {
    const { provider, db } = setup();
    await expect(provider.removeBusinessUser('owner-user-id')).rejects.toMatchObject({
      extensions: { code: 'CANNOT_REMOVE_SELF' },
    });
    await expect(
      provider.changeBusinessUserRole('owner-user-id', 'employee'),
    ).rejects.toMatchObject({ extensions: { code: 'CANNOT_CHANGE_OWN_ROLE' } });
    expect(db.query).not.toHaveBeenCalled();
  });

  it('removes a member of this business, and records who did', async () => {
    const { provider, writes, audit } = setup();
    await expect(provider.removeBusinessUser('user-1')).resolves.toBe(true);
    expect(writes).toEqual([
      [expect.stringContaining('DELETE FROM'), ['user-1', OWNER_BUSINESS_ID]],
    ]);
    expect(audit.log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'BUSINESS_USER_REMOVED',
        entity: 'BusinessUser',
        entityId: 'user-1',
        ownerId: OWNER_BUSINESS_ID,
        userId: 'owner-user-id',
      }),
      expect.anything(),
    );
  });

  it('changes a role, also the one an open invitation gives, and records both', async () => {
    const { provider, writes, audit } = setup();
    await expect(provider.changeBusinessUserRole('user-1', 'accountant')).resolves.toMatchObject({
      id: 'user-1',
    });
    expect(writes).toEqual([
      [
        expect.stringContaining('UPDATE accounter_schema.business_users'),
        ['accountant', 'user-1', OWNER_BUSINESS_ID],
      ],
      [
        expect.stringContaining('UPDATE accounter_schema.invitations'),
        ['accountant', 'user-1', OWNER_BUSINESS_ID],
      ],
    ]);
    expect(audit.log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'USER_ROLE_CHANGED',
        entityId: 'user-1',
        ownerId: OWNER_BUSINESS_ID,
        userId: 'owner-user-id',
        details: { from: 'employee', to: 'accountant' },
      }),
      expect.anything(),
    );
  });

  it('changes nothing for a role someone already has, or a user of another business', async () => {
    const { provider, writes, audit } = setup();
    await expect(provider.changeBusinessUserRole('user-1', 'employee')).resolves.toMatchObject({
      id: 'user-1',
    });
    await expect(provider.changeBusinessUserRole('stranger', 'employee')).resolves.toBeNull();
    expect(writes).toEqual([]);
    await expect(provider.removeBusinessUser('stranger')).resolves.toBe(false);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('gives only roles that people can have', async () => {
    const { provider, db } = setup();
    for (const role of ['king', 'scraper', 'gateway_control_plane']) {
      await expect(provider.changeBusinessUserRole('user-1', role)).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
    expect(db.query).not.toHaveBeenCalled();
  });
});

const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';
const GONE = '00000000-0000-4000-8000-000000000003';
const B1 = '00000000-0000-4000-8000-0000000000b1';
const B2 = '00000000-0000-4000-8000-0000000000b2';

describe('BusinessUsersProvider.getUserDisplayNamesLoader', () => {
  let mockDb: { query: ReturnType<typeof vi.fn> };
  let mockAuth0Provider: { getUserProfileById: ReturnType<typeof vi.fn> };

  function buildDisplayNameProvider() {
    return new BusinessUsersProvider(
      mockDb as never,
      {} as never,
      mockAuth0Provider as never,
      {} as never,
    );
  }

  function membershipRow(
    userId: string,
    businessId: string,
    auth0UserId: string | null,
    fallbackEmail: string | null = null,
  ) {
    return {
      user_id: userId,
      business_id: businessId,
      auth0_user_id: auth0UserId,
      email: null,
      display_name: null,
      fallback_email: fallbackEmail,
    };
  }

  beforeEach(() => {
    mockDb = { query: vi.fn() };
    mockAuth0Provider = { getUserProfileById: vi.fn().mockResolvedValue(null) };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('batches lookups into one query and prefers the Auth0 name, then email', async () => {
    mockDb.query.mockResolvedValueOnce({
      rows: [
        membershipRow(U1, B1, 'auth0|user-1'),
        membershipRow(U2, B1, 'auth0|user-2'),
      ],
      rowCount: 2,
    });
    mockAuth0Provider.getUserProfileById.mockImplementation(async (auth0UserId: string) =>
      auth0UserId === 'auth0|user-1'
        ? { name: 'Ada Lovelace', email: 'ada@example.com' }
        : { name: null, email: 'grace@example.com' },
    );

    const loader = buildDisplayNameProvider().getUserDisplayNamesLoader;
    const names = await Promise.all([
      loader.load({ userId: U1, businessId: B1 }),
      loader.load({ userId: U2, businessId: B1 }),
      loader.load({ userId: U1, businessId: B1 }),
    ]);

    expect(names).toEqual(['Ada Lovelace', 'grace@example.com', 'Ada Lovelace']);
    expect(mockDb.query).toHaveBeenCalledTimes(1);
  });

  it('falls back to the invitation email when Auth0 has nothing', async () => {
    mockDb.query.mockResolvedValueOnce({
      rows: [
        membershipRow(U1, B1, null, 'invited@example.com'),
        membershipRow(U2, B1, 'auth0|user-2', 'invited-2@example.com'),
      ],
      rowCount: 2,
    });

    const loader = buildDisplayNameProvider().getUserDisplayNamesLoader;
    await expect(
      loader.loadMany([
        { userId: U1, businessId: B1 },
        { userId: U2, businessId: B1 },
      ]),
    ).resolves.toEqual(['invited@example.com', 'invited-2@example.com']);
    // No Auth0 lookup for a membership without an Auth0 identity.
    expect(mockAuth0Provider.getUserProfileById).toHaveBeenCalledTimes(1);
  });

  it('degrades to the invitation email when the Auth0 lookup throws', async () => {
    mockDb.query.mockResolvedValueOnce({
      rows: [membershipRow(U1, B1, 'auth0|user-1', 'invited@example.com')],
      rowCount: 1,
    });
    mockAuth0Provider.getUserProfileById.mockRejectedValueOnce(new Error('Auth0 not configured'));

    await expect(
      buildDisplayNameProvider().getUserDisplayNamesLoader.load({
        userId: U1,
        businessId: B1,
      }),
    ).resolves.toBe('invited@example.com');
  });

  it('returns null for a user who is not a member of the given business', async () => {
    mockDb.query.mockResolvedValueOnce({
      // user-1 exists, but only in another business.
      rows: [membershipRow(U1, B2, 'auth0|user-1')],
      rowCount: 1,
    });
    mockAuth0Provider.getUserProfileById.mockResolvedValue({ name: 'Ada', email: null });

    const loader = buildDisplayNameProvider().getUserDisplayNamesLoader;
    await expect(
      loader.loadMany([
        { userId: U1, businessId: B1 },
        { userId: GONE, businessId: B1 },
      ]),
    ).resolves.toEqual([null, null]);
    expect(mockAuth0Provider.getUserProfileById).not.toHaveBeenCalled();
  });

  it('tells a member with no known name from a non-member, sharing one query with display names', async () => {
    mockDb.query.mockResolvedValueOnce({
      // user-1 is a member of B1 with no Auth0 identity and no invitation; GONE is no member.
      rows: [membershipRow(U1, B1, null)],
      rowCount: 1,
    });

    const provider = buildDisplayNameProvider();
    const [members, names] = await Promise.all([
      provider.getMemberNamesLoader.loadMany([
        { userId: U1, businessId: B1 },
        { userId: GONE, businessId: B1 },
      ]),
      provider.getUserDisplayNamesLoader.loadMany([
        { userId: U1, businessId: B1 },
        { userId: GONE, businessId: B1 },
      ]),
    ]);

    expect(members).toEqual([{ name: null }, null]);
    expect(names).toEqual([null, null]);
    expect(mockDb.query).toHaveBeenCalledTimes(1);
  });

  it('resolves malformed ids to null without querying', async () => {
    await expect(
      buildDisplayNameProvider().getUserDisplayNamesLoader.load({
        userId: 'api-key:abc',
        businessId: B1,
      }),
    ).resolves.toBeNull();
    expect(mockDb.query).not.toHaveBeenCalled();
  });
});
