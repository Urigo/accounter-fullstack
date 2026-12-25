import { beforeEach, describe, expect, it, vi } from 'vitest';
import query from '../../../relay/__generated__/MissingRecurringChargesQuery.graphql.js';
import { missingRecurringChargesLoader } from '../missing-recurring-charges-loader.js';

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
  readContextMock.mockReset().mockResolvedValue({ ledgerLock: null });
  rememberedMock.mockReset().mockReturnValue(null);
});

describe('missingRecurringChargesLoader', () => {
  it('starts the query for every period when the ledger is not locked', async () => {
    expect(missingRecurringChargesLoader()).toBeNull();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
    expect(prefetchMock).toHaveBeenCalledWith(query, { fromDate: null });
  });

  it('starts it from the day after the ledger lock, as the screen asks', async () => {
    readContextMock.mockResolvedValue({ ledgerLock: '2026-06-30' });
    missingRecurringChargesLoader();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
    expect(prefetchMock).toHaveBeenCalledWith(query, { fromDate: '2026-07-01' });
  });

  it('sends nothing without a session', async () => {
    rememberedMock.mockReturnValue({ ledgerLock: null });
    canSendMock.mockResolvedValue(false);
    missingRecurringChargesLoader();
    await vi.waitFor(() => expect(canSendMock).toHaveBeenCalled());
    await Promise.resolve();
    expect(prefetchMock).not.toHaveBeenCalled();
  });
});
