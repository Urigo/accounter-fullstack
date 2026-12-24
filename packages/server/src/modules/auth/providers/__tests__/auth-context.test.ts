import { errors, jwtVerify } from 'jose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawAuth } from '../../../../plugins/auth-plugin.js';
import type { Environment } from '../../../../shared/types/index.js';
import type { DBProvider } from '../../../app-providers/db.provider.js';
import { AuthContextProvider, handleDevBypassAuth } from '../auth-context.provider.js';

vi.mock('jose', async importOriginal => ({
  // The real error classes: the provider tells them apart with `instanceof`.
  errors: (await importOriginal<typeof import('jose')>()).errors,
  createRemoteJWKSet: vi.fn(() => ({})),
  jwtVerify: vi.fn(),
}));

type MembershipRow = { user_id: string; business_id: string; role_id: string };

const MEMBERSHIPS: MembershipRow[] = [
  { user_id: 'u-1', business_id: 'b-1', role_id: 'business_owner' },
  { user_id: 'u-1', business_id: 'b-2', role_id: 'accountant' },
];

const claims = (payload: Record<string, unknown>) =>
  vi.mocked(jwtVerify).mockResolvedValue({ payload } as never);

/** A database that knows these memberships, and answers every other question with no rows. */
function databaseWith(memberships: MembershipRow[]) {
  const client = { query: vi.fn().mockResolvedValue({ rows: [] }), release: vi.fn() };
  return {
    query: vi.fn(async (text: string) => ({
      rows: text.includes('business_users') ? memberships : [],
    })),
    pool: client,
    transaction: vi.fn(async (run: (db: typeof client) => unknown) => run(client)),
  };
}

function createProvider(options: {
  rawAuth?: Partial<RawAuth>;
  memberships?: MembershipRow[];
  db?: unknown;
  env?: Partial<Environment>;
}) {
  return new AuthContextProvider(
    (options.env ?? { auth0: { domain: 'test.auth0.com', audience: 'aud' } }) as Environment,
    { authType: 'jwt', token: 'valid-token', ...options.rawAuth } as RawAuth,
    (options.db ?? databaseWith(options.memberships ?? [])) as DBProvider,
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
  claims({ sub: 'auth0|123', email: 'test@example.com', email_verified: true });
});

describe('without valid credentials', () => {
  it.each([
    ['none', { authType: null, token: null }],
    ['an unknown API key', { authType: 'apiKey', token: 'key' }],
    ['a session that ended', { authType: 'session', token: 'secret' }],
  ] as const)('is nobody: %s', async (_, rawAuth) => {
    const provider = createProvider({ rawAuth });
    expect(await provider.getAuthContext()).toBeNull();
    expect(await provider.getCallerIdentity()).toBeNull();
  });
});

