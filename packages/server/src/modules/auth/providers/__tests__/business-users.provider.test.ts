import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessUsersProvider } from '../business-users.provider.js';

const OWNER_BUSINESS_ID = 'business-123';

function ownerAuthContext() {
  return {
    authType: 'session',
    token: 'owner-token',
    user: {
      userId: 'owner-user-id',
      roleId: 'business_owner',
      email: 'owner@example.com',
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
    email: 'ada@example.com',
    display_name: 'Ada Lovelace',
    role_id: 'accountant',
    created_at: new Date('2030-02-01T00:00:00.000Z'),
  };
  let mockDb: { query: ReturnType<typeof vi.fn>; transaction: ReturnType<typeof vi.fn> };
  let mockAuthProvider: { getAuthContext: ReturnType<typeof vi.fn> };
  let mockAuditProvider: { log: ReturnType<typeof vi.fn> };

  function buildManagementProvider() {
    return new BusinessUsersProvider(
      mockDb as never,
      mockAuthProvider as never,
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
    mockAuditProvider = {
      log: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('names people as their account does, and asks only about the business of the caller', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [row], rowCount: 1 });

    await expect(buildManagementProvider().listBusinessUsers()).resolves.toEqual([
      {
        id: 'user-1',
        email: 'ada@example.com',
        name: 'Ada Lovelace',
        roleId: 'accountant',
        createdAt: new Date('2030-02-01T00:00:00.000Z'),
      },
    ]);
    expect(mockDb.query).toHaveBeenCalledTimes(1);
    expect(mockDb.query.mock.calls[0][1]).toEqual([OWNER_BUSINESS_ID]);
  });

  it('lists someone nothing is known about too', async () => {
    mockDb.query.mockResolvedValueOnce({
      rows: [{ ...row, email: null, display_name: null }],
      rowCount: 1,
    });

    await expect(buildManagementProvider().listBusinessUsers()).resolves.toMatchObject([
      { id: 'user-1', email: '', name: null },
    ]);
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
        return { rows: members };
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
    for (const role of ['king', 'scraper', 'gateway_control_plane', 'demo_viewer']) {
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

  function buildDisplayNameProvider() {
    return new BusinessUsersProvider(mockDb as never, {} as never, {} as never);
  }

  const member = (
    userId: string,
    businessId: string,
    { name = null, email = null }: { name?: string | null; email?: string | null } = {},
  ) => ({ user_id: userId, business_id: businessId, display_name: name, email });

  beforeEach(() => {
    mockDb = { query: vi.fn() };
  });

  it('batches lookups into one query and prefers the name, then the address', async () => {
    mockDb.query.mockResolvedValueOnce({
      rows: [
        member(U1, B1, { name: 'Ada Lovelace', email: 'ada@example.com' }),
        member(U2, B1, { email: 'grace@example.com' }),
      ],
      rowCount: 2,
    });

    const loader = buildDisplayNameProvider().getUserDisplayNamesLoader;
    const names = await Promise.all([
      loader.load({ userId: U1, businessId: B1 }),
      loader.load({ userId: U2, businessId: B1 }),
      loader.load({ userId: U1, businessId: B1 }),
    ]);

    expect(names).toEqual(['Ada Lovelace', 'grace@example.com', 'Ada Lovelace']);
    expect(mockDb.query).toHaveBeenCalledTimes(1);
  });

  it('returns null for a user who is not a member of the given business', async () => {
    mockDb.query.mockResolvedValueOnce({
      // user-1 exists, but only in another business.
      rows: [member(U1, B2, { name: 'Ada Lovelace' })],
      rowCount: 1,
    });

    const loader = buildDisplayNameProvider().getUserDisplayNamesLoader;
    await expect(
      loader.loadMany([
        { userId: U1, businessId: B1 },
        { userId: GONE, businessId: B1 },
      ]),
    ).resolves.toEqual([null, null]);
  });

  it('tells a member with no known name from a non-member, sharing one query with display names', async () => {
    mockDb.query.mockResolvedValueOnce({
      // GONE is no member.
      rows: [member(U1, B1)],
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

describe('BusinessUsersProvider.insertBusinessUser', () => {
  it('refuses a role the application never grants, before the database is reached', async () => {
    const db = { query: vi.fn() };
    const provider = new BusinessUsersProvider(db as never, {} as never, {} as never);

    await expect(
      provider.insertBusinessUser({
        userId: 'user-1',
        ownerId: 'business-1',
        roleId: 'demo_viewer',
      }),
    ).rejects.toMatchObject({
      message: 'The role demo_viewer cannot be granted through the application',
      extensions: { code: 'BAD_USER_INPUT' },
    });
    expect(db.query).not.toHaveBeenCalled();
  });
});
