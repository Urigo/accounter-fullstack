import type { LoaderFunctionArgs } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { taxCategoryQuery } from '../../../components/screens/tax-categories/tax-category.js';
import { FAILURE_REPORTED_BY_CALLER } from '../../../relay/network.js';
import { taxCategoryLoader } from '../tax-category-loader.js';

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
  financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1', name: 'Office supplies' },
};

/** The error Relay fails a response without data with: it carries the response's errors. */
function noDataError(errors: unknown[]): Error {
  return Object.assign(new Error('No data returned for operation'), { source: { errors } });
}

const runLoader = (params: Record<string, string | undefined>, path = '/tax-categories/x') =>
  taxCategoryLoader({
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

describe('taxCategoryLoader', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    canSendMock.mockReset();
    canSendMock.mockResolvedValue(true);
  });

  // The error boundary reports every failure, and a miss is a page, so no toast on top of either.
  it('asks Relay for the financial entity under the id in the path, reporting failures itself', async () => {
    fetchMock.mockResolvedValue(DATA);

    await runLoader({ taxCategoryId: 'tax-category-1' });

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      taxCategoryQuery,
      { taxCategoryId: 'tax-category-1' },
      FAILURE_REPORTED_BY_CALLER,
    );
  });

  it('returns the data for a tax category', async () => {
    fetchMock.mockResolvedValue(DATA);

    await expect(runLoader({ taxCategoryId: 'tax-category-1' })).resolves.toBe(DATA);
  });

  it('redirects the id of a business to the business page, without the tab', async () => {
    fetchMock.mockResolvedValue({
      financialEntity: { __typename: 'LtdFinancialEntity', id: 'x', name: 'Acme' },
    });

    const thrown = await rejection(
      runLoader({ taxCategoryId: 'x' }, '/tax-categories/x?tab=details'),
    );

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe('/businesses/x');
  });

  it('throws a 404 response when there is no such financial entity', async () => {
    fetchMock.mockResolvedValue({ financialEntity: null });

    const thrown = await rejection(runLoader({ taxCategoryId: 'missing' }));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(404);
  });

  it('throws a 404 response when the server reports the id as NOT_FOUND', async () => {
    fetchMock.mockRejectedValue(
      noDataError([
        { message: 'not found', path: ['financialEntity'], extensions: { code: 'NOT_FOUND' } },
      ]),
    );

    const thrown = await rejection(runLoader({ taxCategoryId: 'missing' }));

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

    expect(await rejection(runLoader({ taxCategoryId: 'tax-category-1' }))).toBe(error);
  });

  it('throws the error itself, not a 404, when the request failed', async () => {
    const error = new Error('offline');
    fetchMock.mockRejectedValue(error);

    expect(await rejection(runLoader({ taxCategoryId: 'tax-category-1' }))).toBe(error);
  });

  it('throws a 400 response when the id is missing from the path', async () => {
    const thrown = await rejection(runLoader({}));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
