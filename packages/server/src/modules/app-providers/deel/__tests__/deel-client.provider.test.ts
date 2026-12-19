import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '../../../../shared/types/index.js';
import type { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import {
  DEEL_API_VERSIONS,
  DEEL_MAX_ATTEMPTS,
  DEEL_REQUEST_TIMEOUT_MS,
  DEEL_RETRY_BASE_DELAY_MS,
  DeelClientProvider,
  INVOICES_PAGE_SIZE,
  MAX_PAGES,
} from '../deel-client.provider.js';

const unusedFunds = { amount: '0.00', original_amount: null, original_currency: null };

function receiptRow(id: string) {
  return {
    id,
    created_at: '2026-01-01T00:00:00.000Z',
    deel_granted_credits_used: unusedFunds,
    eor_early_invoicing_funds_used: unusedFunds,
    general_funds_used: unusedFunds,
    label: `REC-${id}`,
    paid_at: '2026-01-02T00:00:00.000Z',
    payment_currency: 'USD',
    payment_method: { type: 'bank_transfer' },
    prepaid_billing_credits_used: unusedFunds,
    total: '100.00',
    total_due: '100.00',
    status: 'paid',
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

function invoiceRow(id: string) {
  return {
    id,
    amount: '100.00',
    billing_type: 'WORK',
    contract_id: 'contract-1',
    created_at: '2026-01-01T00:00:00.000Z',
    currency: 'USD',
    deel_fee: '0.00',
    document_type: 'INVOICE',
    due_date: '2026-01-10T00:00:00.000Z',
    is_overdue: false,
    issued_at: '2026-01-01T00:00:00.000Z',
    label: `INV-${id}`,
    paid_at: '2026-01-05T00:00:00.000Z',
    status: 'paid',
    total: '100.00',
    vat_id: '',
    vat_percentage: '',
    vat_total: '0.00',
    recipient_legal_entity_id: '00000000-0000-4000-8000-000000000001',
  };
}

/**
 * A fake `GET /invoices` over `totalRows` invoices that serves at most `pageCap` rows per page, or
 * the requested limit when that is lower.
 */
function invoicesEndpoint(totalRows: number, pageCap = Number.POSITIVE_INFINITY) {
  return vi.fn(async (input: string | URL) => {
    const params = new URL(String(input)).searchParams;
    const offset = Number(params.get('offset'));
    const limit = Math.min(Number(params.get('limit')), pageCap);
    const count = Math.max(0, Math.min(limit, totalRows - offset));
    return jsonResponse({
      data: Array.from({ length: count }, (_, index) => invoiceRow(`i-${offset + index}`)),
      page: { total_rows: totalRows, items_per_page: limit, offset },
    });
  });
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

function requestedHeaders(
  fetchMock: ReturnType<typeof vi.fn>,
  call: number,
): Record<string, string> {
  const init = fetchMock.mock.calls[call][1] as RequestInit | undefined;
  return (init?.headers ?? {}) as Record<string, string>;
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
  vi.useRealTimers();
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

describe('DeelClientProvider.getSalaryInvoices', () => {
  it('reads past the first 10 pages until total_rows is reached', async () => {
    const totalRows = 12 * INVOICES_PAGE_SIZE + 7;
    const fetchMock = invoicesEndpoint(totalRows);
    vi.stubGlobal('fetch', fetchMock);

    const invoices = await buildClient().getSalaryInvoices();

    expect(invoices).toHaveLength(totalRows);
    expect(new Set(invoices.map(invoice => invoice.id)).size).toBe(totalRows);
    expect(fetchMock).toHaveBeenCalledTimes(13);
    expect(
      fetchMock.mock.calls.map((_, call) =>
        requestedUrl(fetchMock, call).searchParams.get('offset'),
      ),
    ).toEqual(Array.from({ length: 13 }, (_, page) => String(page * INVOICES_PAGE_SIZE)));
    expect(requestedUrl(fetchMock, 0).searchParams.get('limit')).toBe(String(INVOICES_PAGE_SIZE));
  });

  it('does not request another page once total_rows is reached', async () => {
    const fetchMock = invoicesEndpoint(2 * INVOICES_PAGE_SIZE);
    vi.stubGlobal('fetch', fetchMock);

    await expect(buildClient().getSalaryInvoices()).resolves.toHaveLength(2 * INVOICES_PAGE_SIZE);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('advances by the rows received when Deel serves fewer than requested', async () => {
    const fetchMock = invoicesEndpoint(30, 10);
    vi.stubGlobal('fetch', fetchMock);

    await expect(buildClient().getSalaryInvoices()).resolves.toHaveLength(30);
    expect(
      fetchMock.mock.calls.map((_, call) =>
        requestedUrl(fetchMock, call).searchParams.get('offset'),
      ),
    ).toEqual(['0', '10', '20']);
  });

  it('returns no invoices when Deel has none', async () => {
    const fetchMock = invoicesEndpoint(0);
    vi.stubGlobal('fetch', fetchMock);

    await expect(buildClient().getSalaryInvoices()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops at an empty page', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          data: [invoiceRow('i-0')],
          page: { total_rows: 5, items_per_page: INVOICES_PAGE_SIZE, offset: 0 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [],
          page: { total_rows: 5, items_per_page: INVOICES_PAGE_SIZE, offset: 1 },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(buildClient().getSalaryInvoices()).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('normalizes the independent contractor contract ID to null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          data: [{ ...invoiceRow('i-0'), contract_id: '-261' }],
          page: { total_rows: 1, items_per_page: INVOICES_PAGE_SIZE, offset: 0 },
        }),
      ),
    );

    const [invoice] = await buildClient().getSalaryInvoices();

    expect(invoice.contract_id).toBeNull();
  });

  it('keeps the issue and due dates as the instants Deel sends', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          data: [
            {
              ...invoiceRow('i-0'),
              issued_at: '2025-11-30T22:30:00.000Z',
              due_date: '2025-12-10T22:30:00.000Z',
            },
          ],
          page: { total_rows: 1, items_per_page: INVOICES_PAGE_SIZE, offset: 0 },
        }),
      ),
    );

    const [invoice] = await buildClient().getSalaryInvoices();

    expect(invoice.issued_at).toBe('2025-11-30T22:30:00.000Z');
    expect(invoice.due_date).toBe('2025-12-10T22:30:00.000Z');
  });

  it('fails instead of truncating when paging does not end', async () => {
    const fetchMock = invoicesEndpoint(Number.MAX_SAFE_INTEGER, 1);
    vi.stubGlobal('fetch', fetchMock);

    expect(await failureReason(buildClient().getSalaryInvoices())).toMatch(
      new RegExp(`did not end within ${MAX_PAGES} pages`),
    );
    expect(fetchMock).toHaveBeenCalledTimes(MAX_PAGES);
  });
});

describe('DeelClientProvider API versions', () => {
  it('pins payment receipts to 2026-07-06 and asks only for paid ones', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(receiptsPage(['r-1'], { next_cursor: null, has_more: false })),
      );
    vi.stubGlobal('fetch', fetchMock);

    await buildClient().getPaymentReceipts();

    expect(DEEL_API_VERSIONS.paymentReceipts).toBe('2026-07-06');
    expect(requestedHeaders(fetchMock, 0)).toMatchObject({
      authorization: 'Bearer test-token',
      'x-version': '2026-07-06',
    });
    expect(requestedUrl(fetchMock, 0).searchParams.get('statuses')).toBe('paid');
  });

  it('pins every page of the invoices to 2026-01-01', async () => {
    const fetchMock = invoicesEndpoint(2 * INVOICES_PAGE_SIZE);
    vi.stubGlobal('fetch', fetchMock);

    await buildClient().getSalaryInvoices();

    for (const call of [0, 1]) {
      expect(requestedHeaders(fetchMock, call)['x-version']).toBe('2026-01-01');
    }
  });

  it('pins the payment breakdown to 2026-01-01', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await buildClient().getPaymentBreakdown('payment-1');

    expect(requestedUrl(fetchMock, 0).pathname).toMatch(/\/payments\/payment-1\/breakdown$/);
    expect(requestedHeaders(fetchMock, 0)['x-version']).toBe('2026-01-01');
  });

  it('pins the invoice download to 2026-01-01, but not the file request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ data: { id: 'invoice-1', url: 'https://files.example.com/invoice-1.pdf' } }),
      )
      .mockResolvedValueOnce(new Response('%PDF-1.4', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await buildClient().getSalaryInvoiceFile('invoice-1');

    expect(requestedHeaders(fetchMock, 0)['x-version']).toBe('2026-01-01');
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://files.example.com/invoice-1.pdf');
    expect(requestedHeaders(fetchMock, 1)).not.toHaveProperty('x-version');
  });

  it('does not pin the unversioned contract endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: {} }));
    vi.stubGlobal('fetch', fetchMock);

    await buildClient()
      .getContractDetails('contract-1')
      .catch(() => undefined);

    expect(requestedHeaders(fetchMock, 0)).toHaveProperty('authorization', 'Bearer test-token');
    expect(requestedHeaders(fetchMock, 0)).not.toHaveProperty('x-version');
  });
});

