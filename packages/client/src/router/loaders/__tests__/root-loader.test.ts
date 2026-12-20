import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REMEMBERED_USER_CONTEXT_KEY } from '../../../helpers/remembered-user-context.js';
import { readLoaderUserContext, rememberedUserContext } from '../root-loader.js';

const { queryMock, canSendMock, scopeMock } = vi.hoisted(() => ({
  queryMock: vi.fn<() => { toPromise: () => Promise<unknown> }>(),
  canSendMock: vi.fn<() => Promise<boolean>>(),
  scopeMock: vi.fn<() => string[]>(),
}));

vi.mock('../../../providers/urql.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../providers/urql.js')>()),
  canSendAuthenticatedRequests: canSendMock,
  getBusinessScopeIds: scopeMock,
  getUrqlClient: () => ({ query: queryMock }),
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

const answer = (userContext: unknown) => ({
  toPromise: () => Promise.resolve({ data: { userContext } }),
});

describe('the remembered user context', () => {
  beforeEach(() => {
    localStorage.clear();
    canSendMock.mockReset();
    canSendMock.mockResolvedValue(true);
    scopeMock.mockReset();
    scopeMock.mockReturnValue([]);
    queryMock.mockReset();
    queryMock.mockReturnValue(answer(USER_CONTEXT));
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
    queryMock.mockReturnValue(answer(null));

    await expect(readLoaderUserContext()).resolves.toBeNull();
    expect(rememberedUserContext()?.adminBusinessId).toBe('owner-1');
  });

  it('is nothing when what is stored cannot be read', () => {
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, '{not json');
    expect(rememberedUserContext()).toBeNull();
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, 'null');
    expect(rememberedUserContext()).toBeNull();
  });
});
