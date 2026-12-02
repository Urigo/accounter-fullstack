import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessScreen } from '../business.js';

const { useQueryMock, useLoaderDataMock, revalidateMock, businessPropsMock, mountMock } = vi.hoisted(() => ({
  mountMock: vi.fn<(id: string) => void>(),
  useQueryMock: vi.fn(),
  useLoaderDataMock: vi.fn(),
  revalidateMock: vi.fn(),
  businessPropsMock: vi.fn(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

// Routing is real; only what needs a data router (loader data, revalidation) is stood in for.
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useLoaderData: useLoaderDataMock,
  useRevalidator: () => ({ revalidate: revalidateMock, state: 'idle' }),
}));

/** The page has its own tests; here only the props the screen hands it matter */
vi.mock('@/components/business/index.js', () => ({
  default: (props: { data: { id: string } }) => {
    businessPropsMock(props);
    // Runs once per instance, so it counts how often the page was mounted afresh
    useEffect(() => mountMock(props.data.id), []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
  },
}));

vi.mock('../../../common/index.js', () => ({ AccounterLoader: () => 'loading' }));

type BusinessProps = { data: { id: string }; refetchBusiness: () => Promise<void> };

/** Shows where the router is, as text */
function LocationProbe() {
  const { pathname, search } = useLocation();
  return `${pathname}${search}`;
}

const lastProps = (): BusinessProps => businessPropsMock.mock.lastCall![0] as BusinessProps;

describe('BusinessScreen', () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetchBusinessMock = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useQueryMock.mockReset();
    useLoaderDataMock.mockReset();
    revalidateMock.mockReset().mockResolvedValue(undefined);
    fetchBusinessMock.mockReset();
    businessPropsMock.mockReset();
    mountMock.mockReset();
    useQueryMock.mockReturnValue([{ data: undefined, fetching: false }, fetchBusinessMock]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (url = '/businesses/business-1'): void => {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/businesses/:businessId" element={<BusinessScreen />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
  };

  describe('with loader data', () => {
    beforeEach(() => {
      useLoaderDataMock.mockReturnValue({ financialEntity: { __typename: 'LtdFinancialEntity', id: 'from-loader' } });
    });

    it('renders the loader data and does not fetch', () => {
      render();

      expect(lastProps().data).toEqual({ __typename: 'LtdFinancialEntity', id: 'from-loader' });
      expect(useQueryMock).toHaveBeenCalledWith(expect.objectContaining({ pause: true }));
    });

    it('mounts the page afresh for another business, but not for a reload of the same one', () => {
      const load = (id: string): void => {
        useLoaderDataMock.mockReturnValue({ financialEntity: { __typename: 'LtdFinancialEntity', id } });
        render();
      };

      load('business-1');
      load('business-1');
      expect(mountMock.mock.calls).toEqual([['business-1']]);

      load('business-2');
      expect(mountMock.mock.calls).toEqual([['business-1'], ['business-2']]);
    });

    it('refetches by revalidating the route, not through urql', async () => {
      render();

      await lastProps().refetchBusiness();

      expect(revalidateMock).toHaveBeenCalledTimes(1);
      expect(fetchBusinessMock).not.toHaveBeenCalled();
    });
  });

  describe('without loader data', () => {
    beforeEach(() => {
      useLoaderDataMock.mockReturnValue(undefined);
      useQueryMock.mockReturnValue([
        { data: { financialEntity: { __typename: 'LtdFinancialEntity', id: 'from-query' } }, fetching: false },
        fetchBusinessMock,
      ]);
    });

    it('fetches the business itself and renders it', () => {
      render();

      expect(useQueryMock).toHaveBeenCalledWith(
        expect.objectContaining({ pause: false, variables: { businessId: 'business-1' } }),
      );
      expect(lastProps().data).toEqual({ __typename: 'LtdFinancialEntity', id: 'from-query' });
    });

    it('refetches through urql with network-only, not by revalidating', async () => {
      render();

      await lastProps().refetchBusiness();

      expect(fetchBusinessMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
      expect(revalidateMock).not.toHaveBeenCalled();
    });

    it('goes to the tax category page when the id is a tax category', () => {
      useQueryMock.mockReturnValue([
        { data: { financialEntity: { __typename: 'TaxCategory', id: 'business-1' } }, fetching: false },
        fetchBusinessMock,
      ]);

      render('/businesses/business-1?tab=details&page=2');

      expect(container.textContent).toBe('/tax-categories/business-1?tab=details');
      expect(businessPropsMock).not.toHaveBeenCalled();
    });

    it('drops a tab the tax category page does not have', () => {
      useQueryMock.mockReturnValue([
        { data: { financialEntity: { __typename: 'TaxCategory', id: 'business-1' } }, fetching: false },
        fetchBusinessMock,
      ]);

      render('/businesses/business-1?tab=contact');

      expect(container.textContent).toBe('/tax-categories/business-1');
    });
  });
});
