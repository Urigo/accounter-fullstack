import type { LoaderFunctionArgs } from 'react-router-dom';
import { CombinedError } from 'urql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoryScreenDocument } from '../../../gql/graphql.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../providers/urql-error-handler.js';
import { taxCategoryLoader } from '../tax-category-loader.js';

const { queryMock } = vi.hoisted(() => ({
  queryMock: vi.fn<(...args: unknown[]) => { toPromise: () => Promise<unknown> }>(),
}));

vi.mock('../../../providers/urql.js', () => ({
  getUrqlClient: () => ({ query: queryMock }),
}));

const TAX_CATEGORY_DATA = {
  financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1', name: 'Office supplies' },
};

function answer(result: unknown): void {
  queryMock.mockReturnValue({ toPromise: () => Promise.resolve(result) });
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
    queryMock.mockReset();
  });

  it('asks for the financial entity under the id in the path', async () => {
    answer({ data: TAX_CATEGORY_DATA });

    await runLoader({ taxCategoryId: 'tax-category-1' });

    expect(queryMock).toHaveBeenCalledExactlyOnceWith(
      TaxCategoryScreenDocument,
      { taxCategoryId: 'tax-category-1' },
      expect.anything(),
    );
  });

  // The error boundary reports every failure, and a miss is a page, so no toast on top of it.
  it('keeps the global error toast off its query', async () => {
    answer({ data: TAX_CATEGORY_DATA });

    await runLoader({ taxCategoryId: 'tax-category-1' });

    expect(queryMock.mock.calls[0]![2]).toBe(SUPPRESS_ERROR_TOAST_CONTEXT);
  });

  it('returns the data for a tax category', async () => {
    answer({ data: TAX_CATEGORY_DATA });

    await expect(runLoader({ taxCategoryId: 'tax-category-1' })).resolves.toBe(TAX_CATEGORY_DATA);
  });

  it('throws a 404 response when there is no such financial entity', async () => {
    answer({ data: { financialEntity: null } });

    const thrown = await rejection(runLoader({ taxCategoryId: 'missing' }));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(404);
  });

  it('throws a 404 response when the server reports the id as NOT_FOUND', async () => {
    answer({
      data: null,
      error: new CombinedError({
        graphQLErrors: [
          { message: 'not found', path: ['financialEntity'], extensions: { code: 'NOT_FOUND' } },
        ],
      }),
    });

    const thrown = await rejection(runLoader({ taxCategoryId: 'missing' }));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(404);
  });

  it('throws the error itself when NOT_FOUND comes from somewhere other than the entity', async () => {
    const error = new CombinedError({
      graphQLErrors: [
        { message: 'not found', path: ['financialEntity', 'sortCode'], extensions: { code: 'NOT_FOUND' } },
      ],
    });
    answer({ data: null, error });

    expect(await rejection(runLoader({ taxCategoryId: 'tax-category-1' }))).toBe(error);
  });

  it('redirects the id of a business to the business page, without the tab', async () => {
    answer({
      data: {
        financialEntity: { __typename: 'LtdFinancialEntity', id: 'business-1', name: 'Acme' },
      },
    });

    const thrown = await rejection(
      runLoader({ taxCategoryId: 'business-1' }, '/tax-categories/business-1?tab=details'),
    );

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe('/businesses/business-1');
  });

  it('throws the error itself, not a 404, when the request failed', async () => {
    const error = new CombinedError({ networkError: new Error('offline') });
    answer({ data: undefined, error });

    expect(await rejection(runLoader({ taxCategoryId: 'tax-category-1' }))).toBe(error);
  });

  it('throws a 400 response when the id is missing from the path', async () => {
    const thrown = await rejection(runLoader({}));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });
});
