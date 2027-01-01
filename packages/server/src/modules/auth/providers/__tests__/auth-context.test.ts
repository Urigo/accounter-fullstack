import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawAuth } from '../../../../plugins/auth-plugin.js';
import type { Environment } from '../../../../shared/types/index.js';
import type { DBProvider } from '../../../app-providers/db.provider.js';
import { AuthContextProvider, handleDevBypassAuth } from '../auth-context.provider.js';

type MembershipRow = { user_id: string; business_id: string; role_id: string };

const MEMBERSHIPS: MembershipRow[] = [
  { user_id: 'u-1', business_id: 'b-1', role_id: 'business_owner' },
  { user_id: 'u-1', business_id: 'b-2', role_id: 'accountant' },
];

const SESSION = {
  id: 's-1',
  user_id: 'u-1',
  method: 'GOOGLE',
  created_at: new Date(),
  last_seen_at: new Date(),
  expires_at: new Date(Date.now() + 60_000),
  email: 'test@example.com' as string | null,
};

/** A database that knows these rows, and answers every other question with none. */
function databaseWith({
  memberships = [],
  sessions = [SESSION],
}: {
  memberships?: MembershipRow[];
  sessions?: (typeof SESSION)[];
}) {
  const db = {
    query: vi.fn(async (text: string) => ({
      rows: text.includes('user_sessions')
        ? sessions
        : text.includes('business_users')
          ? memberships
          : [],
    })),
  };
  return { ...db, pool: db };
}

function createProvider(options: {
  rawAuth?: Partial<RawAuth>;
  memberships?: MembershipRow[];
  db?: unknown;
}) {
  return new AuthContextProvider(
    {} as Environment,
    { authType: 'session', token: 'secret', ...options.rawAuth } as RawAuth,
    (options.db ?? databaseWith({ memberships: options.memberships })) as DBProvider,
  );
}

