import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REMEMBERED_USER_CONTEXT_KEY } from '../../../helpers/remembered-user-context.js';
import { readLoaderUserContext, rememberedUserContext } from '../root-loader.js';

const { readMock, canSendMock, scopeMock } = vi.hoisted(() => ({
  readMock: vi.fn<() => Promise<unknown>>(),
  canSendMock: vi.fn<() => Promise<boolean>>(),
  scopeMock: vi.fn<() => string[]>(),
}));

vi.mock('../../../providers/urql.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../providers/urql.js')>()),
  canSendAuthenticatedRequests: canSendMock,
  getBusinessScopeIds: scopeMock,
}));
vi.mock('../../../providers/signed-in-user-provider.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../providers/signed-in-user-provider.js')>()),
  readUserContext: readMock,
}));

const USER_CONTEXT = {
  activeReadScope: ['owner-1'],
  memberships: [{ businessId: 'owner-1', role: 'owner', businessName: 'Owner' }],
  defaultLocalCurrency: 'ILS',
  defaultCryptoConversionFiatCurrency: 'USD',
  ledgerLock: null,
  financialAccountsBusinessesIds: [],
  foreignSecuritiesBusinessId: null,
  locality: 'IL',
};

const answer = (userContext: unknown) => Promise.resolve({ viewer: null, userContext });

describe('the remembered user context', () => {
  beforeEach(() => {
    localStorage.clear();
    canSendMock.mockReset();
    canSendMock.mockResolvedValue(true);
    scopeMock.mockReset();
    scopeMock.mockReturnValue([]);
    readMock.mockReset();
    readMock.mockReturnValue(answer(USER_CONTEXT));
  });

  it('is empty before any user context was read', () => {
    expect(rememberedUserContext()).toBeNull();
  });

  it('is the context the last read returned', async () => {
    const read = await readLoaderUserContext();

    expect(read?.adminBusinessId).toBe('owner-1');
    expect(rememberedUserContext()).toEqual(read);
  });

  it('belongs to the business scope it was read in', async () => {
    scopeMock.mockReturnValue(['owner-1']);
    await readLoaderUserContext();
    expect(rememberedUserContext()?.adminBusinessId).toBe('owner-1');

    scopeMock.mockReturnValue(['owner-2']);
    expect(rememberedUserContext()).toBeNull();
  });

  it('keeps the earlier one when a read returns no user context', async () => {
    await readLoaderUserContext();
    readMock.mockReturnValue(answer(null));

    await expect(readLoaderUserContext()).resolves.toBeNull();
    expect(rememberedUserContext()?.adminBusinessId).toBe('owner-1');
  });

  it('is null, without an error, when the read fails', async () => {
    readMock.mockReturnValue(Promise.reject(new Error('Failed to fetch')));

    await expect(readLoaderUserContext()).resolves.toBeNull();
  });

  it('is nothing when what is stored cannot be read', () => {
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, '{not json');
    expect(rememberedUserContext()).toBeNull();
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, 'null');
    expect(rememberedUserContext()).toBeNull();
  });
});
