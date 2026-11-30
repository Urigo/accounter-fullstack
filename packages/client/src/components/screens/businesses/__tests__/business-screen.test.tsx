import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessScreen } from '../business.js';

const { useQueryMock, useLoaderDataMock, revalidateMock, businessPropsMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  useLoaderDataMock: vi.fn(),
  revalidateMock: vi.fn(),
  businessPropsMock: vi.fn(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

vi.mock('react-router-dom', () => ({
  useParams: () => ({ businessId: 'business-1' }),
  useLoaderData: useLoaderDataMock,
  useRevalidator: () => ({ revalidate: revalidateMock, state: 'idle' }),
}));

/** The page has its own tests; here only the props the screen hands it matter */
vi.mock('@/components/business/index.js', () => ({
  default: (props: unknown) => {
    businessPropsMock(props);
    return null;
  },
}));

vi.mock('../../../common/index.js', () => ({ AccounterLoader: () => 'loading' }));

type BusinessProps = { data: { id: string }; refetchBusiness: () => Promise<void> };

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
    useQueryMock.mockReturnValue([{ data: undefined, fetching: false }, fetchBusinessMock]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (): void => {
    act(() => root.render(<BusinessScreen />));
  };

  describe('with loader data', () => {
    beforeEach(() => {
      useLoaderDataMock.mockReturnValue({ business: { id: 'from-loader' } });
    });

    it('renders the loader data and does not fetch', () => {
      render();

      expect(lastProps().data).toEqual({ id: 'from-loader' });
      expect(useQueryMock).toHaveBeenCalledWith(expect.objectContaining({ pause: true }));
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
        { data: { business: { id: 'from-query' } }, fetching: false },
        fetchBusinessMock,
      ]);
    });

    it('fetches the business itself and renders it', () => {
      render();

      expect(useQueryMock).toHaveBeenCalledWith(
        expect.objectContaining({ pause: false, variables: { businessId: 'business-1' } }),
      );
      expect(lastProps().data).toEqual({ id: 'from-query' });
    });

    it('refetches through urql with network-only, not by revalidating', async () => {
      render();

      await lastProps().refetchBusiness();

      expect(fetchBusinessMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
      expect(revalidateMock).not.toHaveBeenCalled();
    });
  });
});