describe('an Auth0 token', () => {
  it('gives the person every business they belong to', async () => {
    const provider = createProvider({ memberships: MEMBERSHIPS });
    expect(await provider.getAuthContext()).toEqual({
      authType: 'jwt',
      token: 'valid-token',
      user: {
        userId: 'u-1',
        roleId: 'business_owner',
        email: 'test@example.com',
        auth0UserId: 'auth0|123',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
      tenant: { businessId: 'b-1', roleId: 'business_owner' },
      memberships: [
        { businessId: 'b-1', roleId: 'business_owner', userId: 'u-1' },
        { businessId: 'b-2', roleId: 'accountant', userId: 'u-1' },
      ],
      activeReadScope: { businessIds: ['b-1', 'b-2'] },
    });
    expect(jwtVerify).toHaveBeenCalledWith('valid-token', expect.anything(), {
      issuer: 'https://test.auth0.com/',
      audience: 'aud',
    });
  });

  it('names someone who belongs to no business, without a context to act in', async () => {
    const provider = createProvider({});
    expect(await provider.getAuthContext()).toBeNull();
    expect(await provider.getCallerIdentity()).toEqual({
      userId: null,
      auth0UserId: 'auth0|123',
      email: 'test@example.com',
      emailVerified: true,
    });
  });

  it('is checked once per operation, however many fields ask', async () => {
    const provider = createProvider({ memberships: MEMBERSHIPS });
    await Promise.all([
      provider.getAuthContext(),
      provider.getCallerIdentity(),
      provider.getAuthContext(),
    ]);
    await provider.getCallerIdentity();
    expect(jwtVerify).toHaveBeenCalledTimes(1);
  });

  it('is worth nothing without a subject, or on a server without Auth0', async () => {
    expect(await createProvider({ env: {} }).getCallerIdentity()).toBeNull();
    claims({ email: 'test@example.com' });
    expect(await createProvider({ memberships: MEMBERSHIPS }).getAuthContext()).toBeNull();
  });
});

describe('an Auth0 token of an AI assistant', () => {
  const rawAuth = { authType: 'auth0App' } as const;

  it('acts for the person, who is not there themself', async () => {
    const provider = createProvider({ rawAuth, memberships: MEMBERSHIPS });
    expect(await provider.getAuthContext()).toMatchObject({
      authType: 'auth0App',
      user: { userId: 'u-1', roleId: 'business_owner' },
      memberships: [{ businessId: 'b-1' }, { businessId: 'b-2' }],
    });
    expect(await provider.getCallerIdentity()).toBeNull();
  });

  it('says why it reaches nothing', async () => {
    await expect(createProvider({ rawAuth }).getAuthContext()).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });

    vi.mocked(jwtVerify).mockRejectedValue(new errors.JWTExpired('expired', {}));
    await expect(createProvider({ rawAuth }).getAuthContext()).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED', http: { status: 401 } },
    });
  });
});

describe('a bad Auth0 token', () => {
  // These errors carry the token's claims under `payload`, and again under `cause`.
  const payload = { sub: 'auth0|log-marker', azp: 'client-marker' };

  it('is refused without a word when it only expired', async () => {
    vi.mocked(jwtVerify).mockRejectedValue(
      new errors.JWTExpired('"exp" claim timestamp check failed', payload, 'exp', 'check_failed'),
    );
    const provider = createProvider({ memberships: MEMBERSHIPS });
    const log = await logged(async () => {
      expect(await provider.getAuthContext()).toBeNull();
    });
    expect(log).toBe('');
  });

  it('is refused, and logged without its claims, for any other reason', async () => {
    vi.mocked(jwtVerify).mockRejectedValue(
      new errors.JWTClaimValidationFailed('unexpected "aud" claim value', payload, 'aud', 'failed'),
    );
    const provider = createProvider({ memberships: MEMBERSHIPS });
    const log = await logged(async () => {
      expect(await provider.getAuthContext()).toBeNull();
    });
    expect(log).toContain('ERR_JWT_CLAIM_VALIDATION_FAILED');
    expect(log).not.toContain('marker');
  });
});

