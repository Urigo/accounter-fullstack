import type { LoaderFunctionArgs } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QUIET_REQUEST } from '../../../relay/network.js';
import { businessLedgerLoader } from '../business-ledger-loader.js';

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ fetchSectionQuery: fetchMock }));

const load = (params: Record<string, string>) =>
  businessLedgerLoader({ params } as unknown as LoaderFunctionArgs);

describe('businessLedgerLoader', () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it('hands over the name of the business without waiting for it', async () => {
    fetchMock.mockResolvedValue({ financialEntity: { id: 'business-1', name: 'Acme' } });

    const { businessName } = load({ businessId: 'business-1' });

    expect(businessName).toBeInstanceOf(Promise);
    await expect(businessName).resolves.toBe('Acme');
    expect(fetchMock.mock.calls[0].slice(1)).toEqual([{ businessId: 'business-1' }, QUIET_REQUEST]);
  });

  it('gives null when the name cannot be read: the ledger still opens', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    await expect(load({ businessId: 'business-1' }).businessName).resolves.toBeNull();
  });
});
