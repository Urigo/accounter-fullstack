import type { LoaderFunctionArgs } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { businessQuery } from '../../../components/screens/businesses/business.js';
import { REMEMBERED_USER_CONTEXT_KEY } from '../../../helpers/remembered-user-context.js';
import { FAILURE_REPORTED_BY_CALLER } from '../../../relay/network.js';
import { businessLoader } from '../business-loader.js';

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ fetchSectionQuery: fetchMock }));

const { canSendMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
}));

const { landingMock, readContextMock } = vi.hoisted(() => ({
  landingMock: vi.fn<(...args: unknown[]) => Promise<unknown> | null>(),
  readContextMock: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('../../../components/screens/businesses/business.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../components/screens/businesses/business.js')>()),
  prefetchBusinessLandingTab: landingMock,
}));

vi.mock('../root-loader.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../root-loader.js')>()),
  readLoaderUserContext: readContextMock,
}));

const USER_CONTEXT = { activeReadScope: ['owner-1'], adminBusinessId: 'owner-1' };

/** Lets the loader's dynamic imports and the promises it chains settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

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
    landingMock.mockReset();
    landingMock.mockReturnValue(null);
    readContextMock.mockReset();
    readContextMock.mockResolvedValue(USER_CONTEXT);
    localStorage.clear();
  });

  const remember = (context: unknown, scope = '') =>
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, JSON.stringify({ scope, context }));

  it('starts the tab prefetch with the remembered user context, without waiting for a new one', async () => {
    const remembered = { activeReadScope: ['owner-2'], adminBusinessId: 'owner-2' };
    remember(remembered);
    // The user context is still on its way.
    readContextMock.mockReturnValue(new Promise(() => {}));
    fetchMock.mockReturnValue(new Promise(() => {}));

    void runLoader({ businessId: 'business-1' }, '/businesses/x?tab=ledger');
    await settle();

    expect(landingMock).toHaveBeenCalledOnce();
    expect(landingMock.mock.calls[0][2]).toEqual(remembered);
    expect(readContextMock).not.toHaveBeenCalled();
  });

  it('waits for the user context when the remembered one was read in another business scope', async () => {
    remember({ activeReadScope: ['owner-2'], adminBusinessId: 'owner-2' }, 'owner-2');
    fetchMock.mockReturnValue(new Promise(() => {}));

    void runLoader({ businessId: 'business-1' }, '/businesses/x?tab=ledger');
    await settle();

    expect(landingMock).toHaveBeenCalledOnce();
    expect(landingMock.mock.calls[0][2]).toBe(USER_CONTEXT);
  });

  it('starts no tab prefetch from a remembered context when a request cannot carry credentials', async () => {
    remember(USER_CONTEXT);
    canSendMock.mockResolvedValue(false);
    fetchMock.mockResolvedValue(DATA);

    await runLoader({ businessId: 'business-1' }, '/businesses/x?tab=ledger');
    await settle();

    expect(landingMock).not.toHaveBeenCalled();
  });

  it('ignores a remembered context it cannot read', async () => {
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, '{not json');
    fetchMock.mockReturnValue(new Promise(() => {}));

    void runLoader({ businessId: 'business-1' }, '/businesses/x?tab=ledger');
    await settle();

    expect(landingMock.mock.calls[0][2]).toBe(USER_CONTEXT);
  });

  it('starts the prefetch of the tab in the URL beside the page query, with the user context', async () => {
    // The page query has not answered: the tab's prefetch must not wait for it.
    fetchMock.mockReturnValue(new Promise(() => {}));

    void runLoader({ businessId: 'business-1' }, '/businesses/x?tab=balance&year=2025');
    await settle();

    expect(landingMock).toHaveBeenCalledOnce();
    const [id, searchParams, context] = landingMock.mock.calls[0];
    expect(id).toBe('business-1');
    expect((searchParams as URLSearchParams).get('tab')).toBe('balance');
    expect((searchParams as URLSearchParams).get('year')).toBe('2025');
    expect(context).toBe(USER_CONTEXT);
  });

  it('starts no tab prefetch without a user context', async () => {
    readContextMock.mockResolvedValue(null);
    fetchMock.mockResolvedValue(DATA);

    await runLoader({ businessId: 'business-1' }, '/businesses/x?tab=ledger');
    await settle();

    expect(landingMock).not.toHaveBeenCalled();
  });

  it('still loads the page when the tab prefetch fails', async () => {
    landingMock.mockImplementation(() => {
      throw new Error('prefetch failed');
    });
    fetchMock.mockResolvedValue(DATA);

    await expect(runLoader({ businessId: 'business-1' }, '/businesses/x?tab=charges')).resolves.toBe(DATA);
    await settle();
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
