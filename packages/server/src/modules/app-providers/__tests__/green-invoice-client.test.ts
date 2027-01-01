import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';

const { createGreenInvoiceSdkMock } = vi.hoisted(() => ({
  createGreenInvoiceSdkMock: vi.fn(() => ({})),
}));

vi.mock('@accounter/green-invoice-graphql', async importOriginal => ({
  ...(await importOriginal<typeof import('@accounter/green-invoice-graphql')>()),
  createGreenInvoiceSdk: createGreenInvoiceSdkMock,
}));

const { GreenInvoiceClientProvider, upstreamErrorDetails } = await import(
  '../green-invoice-client.js'
);
const { GreenInvoiceTokenCacheProvider } = await import('../green-invoice-token-cache.js');

describe('GreenInvoiceClientProvider', () => {
  it('builds the SDK with the token-cache epoch read before the credentials', async () => {
    const tokenCache = new GreenInvoiceTokenCacheProvider();
    const epochBefore = tokenCache.epoch;
    const credentialsProvider = {
      // the credentials are removed or replaced by another operation while they are being read
      getGreenInvoiceCredentials: vi.fn(async () => {
        tokenCache.invalidate('gi-id');
        return { id: 'gi-id', secret: 'gi-secret' };
      }),
    } as unknown as ProviderCredentialsProvider;

    const provider = new GreenInvoiceClientProvider(
      {} as AdminContextProvider,
      credentialsProvider,
      tokenCache,
    );
    await provider.getSDK();

    expect(tokenCache.epoch).toBeGreaterThan(epochBefore);
    expect(createGreenInvoiceSdkMock).toHaveBeenCalledExactlyOnceWith({
      id: 'gi-id',
      secret: 'gi-secret',
      tokenCache,
      epoch: epochBefore,
    });
  });
});

/** What `@graphql-mesh/transport-rest` throws for a non-2xx response. */
function upstreamHttpError(status: number, body: unknown) {
  return new GraphQLError(
    `Upstream HTTP Error: ${status}, Could not invoke operation PUT /clients/{args.id}`,
    {
      extensions: {
        code: 'DOWNSTREAM_SERVICE_ERROR',
        request: { url: 'https://api.greeninvoice.co.il/api/v1/clients/gi-1', method: 'PUT' },
        response: { status, statusText: 'Bad Request', headers: {}, body },
      },
    },
  );
}

describe('upstreamErrorDetails', () => {
  it("reads the status and Green Invoice's own code and message", () => {
    const error = upstreamHttpError(400, { errorCode: 1110, errorMessage: 'Invalid tax id' });

    expect(upstreamErrorDetails(error)).toEqual({
      status: 400,
      upstreamCode: 1110,
      upstreamMessage: 'Invalid tax id',
    });
  });

  it('finds the response inside an AggregateError and through a cause', () => {
    const inner = upstreamHttpError(400, { errorCode: 1110, errorMessage: 'Invalid tax id' });
    const wrapped = new Error('wrapped', { cause: new AggregateError([new Error('other'), inner]) });

    expect(upstreamErrorDetails(wrapped)?.upstreamMessage).toBe('Invalid tax id');
  });

  it('masks client data and caps the upstream message', () => {
    const error = upstreamHttpError(400, {
      errorCode: 1110,
      errorMessage: `Tax id 512345678 already used by client@example.com ${'x'.repeat(300)}`,
    });

    const message = upstreamErrorDetails(error)?.upstreamMessage ?? '';

    expect(message).toMatch(/^Tax id \[number\] already used by \[email\] x+…$/);
    expect(message).not.toContain('512345678');
    expect(message.length).toBeLessThanOrEqual(201);
  });

  it('is null for an error with no upstream response', () => {
    expect(upstreamErrorDetails(new Error('fetch failed'))).toBeNull();
  });
});