describe('when the credentials cannot be checked', () => {
  const failingDb = { query: vi.fn().mockRejectedValue(new Error('connection refused')) };

  it.each([
    ['Auth0 does not give its keys', () => {
      vi.mocked(jwtVerify).mockRejectedValue(new errors.JWKSTimeout());
      return createProvider({ memberships: MEMBERSHIPS });
    }],
    ['the network fails', () => {
      vi.mocked(jwtVerify).mockRejectedValue(new TypeError('fetch failed'));
      return createProvider({ memberships: MEMBERSHIPS });
    }],
    ['the database fails', () => createProvider({ db: failingDb })],
    [
      'the database fails for an API key',
      () => createProvider({ db: failingDb, rawAuth: { authType: 'apiKey', token: 'key' } }),
    ],
  ])('says so instead of calling them bad: %s', async (_, create) => {
    const provider = create();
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
  const makeJwtProvider = (
    memberships: MembershipRow[],
    requestedBusinessScope?: RawAuth['requestedBusinessScope'],
  ) => createProvider({ memberships, rawAuth: { requestedBusinessScope } });

  const membershipRows = [
    { user_id: 'u-1', business_id: 'b-1', role_id: 'owner' },
    { user_id: 'u-1', business_id: 'b-2', role_id: 'accountant' },
  ];

  it('defaults read scope to all memberships when no header is sent', async () => {
    const result = await makeJwtProvider(membershipRows).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-1', 'b-2'] });
  });

  it('narrows read scope to a valid requested subset and re-points the tenant', async () => {
    const result = await makeJwtProvider(membershipRows, {
      kind: 'valid',
      businessIds: ['b-2'],
    }).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-2'] });
    // tenant re-points to the scoped business so consumers reading
    // tenant.businessId directly do not operate on the out-of-scope primary
    expect(result?.tenant.businessId).toBe('b-2');
    expect(result?.tenant.roleId).toBe('accountant');
  });

  it('re-points the user to their membership in the scoped business', async () => {
    // One Auth0 subject, a different local user id in each business.
    const rows = [
      { user_id: 'u-1', business_id: 'b-1', role_id: 'accountant' },
      { user_id: 'u-2', business_id: 'b-2', role_id: 'business_owner' },
    ];
    const result = await makeJwtProvider(rows, {
      kind: 'valid',
      businessIds: ['b-2'],
    }).getAuthContext();
    expect(result?.tenant.businessId).toBe('b-2');
    expect(result?.user?.userId).toBe('u-2');
    expect(result?.user?.roleId).toBe('business_owner');
  });

  it('keeps the primary user when the tenant is not re-pointed', async () => {
    const rows = [
      { user_id: 'u-1', business_id: 'b-1', role_id: 'business_owner' },
      { user_id: 'u-2', business_id: 'b-2', role_id: 'accountant' },
    ];
    const result = await makeJwtProvider(rows, {
      kind: 'valid',
      businessIds: ['b-1', 'b-2'],
    }).getAuthContext();
    expect(result?.tenant.businessId).toBe('b-1');
    expect(result?.user?.userId).toBe('u-1');
    expect(result?.user?.roleId).toBe('business_owner');
  });

  it('keeps the primary tenant when it remains within a multi-business scope', async () => {
    const result = await makeJwtProvider(membershipRows, {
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
      { user_id: 'u-1', business_id: 'b-3', role_id: 'employee' },
    ];
    const result = await makeJwtProvider(rows, {
      kind: 'valid',
      businessIds: ['b-2', 'b-3'],
    }).getAuthContext();
    expect(result?.activeReadScope).toEqual({ businessIds: ['b-2', 'b-3'] });
    // primary (b-1) is out of scope → first scoped business becomes the tenant
    expect(result?.tenant.businessId).toBe('b-2');
    expect(result?.tenant.roleId).toBe('accountant');
  });

  it('rejects a requested scope outside the user memberships', async () => {
    await expect(
      makeJwtProvider(membershipRows, {
        kind: 'valid',
        businessIds: ['b-1', 'b-999'],
      }).getAuthContext(),
    ).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
  });

  it('rejects a malformed scope header', async () => {
    await expect(
      makeJwtProvider(membershipRows, {
        kind: 'invalid',
        errors: [{ code: 'INVALID_UUID', value: 'nope' }],
      }).getAuthContext(),
    ).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
  });

  it('does not expand scope beyond memberships (no super-admin auto-expansion)', async () => {
    const result = await makeJwtProvider([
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
            auth0_user_id: 'auth0|demo',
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
        auth0UserId: 'auth0|demo',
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
      memberships: [{ businessId: 'biz-456', roleId: 'business_owner', userId: 'user-123' }],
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
        { user_id: 'user-1', business_id: 'biz-1', role_id: 'business_owner', auth0_user_id: null },
        { user_id: 'user-1', business_id: 'biz-2', role_id: 'accountant', auth0_user_id: null },
      ],
    });
    const db = { query } as unknown as Pick<DBProvider, 'query'>;

    const result = await handleDevBypassAuth(db, 'user-1');

    expect(query).toHaveBeenCalledWith(expect.not.stringContaining('LIMIT 1'), ['user-1']);
    expect(result?.tenant.businessId).toBe('biz-1');
    expect(result?.memberships).toEqual([
      { businessId: 'biz-1', roleId: 'business_owner', userId: 'user-1' },
      { businessId: 'biz-2', roleId: 'accountant', userId: 'user-1' },
    ]);
  });
});