/** What was written to the log while `run` ran. */
async function logged(run: () => Promise<unknown>): Promise<string> {
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    await run();
    return stdout.mock.calls.map(([line]) => String(line)).join('');
  } finally {
    stdout.mockRestore();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('without valid credentials', () => {
  it.each([
    ['none', { authType: null, token: null }],
    ['an unknown API key', { authType: 'apiKey', token: 'key' }],
    ['a session that ended', { authType: 'session', token: 'secret' }],
  ] as const)('is nobody: %s', async (_, rawAuth) => {
    const provider = createProvider({ rawAuth, db: databaseWith({ sessions: [] }) });
    expect(await provider.getAuthContext()).toBeNull();
    expect(await provider.getCallerIdentity()).toBeNull();
    expect(await provider.getSession()).toBeNull();
  });
});

describe('a session', () => {
  it('gives the person every business they belong to', async () => {
    const provider = createProvider({ memberships: MEMBERSHIPS });
    expect(await provider.getAuthContext()).toEqual({
      authType: 'session',
      token: 'secret',
      user: {
        userId: 'u-1',
        roleId: 'business_owner',
        email: 'test@example.com',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
      tenant: { businessId: 'b-1', roleId: 'business_owner' },
      memberships: [
        { businessId: 'b-1', roleId: 'business_owner' },
        { businessId: 'b-2', roleId: 'accountant' },
      ],
      activeReadScope: { businessIds: ['b-1', 'b-2'] },
    });
    expect(await provider.getSession()).toMatchObject({ id: 's-1', userId: 'u-1' });
  });

  it('names someone who belongs to no business, without a context to act in', async () => {
    const provider = createProvider({});
    expect(await provider.getAuthContext()).toBeNull();
    expect(await provider.getCallerIdentity()).toEqual({
      userId: 'u-1',
      email: 'test@example.com',
    });
  });

  it('is good for an account without an address too', async () => {
    const provider = createProvider({
      db: databaseWith({ memberships: MEMBERSHIPS, sessions: [{ ...SESSION, email: null }] }),
    });
    expect(await provider.getCallerIdentity()).toEqual({ userId: 'u-1', email: null });
    expect(await provider.getAuthContext()).toMatchObject({
      user: { userId: 'u-1', email: '', emailVerified: false },
    });
  });

  it('is looked up once per operation, however many fields ask', async () => {
    const db = databaseWith({ memberships: MEMBERSHIPS });
    const provider = createProvider({ db });
    await Promise.all([
      provider.getAuthContext(),
      provider.getCallerIdentity(),
      provider.getAuthContext(),
    ]);
    await provider.getSession();
    // The session, and the memberships.
    expect(db.query).toHaveBeenCalledTimes(2);
  });
});

describe('when the credentials cannot be checked', () => {
  const query = vi.fn().mockRejectedValue(new Error('connection refused'));
  const failingDb = { query, pool: { query } };

  it.each([
    ['a session', { authType: 'session', token: 'secret' }],
    ['an API key', { authType: 'apiKey', token: 'key' }],
  ] as const)('says so instead of calling them bad: %s', async (_, rawAuth) => {
    query.mockRejectedValue(new Error('connection refused'));
    const provider = createProvider({ db: failingDb, rawAuth });
    const log = await logged(async () => {
      await expect(provider.getAuthContext()).rejects.toMatchObject({
        extensions: { code: 'AUTH_UNAVAILABLE' },
      });
    });
    // Once, by whoever noticed it first.
    expect(log.match(/auth-check-failed/g)).toHaveLength(1);
  });
});

describe('AuthContextProvider read-scope resolution', () => {
  const makeProvider = (
    memberships: MembershipRow[],
    requestedBusinessScope?: RawAuth['requestedBusinessScope'],
  ) => createProvider({ memberships, rawAuth: { requestedBusinessScope } });

  const membershipRows = [
    { user_id: 'u-1', business_id: 'b-1', role_id: 'owner' },
    { user_id: 'u-1', business_id: 'b-2', role_id: 'accountant' },
  ];

  it('defaults read scope to all memberships when no header is sent', async () => {
    const result = await makeProvider(membershipRows).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-1', 'b-2'] });
  });

  it('narrows read scope to a valid requested subset and re-points the tenant', async () => {
    const result = await makeProvider(membershipRows, {
      kind: 'valid',
      businessIds: ['b-2'],
    }).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-2'] });
    // tenant re-points to the scoped business so consumers reading
    // tenant.businessId directly do not operate on the out-of-scope primary
    expect(result?.tenant.businessId).toBe('b-2');
    expect(result?.tenant.roleId).toBe('accountant');
  });

  it('gives the user the role they have in the scoped business', async () => {
    const rows = [
      { user_id: 'u-1', business_id: 'b-1', role_id: 'accountant' },
      { user_id: 'u-1', business_id: 'b-2', role_id: 'business_owner' },
    ];
    const result = await makeProvider(rows, {
      kind: 'valid',
      businessIds: ['b-2'],
    }).getAuthContext();
    expect(result?.tenant.businessId).toBe('b-2');
    expect(result?.user?.roleId).toBe('business_owner');
  });

  it('keeps the primary role when the tenant is not re-pointed', async () => {
    const rows = [
      { user_id: 'u-1', business_id: 'b-1', role_id: 'business_owner' },
      { user_id: 'u-1', business_id: 'b-2', role_id: 'accountant' },
    ];
    const result = await makeProvider(rows, {
      kind: 'valid',
      businessIds: ['b-1', 'b-2'],
    }).getAuthContext();
    expect(result?.tenant.businessId).toBe('b-1');
    expect(result?.user?.roleId).toBe('business_owner');
  });

  it('keeps the primary tenant when it remains within a multi-business scope', async () => {
    const result = await makeProvider(membershipRows, {
      kind: 'valid',
      businessIds: ['b-2', 'b-1'],
    }).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-2', 'b-1'] });
    // primary (b-1) is still in scope, so the tenant is unchanged
    expect(result?.tenant.businessId).toBe('b-1');
    expect(result?.tenant.roleId).toBe('owner');
  });

  it('re-points to the first scoped business when the primary is outside a multi-business scope', async () => {
    const rows = [
      { user_id: 'u-1', business_id: 'b-1', role_id: 'owner' },
      { user_id: 'u-1', business_id: 'b-2', role_id: 'accountant' },
      { user_id: 'u-1', business_id: 'b-3', role_id: 'business_owner' },
    ];
    const result = await makeProvider(rows, {
      kind: 'valid',
      businessIds: ['b-2', 'b-3'],
    }).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-2', 'b-3'] });
    // primary (b-1) is out of scope → first scoped business becomes the tenant
    expect(result?.tenant.businessId).toBe('b-2');
    expect(result?.tenant.roleId).toBe('accountant');
  });

  describe('for someone who is an employee of one business and keeps the books of another', () => {
    const accountant = { user_id: 'u-1', business_id: 'b-books', role_id: 'accountant' };
    const employee = { user_id: 'u-1', business_id: 'b-employer', role_id: 'employee' };

    it('does not read the employer next to the other one, whichever is the primary', async () => {
      for (const rows of [
        [accountant, employee],
        [employee, accountant],
      ]) {
        const result = await makeProvider(rows).getAuthContext();
        expect(result?.activeReadScope).toEqual({ businessIds: ['b-books'] });
        expect(result?.tenant).toMatchObject({ businessId: 'b-books', roleId: 'accountant' });
        expect(result?.user?.roleId).toBe('accountant');
      }
    });

    it('leaves the employer out when both are asked for', async () => {
      const result = await makeProvider([accountant, employee], {
        kind: 'valid',
        businessIds: ['b-employer', 'b-books'],
      }).getAuthContext();
      expect(result?.activeReadScope).toEqual({ businessIds: ['b-books'] });
      expect(result?.user?.roleId).toBe('accountant');
    });

    it('acts as an employee when only the employer is asked for', async () => {
      const result = await makeProvider([accountant, employee], {
        kind: 'valid',
        businessIds: ['b-employer'],
      }).getAuthContext();
      expect(result?.activeReadScope).toEqual({ businessIds: ['b-employer'] });
      expect(result?.tenant).toMatchObject({ businessId: 'b-employer', roleId: 'employee' });
      expect(result?.user?.roleId).toBe('employee');
    });
  });

  it('reads one employer at a time for someone with two', async () => {
    const result = await makeProvider([
      { user_id: 'u-1', business_id: 'b-1', role_id: 'employee' },
      { user_id: 'u-1', business_id: 'b-2', role_id: 'employee' },
    ]).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-1'] });
    expect(result?.tenant.businessId).toBe('b-1');
  });

  it('rejects a requested scope outside the user memberships', async () => {
    await expect(
      makeProvider(membershipRows, {
        kind: 'valid',
        businessIds: ['b-1', 'b-999'],
      }).getAuthContext(),
    ).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
  });

  it('rejects a malformed scope header', async () => {
    await expect(
      makeProvider(membershipRows, {
        kind: 'invalid',
        errors: [{ code: 'INVALID_UUID', value: 'nope' }],
      }).getAuthContext(),
    ).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
  });

  it('does not expand scope beyond memberships (no super-admin auto-expansion)', async () => {
    const result = await makeProvider([
      { user_id: 'u-1', business_id: 'b-1', role_id: 'owner' },
    ]).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-1'] });
  });

  it('pins API-key scope to its business and ignores the header', async () => {
    const result = await createProvider({
      db: {
        query: vi.fn().mockResolvedValue({
          rows: [{ id: 'k1', business_id: 'biz-1', role_id: 'scraper' }],
        }),
      },
      rawAuth: {
        authType: 'apiKey',
        token: 'key',
        requestedBusinessScope: { kind: 'valid', businessIds: ['biz-2'] },
      },
    }).getAuthContext();

    expect(result?.tenant.businessId).toBe('biz-1');
    expect(result?.activeReadScope).toEqual({ businessIds: ['biz-1'] });
  });
});

describe('handleDevBypassAuth', () => {
  it('returns devBypass auth context when user exists', async () => {
    const db = {
      query: vi.fn().mockResolvedValue({
        rows: [
          {
            user_id: 'user-123',
            business_id: 'biz-456',
            role_id: 'business_owner',
          },
        ],
      }),
    } as unknown as Pick<DBProvider, 'query'>;

    const result = await handleDevBypassAuth(db, 'user-123');

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM accounter_schema.business_users'),
      ['user-123'],
    );
    expect(result).toEqual({
      authType: 'devBypass',
      token: 'user-123',
      user: {
        userId: 'user-123',
        email: 'dev-user',
        roleId: 'business_owner',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
      tenant: {
        businessId: 'biz-456',
        roleId: 'business_owner',
      },
      memberships: [{ businessId: 'biz-456', roleId: 'business_owner' }],
      activeReadScope: { businessIds: ['biz-456'] },
    });
  });

  it('returns null when user is not found', async () => {
    const db = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    } as unknown as Pick<DBProvider, 'query'>;

    const result = await handleDevBypassAuth(db, 'missing-user');

    expect(result).toBeNull();
  });

  it('returns null for an empty/whitespace user id without querying', async () => {
    const db = {
      query: vi.fn(),
    } as unknown as Pick<DBProvider, 'query'>;

    expect(await handleDevBypassAuth(db, '   ')).toBeNull();
    expect(db.query).not.toHaveBeenCalled();
  });

  // dev-bypass now resolves ALL memberships (no LIMIT 1); the primary (most
  // recently updated) membership still backs the single-business tenant context.
  it('resolves all memberships and selects the primary as tenant', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        { user_id: 'user-1', business_id: 'biz-1', role_id: 'business_owner' },
        { user_id: 'user-1', business_id: 'biz-2', role_id: 'accountant' },
      ],
    });
    const db = { query } as unknown as Pick<DBProvider, 'query'>;

    const result = await handleDevBypassAuth(db, 'user-1');

    expect(query).toHaveBeenCalledWith(expect.not.stringContaining('LIMIT 1'), ['user-1']);
    expect(result?.tenant.businessId).toBe('biz-1');
    expect(result?.memberships).toEqual([
      { businessId: 'biz-1', roleId: 'business_owner' },
      { businessId: 'biz-2', roleId: 'accountant' },
    ]);
  });
});
