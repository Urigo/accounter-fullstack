import { describe, expect, it, vi } from 'vitest';
import { WorkspaceRequestsProvider } from '../workspace-requests.provider.js';

/**
 * The requester's side, with the database mocked: who the request is stored for, and who is
 * refused before anything is stored. What the statements do in Postgres (one open request per
 * login, own rows only) is in `workspace-requests.integration.test.ts`.
 */

type Identity = { auth0UserId: string; email: string | null; emailVerified: boolean } | null;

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

const INPUT = { companyName: 'Example Ltd.', companyNumber: '515555555', banks: 'Bank Hapoalim' };

function setup(
  identity: Identity,
  auth0Profile: { email: string | null; emailVerified: boolean } | null | Error = null,
) {
  const query = vi.fn(async (_text: string, _values?: unknown[]) => ({ rows: [ROW], rowCount: 1 }));
  const getUserEmailById = vi.fn(async () => {
    if (auth0Profile instanceof Error) {
      throw auth0Profile;
    }
    return auth0Profile;
  });
  const provider = new WorkspaceRequestsProvider(
    { pool: { query } } as never,
    { getJwtIdentity: vi.fn(async () => identity) } as never,
    { getUserEmailById } as never,
  );
  return { provider, query, getUserEmailById };
}

const VERIFIED: Identity = {
  auth0UserId: 'google-oauth2|asker',
  email: 'Asker@Example.com',
  emailVerified: true,
};

describe('WorkspaceRequestsProvider.requestWorkspace', () => {
  it('stores the request for the signed-in login and its verified email, in lower case', async () => {
    const { provider, query } = setup(VERIFIED);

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
    expect(text).toMatch(/ON CONFLICT \(auth0_user_id\) WHERE status = 'PENDING'\s+DO UPDATE/);
    expect(values).toEqual([
      'google-oauth2|asker',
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

  it('refuses an unverified email with a message that says what to do', async () => {
    const { provider, query } = setup(
      { auth0UserId: 'auth0|new', email: 'new@example.com', emailVerified: false },
      { email: 'new@example.com', emailVerified: false },
    );

    const error = await provider.requestWorkspace(INPUT).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ extensions: { code: 'EMAIL_NOT_VERIFIED' } });
    expect((error as Error).message).toContain('not verified');
    expect((error as Error).message).toContain('verification link');
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses a login whose email cannot be read at all', async () => {
    const { provider, query } = setup(
      { auth0UserId: 'auth0|new', email: null, emailVerified: false },
      new Error('Auth0 is unreachable'),
    );

    await expect(provider.requestWorkspace(INPUT)).rejects.toMatchObject({
      extensions: { code: 'EMAIL_NOT_VERIFIED' },
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('reads the verified email from the Auth0 profile when the token carries none', async () => {
    const { provider, query, getUserEmailById } = setup(
      { auth0UserId: 'auth0|asker', email: null, emailVerified: false },
      { email: 'Asker@Example.com', emailVerified: true },
    );

    await provider.requestWorkspace(INPUT);

    expect(getUserEmailById).toHaveBeenCalledWith('auth0|asker');
    expect(query.mock.calls[0]![1]!.slice(0, 2)).toEqual(['auth0|asker', 'asker@example.com']);
  });

  it('refuses a request with no company name, before storing anything', async () => {
    const { provider, query } = setup(VERIFIED);

    await expect(provider.requestWorkspace({ ...INPUT, companyName: ' ' })).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT', field: 'companyName' },
    });
    expect(query).not.toHaveBeenCalled();
  });
});

describe('WorkspaceRequestsProvider.getOwnLatestRequest', () => {
  it('reads by the signed-in login and nothing else', async () => {
    const { provider, query } = setup(VERIFIED);

    const request = await provider.getOwnLatestRequest();

    const [text, values] = query.mock.calls[0]!;
    expect(text).toContain('WHERE auth0_user_id = $1');
    expect(values).toEqual(['google-oauth2|asker']);
    expect(request).toMatchObject({ id: ROW.id, email: 'asker@example.com' });
  });

  it('is null for a caller who never sent one', async () => {
    const { provider, query } = setup(VERIFIED);
    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    expect(await provider.getOwnLatestRequest()).toBeNull();
  });

  it('is null without a sign-in, and reads nothing', async () => {
    const { provider, query } = setup(null);

    expect(await provider.getOwnLatestRequest()).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});