describe('DeelClientProvider request resilience', () => {
  it('fails immediately on a 4xx with the endpoint and status, not the response body', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('secret response body', { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);

    const reason = await failureReason(buildClient().getPaymentReceipts());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(reason).toContain('GET /payments');
    expect(reason).toContain('HTTP 400');
    expect(reason).not.toContain('secret response body');
  });

  it('retries a 429 after Retry-After and then succeeds', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('slow down', { status: 429, headers: { 'retry-after': '2' } }),
      )
      .mockResolvedValueOnce(
        jsonResponse(receiptsPage(['r-1'], { next_cursor: null, has_more: false })),
      );
    vi.stubGlobal('fetch', fetchMock);

    const settled = buildClient().getPaymentReceipts().then(value => ({ value }));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const { value } = await settled;
    expect(value).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a 5xx up to the attempt limit, then fails with the endpoint and status', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    const settled = failureReason(buildClient().getPaymentReceipts());
    await vi.advanceTimersByTimeAsync(
      DEEL_RETRY_BASE_DELAY_MS + DEEL_RETRY_BASE_DELAY_MS * 2 + 10,
    );
    const reason = await settled;

    expect(fetchMock).toHaveBeenCalledTimes(DEEL_MAX_ATTEMPTS);
    expect(reason).toContain('GET /payments');
    expect(reason).toContain('HTTP 503');
  });

  it('retries a network error and then succeeds', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(
        jsonResponse(receiptsPage(['r-1'], { next_cursor: null, has_more: false })),
      );
    vi.stubGlobal('fetch', fetchMock);

    const settled = buildClient().getPaymentReceipts().then(value => ({ value }));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(DEEL_RETRY_BASE_DELAY_MS);
    const { value } = await settled;
    expect(value).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('times out a body read, retries, and fails naming the endpoint', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      const signal = init?.signal;
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () =>
          new Promise((_, reject) => {
            signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const settled = failureReason(buildClient().getPaymentReceipts());
    await vi.advanceTimersByTimeAsync(
      DEEL_REQUEST_TIMEOUT_MS * DEEL_MAX_ATTEMPTS + DEEL_RETRY_BASE_DELAY_MS * 4,
    );
    const reason = await settled;

    expect(fetchMock).toHaveBeenCalledTimes(DEEL_MAX_ATTEMPTS);
    expect(reason).toContain('GET /payments');
    expect(reason).toContain('timed out');
  });
});
