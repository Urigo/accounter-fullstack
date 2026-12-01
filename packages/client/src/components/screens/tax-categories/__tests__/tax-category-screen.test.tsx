import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoryScreen } from '../tax-category.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, useLoaderDataMock, revalidateMock, pagePropsMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  useLoaderDataMock: vi.fn(),
  revalidateMock: vi.fn(),
  pagePropsMock: vi.fn(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

// Routing is real; only what needs a data router (loader data, revalidation) is stood in for.
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useLoaderData: useLoaderDataMock,
  useRevalidator: () => ({ revalidate: revalidateMock, state: 'idle' }),
}));

/** The page has its own tests; here only the props the screen hands it matter */
vi.mock('@/components/tax-category/index.js', () => ({
  TaxCategoryPage: (props: unknown) => {
    pagePropsMock(props);
    return null;
  },
}));

vi.mock('../../../common/index.js', () => ({ AccounterLoader: () => 'loading' }));

type PageProps = { data: { id: string }; onSaved: () => void };

const lastProps = (): PageProps => pagePropsMock.mock.lastCall![0] as PageProps;

/** Shows where the router is, as text */
function LocationProbe() {
  const { pathname, search } = useLocation();
  return `${pathname}${search}`;
}

describe('TaxCategoryScreen', () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetchTaxCategoryMock = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useQueryMock.mockReset();
    useLoaderDataMock.mockReset();
    revalidateMock.mockReset().mockResolvedValue(undefined);
    fetchTaxCategoryMock.mockReset();
    pagePropsMock.mockReset();
    useQueryMock.mockReturnValue([{ data: undefined, fetching: false }, fetchTaxCategoryMock]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (url = '/tax-categories/tax-category-1'): void => {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/tax-categories/:taxCategoryId" element={<TaxCategoryScreen />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
  };

  describe('with loader data', () => {
    it('renders the loader data and does not fetch', () => {
      useLoaderDataMock.mockReturnValue({
        financialEntity: { __typename: 'TaxCategory', id: 'from-loader' },
      });

      render();

      expect(lastProps().data).toEqual({ __typename: 'TaxCategory', id: 'from-loader' });
      expect(useQueryMock).toHaveBeenCalledWith(expect.objectContaining({ pause: true }));
    });

    it('re-runs the route loader when the page reports a save', async () => {
      useLoaderDataMock.mockReturnValue({
        financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1' },
      });
      render();

      await act(async () => lastProps().onSaved());

      expect(revalidateMock).toHaveBeenCalledTimes(1);
      expect(fetchTaxCategoryMock).not.toHaveBeenCalled();
    });
  });

  describe('without loader data', () => {
    beforeEach(() => {
      useLoaderDataMock.mockReturnValue(undefined);
    });

    it('fetches the tax category itself and renders it', () => {
      useQueryMock.mockReturnValue([
        {
          data: { financialEntity: { __typename: 'TaxCategory', id: 'from-query' } },
          fetching: false,
        },
        fetchTaxCategoryMock,
      ]);

      render();

      expect(useQueryMock).toHaveBeenCalledWith(
        expect.objectContaining({
          pause: false,
          variables: { taxCategoryId: 'tax-category-1' },
        }),
      );
      expect(lastProps().data).toEqual({ __typename: 'TaxCategory', id: 'from-query' });
    });

    it('shows a loader while fetching', () => {
      useQueryMock.mockReturnValue([{ data: undefined, fetching: true }, fetchTaxCategoryMock]);

      render();

      expect(container.textContent).toBe('loading');
    });

    it('refetches through urql with network-only after a save, not by revalidating', async () => {
      useQueryMock.mockReturnValue([
        {
          data: { financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1' } },
          fetching: false,
        },
        fetchTaxCategoryMock,
      ]);
      render();

      await act(async () => lastProps().onSaved());

      expect(fetchTaxCategoryMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
      expect(revalidateMock).not.toHaveBeenCalled();
    });

    it('goes to the business page when the id is a business, without the tab', () => {
      useQueryMock.mockReturnValue([
        {
          data: { financialEntity: { __typename: 'LtdFinancialEntity', id: 'tax-category-1' } },
          fetching: false,
        },
        fetchTaxCategoryMock,
      ]);

      render('/tax-categories/tax-category-1?tab=details');

      expect(pagePropsMock).not.toHaveBeenCalled();
      expect(container.textContent).toBe('/businesses/tax-category-1');
    });

    it('says so when there is no such entity', () => {
      useQueryMock.mockReturnValue([
        { data: { financialEntity: null }, fetching: false },
        fetchTaxCategoryMock,
      ]);

      render();

      expect(container.textContent).toBe('Tax category not found');
    });
  });
});
