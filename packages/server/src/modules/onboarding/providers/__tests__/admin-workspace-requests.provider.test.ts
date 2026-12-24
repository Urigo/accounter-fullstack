import { describe, expect, it, vi } from 'vitest';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { SuperAdminProvider } from '../../../auth/providers/super-admin.provider.js';
import { AdminWorkspaceRequestsProvider } from '../admin-workspace-requests.provider.js';

/**
 * The super-admin side, with the database mocked. The super-admin check is the real
 * `SuperAdminProvider`, reading a mocked `super_admins`: `workspace_requests` has no row-level
 * security, so that check is all that keeps a member of some business from everybody's requests.
 */

const REQUEST_ID = '00000000-0000-0000-0000-00000000aa01';
const BUSINESS_ID = '00000000-0000-0000-0000-00000000bb01';
const SUPER_ADMIN_USER = '00000000-0000-4000-8000-00000000cc01';

const ROW = {
  id: REQUEST_ID,
  email: 'asker@example.com',
  company_name: 'Example Ltd.',
  company_number: '515555555',
  banks: 'Bank Hapoalim',
  accountant: null,
  note: null,
  status: 'PENDING',
  decline_reason: null,
  created_at: new Date('2026-12-24T10:00:00Z'),
  updated_at: new Date('2026-12-24T10:00:00Z'),
  decided_at: null,
  business_id: null,
};

type Caller = 'super-admin' | 'member' | 'nobody';

function setup(caller: Caller, rows: unknown[] = [ROW]) {
  /** Every statement but the super-admin lookup. */
  const statements: { text: string; values: unknown[] | undefined }[] = [];
  const query = vi.fn(async (text: string, values?: unknown[]) => {
    if (text.includes('accounter_schema.super_admins')) {
      return caller === 'super-admin'
        ? { rows: [{ auth0_user_id: 'auth0|super' }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    }
    statements.push({ text, values });
    return { rows, rowCount: rows.length };
  });
  const db = { query };
  const authContextProvider = {
    getAuthContext: async () =>
      caller === 'nobody'
        ? null
        : {
            user: {
              userId: SUPER_ADMIN_USER,
              auth0UserId: caller === 'super-admin' ? 'auth0|super' : 'auth0|member',
            },
          },
  } as unknown as AuthContextProvider;
  const provider = new AdminWorkspaceRequestsProvider(
    db as never,
    new SuperAdminProvider(db as never, authContextProvider),
  );
  return { provider, statements, client: db as never };
}

const everyMethod = (
  provider: AdminWorkspaceRequestsProvider,
  client: never,
): [string, () => Promise<unknown>][] => [
  ['listOpenRequests', () => provider.listOpenRequests()],
  ['declineRequest', () => provider.declineRequest(REQUEST_ID, 'No')],
  ['lockOpenRequest', () => provider.lockOpenRequest(REQUEST_ID, client)],
  ['markApproved', () => provider.markApproved(REQUEST_ID, BUSINESS_ID, client)],
];

describe('AdminWorkspaceRequestsProvider: who may use it', () => {
  it('refuses a member of a business who is not a super-admin, before reading or writing', async () => {
    const { provider, statements, client } = setup('member');

    for (const [name, call] of everyMethod(provider, client)) {
      await expect(call(), name).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
    }
    expect(statements).toEqual([]);
  });

  it('refuses a caller with no business membership, such as a person who only sent a request', async () => {
    const { provider, statements, client } = setup('nobody');

    for (const [name, call] of everyMethod(provider, client)) {
      await expect(call(), name).rejects.toMatchObject({
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }
    expect(statements).toEqual([]);
  });
});

describe('AdminWorkspaceRequestsProvider.listOpenRequests', () => {
  it('lists the open requests, oldest first', async () => {
    const { provider, statements } = setup('super-admin');

    const requests = await provider.listOpenRequests();

    expect(requests).toEqual([
      expect.objectContaining({ id: REQUEST_ID, companyName: 'Example Ltd.', status: 'PENDING' }),
    ]);
    expect(statements[0]!.text).toContain("WHERE status = 'PENDING'");
    expect(statements[0]!.text).toContain('ORDER BY created_at, id');
  });
});

describe('AdminWorkspaceRequestsProvider.declineRequest', () => {
  it('declines an open request with the trimmed reason and who decided', async () => {
    const { provider, statements } = setup('super-admin', [
      { ...ROW, status: 'DECLINED', decline_reason: 'Not yet', decided_at: new Date() },
    ]);

    const request = await provider.declineRequest(REQUEST_ID, '  Not yet ');

    expect(request).toMatchObject({ status: 'DECLINED', declineReason: 'Not yet' });
    const [{ text, values }] = statements;
    expect(text).toContain("SET status = 'DECLINED'");
    expect(text).toContain("AND status = 'PENDING'");
    expect(values).toEqual(expect.arrayContaining(['Not yet', SUPER_ADMIN_USER, REQUEST_ID]));
  });

  it('declines without a reason', async () => {
    const { provider, statements } = setup('super-admin', [{ ...ROW, status: 'DECLINED' }]);

    await provider.declineRequest(REQUEST_ID, '   ');

    expect(statements[0]!.values).toContain(null);
  });

  it('refuses a request that is not open any more', async () => {
    const { provider } = setup('super-admin', []);

    await expect(provider.declineRequest(REQUEST_ID, null)).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
    });
  });

  it('refuses a reason that is too long, before writing', async () => {
    const { provider, statements } = setup('super-admin');

    await expect(provider.declineRequest(REQUEST_ID, 'x'.repeat(1001))).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT', field: 'declineReason' },
    });
    expect(statements).toEqual([]);
  });
});

describe('AdminWorkspaceRequestsProvider: approving, for bootstrapNewClient', () => {
  it('locks the open request and says who asked', async () => {
    const { provider, statements, client } = setup('super-admin', [
      { id: REQUEST_ID, auth0_user_id: 'google-oauth2|asker', email: 'asker@example.com' },
    ]);

    expect(await provider.lockOpenRequest(REQUEST_ID, client)).toEqual({
      id: REQUEST_ID,
      auth0UserId: 'google-oauth2|asker',
      email: 'asker@example.com',
    });
    expect(statements[0]!.text).toContain("AND status = 'PENDING'");
    expect(statements[0]!.text).toContain('FOR UPDATE');
  });

  it('refuses to lock a request that is not open', async () => {
    const { provider, client } = setup('super-admin', []);

    await expect(provider.lockOpenRequest(REQUEST_ID, client)).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
    });
  });

  it('marks the request approved with its tenant and who decided', async () => {
    const { provider, statements, client } = setup('super-admin', [{ id: REQUEST_ID }]);

    await provider.markApproved(REQUEST_ID, BUSINESS_ID, client);

    const [{ text, values }] = statements;
    expect(text).toContain("SET status = 'APPROVED'");
    expect(values).toEqual(expect.arrayContaining([BUSINESS_ID, SUPER_ADMIN_USER, REQUEST_ID]));
  });

  it('fails when the request stopped being open, so the tenant is rolled back with it', async () => {
    const { provider, client } = setup('super-admin', []);

    await expect(provider.markApproved(REQUEST_ID, BUSINESS_ID, client)).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
    });
  });
});