describe('GreenInvoiceClientProvider failures', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs a failed client update once, with the upstream reason and no response body', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    createGreenInvoiceSdkMock.mockReturnValueOnce({
      updateClient_mutation: vi.fn(async () => {
        throw upstreamHttpError(400, {
          errorCode: 1110,
          errorMessage: 'Invalid tax id',
          echoed: 'client details',
        });
      }),
    } as never);
    const provider = new GreenInvoiceClientProvider(
      {} as AdminContextProvider,
      {
        getGreenInvoiceCredentials: vi.fn(async () => ({ id: 'gi-id', secret: 'gi-secret' })),
      } as unknown as ProviderCredentialsProvider,
      new GreenInvoiceTokenCacheProvider(),
      {
        requestLog: { operationName: 'UpdateClient', requestId: 'req-1' },
      } as unknown as GraphQLModules.GlobalContext,
    );

    await expect(provider.updateClient({ id: 'gi-1', input: { name: 'Client' } })).rejects.toThrow(
      'Green Invoice Update Client error: Invalid tax id',
    );

    const lines = stdout.mock.calls.map(([chunk]) => String(chunk));
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('client details');
    expect(JSON.parse(lines[0])).toMatchObject({
      msg: 'green-invoice-call-failed',
      level: 'error',
      greenInvoiceCall: 'updateClient',
      greenInvoiceClientId: 'gi-1',
      status: 400,
      upstreamCode: 1110,
      upstreamMessage: 'Invalid tax id',
      operationName: 'UpdateClient',
      requestId: 'req-1',
    });
  });

  /** A provider whose SDK is `sdk` (or whose credentials are missing when `credentials` is null). */
  function providerWith(sdk: object, credentials: object | null = { id: 'gi-id', secret: 's' }) {
    createGreenInvoiceSdkMock.mockReturnValue(sdk as never);
    return new GreenInvoiceClientProvider(
      {} as AdminContextProvider,
      {
        getGreenInvoiceCredentials: vi.fn(async () => credentials),
      } as unknown as ProviderCredentialsProvider,
      new GreenInvoiceTokenCacheProvider(),
    );
  }

  const logLines = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.map(([chunk]) => String(chunk));

  it('cleans a returned ErrorResponse like a thrown one, in the log and for the user', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const provider = providerWith({
      updateClient_mutation: vi.fn(async () => ({
        updateClient: {
          errorCode: 1110,
          errorMessage: 'Tax id 512345678 already used by jane@example.com',
        },
      })),
    });

    const error = (await provider
      .updateClient({ id: 'gi-1', input: { name: 'Client' } })
      .catch((e: unknown) => e)) as Error;

    expect(error.message).toBe(
      'Green Invoice Update Client error: Tax id [number] already used by [email]',
    );
    const lines = logLines(stdout);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toMatch(/512345678|jane@example\.com/);
    expect(JSON.parse(lines[0])).toMatchObject({
      status: null,
      upstreamCode: 1110,
      upstreamMessage: 'Tax id [number] already used by [email]',
    });
  });

  it('keeps the name and code of a network failure, but no cause message', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const socketError = Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), {
      code: 'ECONNREFUSED',
    });
    const tokenError = new Error('Failed to obtain access token', {
      cause: new Error('Failed to obtain access token, status code: 400, response: {"x":"body"}'),
    });
    const provider = providerWith({
      updateClient_mutation: vi
        .fn()
        .mockRejectedValueOnce(new TypeError('fetch failed', { cause: socketError }))
        .mockRejectedValueOnce(tokenError),
    });

    await expect(provider.updateClient({ id: 'gi-1', input: { name: 'A' } })).rejects.toThrow();
    await expect(provider.updateClient({ id: 'gi-2', input: { name: 'B' } })).rejects.toThrow();

    const [network, token] = logLines(stdout);
    expect(JSON.parse(network)).toMatchObject({
      message: 'fetch failed',
      causes: [{ name: 'Error', code: 'ECONNREFUSED' }],
    });
    expect(network).not.toContain('10.0.0.1');
    expect(token).not.toContain('body');
  });

  it('logs a failed initialization once, however many callers share it', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const provider = providerWith({}, null);

    const [first, second] = await Promise.allSettled([provider.getSDK(), provider.getSDK()]);

    expect(first.status).toBe('rejected');
    expect(second.status).toBe('rejected');
    expect((first as PromiseRejectedResult).reason).toBe(
      (second as PromiseRejectedResult).reason,
    );
    expect(logLines(stdout)).toHaveLength(1);
  });
});

