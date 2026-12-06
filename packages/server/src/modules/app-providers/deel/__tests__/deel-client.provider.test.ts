import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '../../../../shared/types/index.js';
import type { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import { DeelClientProvider, MAX_PAGES } from '../deel-client.provider.js';

const unusedFunds = { amount: '0.00', original_amount: null, original_currency: null };

function receiptRow(id: string) {
  return {
    id,
    created_at: '2026-01-01T00:00:00.000Z',
    deel_granted_credits_used: unusedFunds,
    eor_early_invoicing_funds_used: unusedFunds,
    general_funds_used: unusedFunds,
    invoices: [{ id: `invoice-of-${id}` }],
    label: `REC-${id}`,
    paid_at: '2026-01-02T00:00:00.000Z',
    payment_currency: 'USD',
    payment_method: { type: 'bank_transfer' },
    prepaid_billing_credits_used: unusedFunds,
    total: '100.00',
    total_due: '100.00',
    status: 'paid',
    workers: [],
    timezone: null,
    deel_reference: null,
  };
}

function receiptsPage(
  ids: string[],
  paging: { next_cursor: string | null; has_more: boolean | string | null },
) {
  return {
    data: { rows: ids.map(receiptRow), total: ids.length, total_count: ids.length, ...paging },
  };
}

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

function buildClient() {
  const credentials = {
    getDeelCredentials: async () => ({ apiToken: 'test-token' }),
  } as unknown as ProviderCredentialsProvider;
  return new DeelClientProvider({} as Environment, credentials);
}

function requestedUrl(fetchMock: ReturnType<typeof vi.fn>, call: number): URL {
  return new URL(String(fetchMock.mock.calls[call][0]));
}

/** The client wraps every failure; the cause carries the reason */
async function failureReason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return String((error as Error).cause);
  }
  throw new Error('Expected the request to fail');
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('DeelClientProvider.getPaymentReceipts', () => {
  it('follows the cursor until Deel reports no more pages', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(receiptsPage(['r-1', 'r-2'], { next_cursor: 'cursor-1', has_more: true })),
      )
      .mockResolvedValueOnce(
        jsonResponse(receiptsPage(['r-3'], { next_cursor: 'cursor-2', has_more: 'true' })),
      )
      .mockResolvedValueOnce(
        jsonResponse(receiptsPage(['r-4'], { next_cursor: null, has_more: 'false' })),
      );
    vi.stubGlobal('fetch', fetchMock);

    const receipts = await buildClient().getPaymentReceipts();

    expect(receipts.map(receipt => receipt.id)).toEqual(['r-1', 'r-2', 'r-3', 'r-4']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(requestedUrl(fetchMock, 0).searchParams.has('cursor')).toBe(false);
    expect(requestedUrl(fetchMock, 1).searchParams.get('cursor')).toBe('cursor-1');
    expect(requestedUrl(fetchMock, 2).searchParams.get('cursor')).toBe('cursor-2');
    for (const call of [0, 1, 2]) {
      expect(requestedUrl(fetchMock, call).searchParams.get('date_from')).toMatch(
        /^\d{4}-\d{2}-\d{2}$/,
      );
    }
  });

  it('stops when has_more is false even if a cursor is sent', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(receiptsPage(['r-1'], { next_cursor: 'cursor-1', has_more: false })),
      );
    vi.stubGlobal('fetch', fetchMock);

    const receipts = await buildClient().getPaymentReceipts();

    expect(receipts).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops when there is no next cursor and has_more is not set', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(receiptsPage(['r-1'], { next_cursor: null, has_more: null })),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(buildClient().getPaymentReceipts()).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails when Deel reports more receipts without a cursor', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(receiptsPage(['r-1'], { next_cursor: null, has_more: 'true' })),
        ),
    );

    expect(await failureReason(buildClient().getPaymentReceipts())).toMatch(/sent no cursor/);
  });

  it('fails instead of looping when Deel repeats a cursor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(receiptsPage(['r-1'], { next_cursor: 'same-cursor', has_more: true })),
      ),
    );

    expect(await failureReason(buildClient().getPaymentReceipts())).toMatch(
      /cursor same-cursor twice/,
    );
  });

  it('fails instead of truncating when paging does not end', async () => {
    let page = 0;
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        receiptsPage([`r-${++page}`], { next_cursor: `cursor-${page}`, has_more: true }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    expect(await failureReason(buildClient().getPaymentReceipts())).toMatch(
      new RegExp(`did not end within ${MAX_PAGES} pages`),
    );
    expect(fetchMock).toHaveBeenCalledTimes(MAX_PAGES);
  });
});
