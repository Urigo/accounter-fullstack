import { beforeEach, expect, it, vi } from 'vitest';
import query from '../../../relay/__generated__/ContractsQuery.graphql.js';
import { contractsLoader } from '../contracts-loader.js';

const { canSendMock, prefetchMock, readContextMock, rememberedMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
  prefetchMock: vi.fn<(...args: unknown[]) => void>(),
  readContextMock: vi.fn<() => Promise<unknown>>(),
  rememberedMock: vi.fn<() => unknown>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../root-loader.js', () => ({
  readLoaderUserContext: readContextMock,
  rememberedUserContext: rememberedMock,
}));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: canSendMock }));

beforeEach(() => {
  canSendMock.mockReset().mockResolvedValue(true);
  prefetchMock.mockReset();
  readContextMock.mockReset().mockResolvedValue({ adminBusinessId: 'read' });
  rememberedMock.mockReset().mockReturnValue(null);
});

it('starts the list of the remembered business without waiting for the user context', async () => {
  rememberedMock.mockReturnValue({ adminBusinessId: 'remembered' });
  expect(contractsLoader()).toBeNull();
  await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
  expect(prefetchMock).toHaveBeenCalledWith(query, { adminId: 'remembered' });
  expect(readContextMock).not.toHaveBeenCalled();
});

it('waits for the user context on a first visit', async () => {
  contractsLoader();
  await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledWith(query, { adminId: 'read' }));
});