describe('GreenInvoiceClientProvider documentLoader', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function providerWithGetDocument(getDocument: (id: string) => Promise<unknown>) {
    createGreenInvoiceSdkMock.mockReturnValue({
      getDocument_query: vi.fn(async ({ id }: { id: string }) => ({
        getDocument: await getDocument(id),
      })),
    } as never);
    return new GreenInvoiceClientProvider(
      {} as AdminContextProvider,
      {
        getGreenInvoiceCredentials: vi.fn(async () => ({ id: 'gi-id', secret: 's' })),
      } as unknown as ProviderCredentialsProvider,
      new GreenInvoiceTokenCacheProvider(),
    );
  }

  function rateLimited() {
    return new GraphQLError(
      'Upstream HTTP Error: 429, Could not invoke operation GET /documents/{args.id}',
      { extensions: { response: { status: 429, headers: { 'retry-after': '1' }, body: '' } } },
    );
  }

  it('sends a page of document reads a few at a time, not all at once', async () => {
    let active = 0;
    let maxActive = 0;
    const provider = providerWithGetDocument(async id => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 1));
      active -= 1;
      return { id };
    });
    const ids = Array.from({ length: 20 }, (_, i) => `doc-${i}`);

    const documents = await Promise.all(ids.map(id => provider.documentLoader.load(id)));

    expect(documents.map(doc => doc?.id)).toEqual(ids);
    expect(maxActive).toBeGreaterThan(1);
    expect(maxActive).toBeLessThanOrEqual(4);
  });

  it('retries a rate-limited read instead of failing it', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const provider = providerWithGetDocument(async id => {
      calls += 1;
      if (calls === 1) {
        throw rateLimited();
      }
      return { id };
    });

    const loaded = provider.documentLoader.load('doc-1');
    await vi.advanceTimersByTimeAsync(1000);

    await expect(loaded).resolves.toEqual({ id: 'doc-1' });
    expect(calls).toBe(2);
  });

  it('fails only the document whose read failed, not the rest of the batch', async () => {
    const provider = providerWithGetDocument(async id => {
      if (id === 'doc-2') {
        throw new Error('Upstream HTTP Error: 404');
      }
      return { id };
    });

    const results = await Promise.allSettled(
      ['doc-1', 'doc-2', 'doc-3'].map(id => provider.documentLoader.load(id)),
    );

    expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
});

describe('GreenInvoiceClientProvider listNewestDocuments', () => {
  const setup = (answer: unknown) => {
    const searchDocuments_query = vi.fn(async (_args: unknown) => ({ searchDocuments: answer }));
    createGreenInvoiceSdkMock.mockReturnValue({ searchDocuments_query });
    const provider = new GreenInvoiceClientProvider(
      {} as AdminContextProvider,
      {
        getGreenInvoiceCredentials: async () => ({ id: 'gi-id', secret: 'gi-secret' }),
      } as unknown as ProviderCredentialsProvider,
      new GreenInvoiceTokenCacheProvider(),
    );
    return { provider, searchDocuments_query };
  };
  const created = (creationDate: number) => ({ id: `d${creationDate}`, creationDate });

  it('gives a page, and whether there are more', async () => {
    const few = setup({ items: [created(3), null, created(2)] });
    await expect(few.provider.listNewestDocuments()).resolves.toEqual({
      documents: [created(3), created(2)],
      isLastPage: true,
    });

    // Full, though one of them could not be read
    const full = setup({ items: [null, ...Array.from({ length: 99 }, () => created(1))] });
    const page = await full.provider.listNewestDocuments(2);
    expect(page.isLastPage).toBe(false);
    expect(page.documents).toHaveLength(99);
    expect(full.searchDocuments_query).toHaveBeenCalledExactlyOnceWith({
      input: { pageSize: 100, sort: 'creationDate', page: 2 },
    });
  });

  it.each([
    ['an error in place of the documents', { errorCode: 1, errorMessage: 'No' }, 'did not list'],
    ['nothing', null, 'did not list its documents'],
    ['the oldest first', { items: [created(1), created(2)] }, 'newest first'],
  ])('fails for %s', async (_, answer, message) => {
    await expect(setup(answer).provider.listNewestDocuments()).rejects.toThrow(message);
  });

  it('asks for the newest ones once in an operation', async () => {
    const { provider, searchDocuments_query } = setup({ items: [created(1)] });
    await Promise.all([provider.getNewestDocuments(), provider.getNewestDocuments()]);
    await expect(provider.getNewestDocuments()).resolves.toEqual([created(1)]);
    expect(searchDocuments_query).toHaveBeenCalledTimes(1);
  });
});
