import type { LoaderFunctionArgs } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { businessQuery } from '../../../components/screens/businesses/business.js';
import { FAILURE_REPORTED_BY_CALLER } from '../../../relay/network.js';
import { businessLoader } from '../business-loader.js';

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ fetchSectionQuery: fetchMock }));

const { canSendMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('../../../providers/urql.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../providers/urql.js')>()),
  canSendAuthenticatedRequests: canSendMock,
}));

const DATA = {
  financialEntity: { __typename: 'LtdFinancialEntity', id: 'business-1' },
};

/** The error Relay fails a response without data with: it carries the response's errors. */
function noDataError(errors: unknown[]): Error {
  return Object.assign(new Error('No data returned for operation'), { source: { errors } });
}

const runLoader = (params: Record<string, string | undefined>, path = '/businesses/x') =>
  businessLoader({
    params,
    request: new Request(`http://localhost${path}`),
  } as unknown as LoaderFunctionArgs);

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('The loader resolved');
}

describe('businessLoader', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    canSendMock.mockReset();
    canSendMock.mockResolvedValue(true);
  });

  // The error boundary reports every failure, and a miss is a page, so no toast on top of either.
  it('asks Relay for the financial entity under the id in the path, reporting failures itself', async () => {
    fetchMock.mockResolvedValue(DATA);

    await runLoader({ businessId: 'business-1' });

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      businessQuery,
      { businessId: 'business-1' },
      FAILURE_REPORTED_BY_CALLER,
    );
  });

  it('sends the query only once a request can carry the sign-in token', async () => {
    let tokenReady: (value: boolean) => void = () => {};
    canSendMock.mockReturnValue(new Promise<boolean>(resolve => (tokenReady = resolve)));
    fetchMock.mockResolvedValue(DATA);

    const loading = runLoader({ businessId: 'business-1' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetchMock).not.toHaveBeenCalled();

    tokenReady(true);
    await expect(loading).resolves.toBe(DATA);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('still sends the query without a session, which starts the login as before', async () => {
    canSendMock.mockResolvedValue(false);
    fetchMock.mockResolvedValue(DATA);

    await expect(runLoader({ businessId: 'business-1' })).resolves.toBe(DATA);
  });

  it('returns the data for a business', async () => {
    fetchMock.mockResolvedValue(DATA);

    await expect(runLoader({ businessId: 'business-1' })).resolves.toBe(DATA);
  });

  it('redirects the id of a tax category to the tax category page, without the tab', async () => {
    fetchMock.mockResolvedValue({ financialEntity: { __typename: 'TaxCategory', id: 'x' } });

    const thrown = await rejection(runLoader({ businessId: 'x' }, '/businesses/x?tab=contact'));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe('/tax-categories/x');
  });

  it('throws a 404 response when there is no such financial entity', async () => {
    fetchMock.mockResolvedValue({ financialEntity: null });

    const thrown = await rejection(runLoader({ businessId: 'missing' }));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(404);
  });

  it('throws a 404 response when the server reports the id as NOT_FOUND', async () => {
    fetchMock.mockRejectedValue(
      noDataError([
        { message: 'not found', path: ['financialEntity'], extensions: { code: 'NOT_FOUND' } },
      ]),
    );

    const thrown = await rejection(runLoader({ businessId: 'missing' }));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(404);
  });

  it('throws the error itself when NOT_FOUND comes from somewhere other than the entity', async () => {
    const error = noDataError([
      {
        message: 'not found',
        path: ['financialEntity', 'name'],
        extensions: { code: 'NOT_FOUND' },
      },
    ]);
    fetchMock.mockRejectedValue(error);

    expect(await rejection(runLoader({ businessId: 'business-1' }))).toBe(error);
  });

  it('throws the error itself, not a 404, when the request failed', async () => {
    const error = new Error('offline');
    fetchMock.mockRejectedValue(error);

    expect(await rejection(runLoader({ businessId: 'business-1' }))).toBe(error);
  });

  it('throws a 400 response when the id is missing from the path', async () => {
    const thrown = await rejection(runLoader({}));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
