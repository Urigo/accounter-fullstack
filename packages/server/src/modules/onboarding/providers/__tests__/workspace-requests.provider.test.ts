import { describe, expect, it, vi } from 'vitest';
import type { CallerIdentity } from '../../../auth/helpers/caller-email.helper.js';
import { WorkspaceRequestsProvider } from '../workspace-requests.provider.js';

/**
 * The requester's side, with the database mocked: who the request is stored for, and who is
 * refused before anything is stored. What the statements do in Postgres (one open request per
 * person, own rows only) is in `workspace-requests.integration.test.ts`.
 */

const ROW = {
  id: '00000000-0000-0000-0000-00000000aa01',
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

const USER = '00000000-0000-4000-8000-00000000dd01';

const INPUT = { companyName: 'Example Ltd.', companyNumber: '515555555', banks: 'Bank Hapoalim' };

function setup(identity: CallerIdentity | null) {
  const query = vi.fn(async (_text: string, _values?: unknown[]) => ({ rows: [ROW], rowCount: 1 }));
  const provider = new WorkspaceRequestsProvider(
    { pool: { query } } as never,
    { getCallerIdentity: vi.fn(async () => identity) } as never,
  );
  return { provider, query };
}

const ASKER: CallerIdentity = { userId: USER, email: 'asker@example.com' };

describe('WorkspaceRequestsProvider.requestWorkspace', () => {
  it('stores the request for the person and the address of their account', async () => {
    const { provider, query } = setup(ASKER);

    const request = await provider.requestWorkspace({
      ...INPUT,
      companyName: '  Example Ltd. ',
      accountant: ' ',
      note: ' Hello ',
    });

    expect(query).toHaveBeenCalledOnce();
    const [text, values] = query.mock.calls[0]!;
    expect(text).toContain('INSERT INTO accounter_schema.workspace_requests');
    // Sending again replaces the open request rather than opening a second one.
    expect(text).toMatch(/ON CONFLICT \(user_id\) WHERE status = 'PENDING'\s+DO UPDATE/);
    expect(values).toEqual([
      USER,
      'asker@example.com',
      'Example Ltd.',
      '515555555',
      'Bank Hapoalim',
      null,
      'Hello',
    ]);
    expect(request).toMatchObject({ id: ROW.id, status: 'PENDING', companyName: 'Example Ltd.' });
  });

  it('refuses a caller with no sign-in of their own, before storing anything', async () => {
    const { provider, query } = setup(null);

    await expect(provider.requestWorkspace(INPUT)).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED' },
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses an account without an address with a message that says what to do', async () => {
    const { provider, query } = setup({ userId: USER, email: null });

    const error = await provider.requestWorkspace(INPUT).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ extensions: { code: 'EMAIL_NOT_VERIFIED' } });
    expect((error as Error).message).toContain('no email address');
    expect((error as Error).message).toContain('sign in with your email address');
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses a request with no company name, before storing anything', async () => {
    const { provider, query } = setup(ASKER);

    await expect(provider.requestWorkspace({ ...INPUT, companyName: ' ' })).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT', field: 'companyName' },
    });
    expect(query).not.toHaveBeenCalled();
  });
});

describe('WorkspaceRequestsProvider.getOwnLatestRequest', () => {
  it('reads by the person who is signed in and nothing else', async () => {
    const { provider, query } = setup(ASKER);

    const request = await provider.getOwnLatestRequest();

    const [text, values] = query.mock.calls[0]!;
    expect(text).toContain('WHERE user_id = $1');
    expect(values).toEqual([USER]);
    expect(request).toMatchObject({ id: ROW.id, email: 'asker@example.com' });
  });

  it('is null for a caller who never sent one', async () => {
    const { provider, query } = setup(ASKER);
    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    expect(await provider.getOwnLatestRequest()).toBeNull();
  });

  it('is null without a sign-in, and reads nothing', async () => {
    const { provider, query } = setup(null);

    expect(await provider.getOwnLatestRequest()).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});
