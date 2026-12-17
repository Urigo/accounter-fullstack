import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessScreen } from '../business.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useLoaderDataMock, useMirroredQueryMock, refetchMock, businessPropsMock, mountMock } = vi.hoisted(() => ({
  mountMock: vi.fn<(id: string) => void>(),
  useLoaderDataMock: vi.fn(),
  useMirroredQueryMock: vi.fn(),
  refetchMock: vi.fn<() => Promise<void>>(),
  businessPropsMock: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
  useLoaderData: useLoaderDataMock,
  useParams: () => ({
    businessId: (useLoaderDataMock() as { financialEntity: { id: string } }).financialEntity.id,
  }),
}));

// The page query is read from Relay's store; the loader's result stands in until it is there.
vi.mock('../../../../relay/mirrored-query.js', () => ({
  useMirroredQuery: (...args: unknown[]) => [{ data: useMirroredQueryMock(...args) }, refetchMock],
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

type BusinessProps = { data: { id: string }; refetchBusiness: () => Promise<void> };

const lastProps = (): BusinessProps => businessPropsMock.mock.lastCall![0] as BusinessProps;

describe('BusinessScreen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useLoaderDataMock.mockReset();
    useMirroredQueryMock.mockReset().mockReturnValue(undefined);
    refetchMock.mockReset().mockResolvedValue(undefined);
    businessPropsMock.mockReset();
    mountMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (): void => {
    act(() => root.render(<BusinessScreen />));
  };

  it('renders the loader data', () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: { __typename: 'LtdFinancialEntity', id: 'from-loader' },
    });

    render();

    expect(lastProps().data).toEqual({ __typename: 'LtdFinancialEntity', id: 'from-loader' });
  });

  it('mounts the page afresh for another business, but not for a reload of the same one', () => {
    const load = (id: string): void => {
      useLoaderDataMock.mockReturnValue({
        financialEntity: { __typename: 'LtdFinancialEntity', id },
      });
      render();
    };

    load('business-1');
    load('business-1');
    expect(mountMock.mock.calls).toEqual([['business-1']]);

    load('business-2');
    expect(mountMock.mock.calls).toEqual([['business-1'], ['business-2']]);
  });

  it('reads the page query with the id in the URL, and shows what the store has once it has it', () => {
    useLoaderDataMock.mockReturnValue({ financialEntity: { __typename: 'LtdFinancialEntity', id: 'business-1' } });
    useMirroredQueryMock.mockReturnValue({
      financialEntity: { __typename: 'LtdFinancialEntity', id: 'business-1', name: 'Saved' },
    });

    render();

    expect(useMirroredQueryMock.mock.lastCall![1]).toEqual({ businessId: 'business-1' });
    expect(lastProps().data).toEqual({ __typename: 'LtdFinancialEntity', id: 'business-1', name: 'Saved' });
  });

  it('refetches the page query through Relay when the page reports a save', async () => {
    useLoaderDataMock.mockReturnValue({ financialEntity: { __typename: 'LtdFinancialEntity', id: 'business-1' } });
    render();

    await act(async () => lastProps().refetchBusiness());

    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it('renders no page for a tax category', () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1' },
    });

    render();

    expect(businessPropsMock).not.toHaveBeenCalled();
    expect(container.textContent).toBe('Business not found');
  });
});
