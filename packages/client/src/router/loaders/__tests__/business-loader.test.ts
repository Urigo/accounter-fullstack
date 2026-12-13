import type { LoaderFunctionArgs } from 'react-router-dom';
import { CombinedError } from 'urql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessScreenDocument } from '../../../gql/graphql.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../providers/urql-error-handler.js';
import { businessLoader } from '../business-loader.js';

const { queryMock } = vi.hoisted(() => ({
  queryMock: vi.fn<(...args: unknown[]) => { toPromise: () => Promise<unknown> }>(),
}));

vi.mock('../../../providers/urql.js', () => ({
  getUrqlClient: () => ({ query: queryMock }),
}));

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }));

vi.mock('sonner', () => ({ toast: { error: toastErrorMock } }));

const BUSINESS_DATA = {
  financialEntity: { __typename: 'LtdFinancialEntity', id: 'business-1' },
};

function answer(result: unknown): void {
  queryMock.mockReturnValue({ toPromise: () => Promise.resolve(result) });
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
    queryMock.mockReset();
    toastErrorMock.mockReset();
  });

  it('asks for the financial entity under the id in the path, without the error toast', async () => {
    answer({ data: BUSINESS_DATA });

    await runLoader({ businessId: 'business-1' });

    expect(queryMock).toHaveBeenCalledExactlyOnceWith(
      BusinessScreenDocument,
      { businessId: 'business-1' },
      SUPPRESS_ERROR_TOAST_CONTEXT,
    );
  });

  it('returns the data for a business', async () => {
    answer({ data: BUSINESS_DATA });

    await expect(runLoader({ businessId: 'business-1' })).resolves.toBe(BUSINESS_DATA);
  });

  // A nested field can fail (a suggestion naming a deleted tag) while the entity itself loads.
  it('returns the data, and reports the error with a toast, when only a nested field failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answer({
      data: BUSINESS_DATA,
      error: new CombinedError({
        graphQLErrors: [{ message: 'Tag not found', path: ['financialEntity', 'suggestions'] }],
      }),
    });

    await expect(runLoader({ businessId: 'business-1' })).resolves.toBe(BUSINESS_DATA);
    expect(toastErrorMock).toHaveBeenCalledWith(
      'Operation Error',
      expect.objectContaining({ description: 'Tag not found' }),
    );
  });

  it('redirects the id of a tax category to the tax category page, without the tab', async () => {
    answer({ data: { financialEntity: { __typename: 'TaxCategory', id: 'x' } } });

    const thrown = await rejection(runLoader({ businessId: 'x' }, '/businesses/x?tab=contact'));

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe('/tax-categories/x');
  });

  it('throws a 404 response when there is no such financial entity', async () => {
    answer({ data: { financialEntity: null } });

    const thrown = await rejection(runLoader({ businessId: 'missing' }));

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

    const thrown = await rejection(runLoader({ businessId: 'missing' }));

    expect((thrown as Response).status).toBe(404);
  });

  it('throws the error itself, not a 404, when the request failed', async () => {
    const error = new CombinedError({ networkError: new Error('offline') });
    answer({ data: undefined, error });

    expect(await rejection(runLoader({ businessId: 'business-1' }))).toBe(error);
  });

  it('throws a 400 response when the id is missing from the path', async () => {
    const thrown = await rejection(runLoader({}));

    expect((thrown as Response).status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });
});
