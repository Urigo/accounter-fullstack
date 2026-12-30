import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessScreen } from '../business.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useLoaderDataMock, useSectionQueryMock, refetchMock, businessPropsMock, mountMock, revalidateMock } = vi.hoisted(() => ({
  mountMock: vi.fn<(id: string) => void>(),
  useLoaderDataMock: vi.fn(),
  useSectionQueryMock: vi.fn(),
  refetchMock: vi.fn<() => Promise<void>>(),
  revalidateMock: vi.fn<() => Promise<void>>(),
  businessPropsMock: vi.fn(),
}));

vi.mock('react-router', () => ({
  useLoaderData: useLoaderDataMock,
  useRevalidator: () => ({ state: 'idle', revalidate: revalidateMock }),
  useParams: () => ({
    businessId: (useLoaderDataMock() as { financialEntity: { id: string } }).financialEntity.id,
  }),
}));

// The page query is read from Relay's store; the loader's result stands in until it is there.
vi.mock('../../../../relay/section-query.js', () => ({
  useSectionQuery: (...args: unknown[]) => [{ data: useSectionQueryMock(...args) }, refetchMock],
}));

/** The page has its own tests; here only the props the screen hands it matter */
vi.mock('@/components/business/index.js', () => ({
  default: (props: { entity: { id: string } }) => {
    businessPropsMock(props);
    // Runs once per instance, so it counts how often the page was mounted afresh
    useEffect(() => mountMock(props.entity.id), []);
    return null;
  },
}));

type BusinessProps = { entity: { id: string }; refetchBusiness: () => Promise<void> };

/**
 * A `financialEntity` of the page query. A business carries its page fragment (stood in for here by
 * plain fields) under the `business` alias; any other entity has it null.
 */
function entity(__typename: string, id: string, fields: object = {}) {
  return {
    __typename,
    id,
    business: __typename === 'TaxCategory' ? null : { __typename, id, ...fields },
  };
}

const lastProps = (): BusinessProps => businessPropsMock.mock.lastCall![0] as BusinessProps;

describe('BusinessScreen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useLoaderDataMock.mockReset();
    useSectionQueryMock.mockReset().mockReturnValue(undefined);
    refetchMock.mockReset().mockResolvedValue(undefined);
    businessPropsMock.mockReset();
    mountMock.mockReset();
    revalidateMock.mockReset().mockResolvedValue(undefined);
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
      financialEntity: entity('LtdFinancialEntity', 'from-loader'),
    });

    render();

    expect(lastProps().entity).toEqual({ __typename: 'LtdFinancialEntity', id: 'from-loader' });
  });

  it('mounts the page afresh for another business, but not for a reload of the same one', () => {
    const load = (id: string): void => {
      useLoaderDataMock.mockReturnValue({ financialEntity: entity('LtdFinancialEntity', id) });
      render();
    };

    load('business-1');
    load('business-1');
    expect(mountMock.mock.calls).toEqual([['business-1']]);

    load('business-2');
    expect(mountMock.mock.calls).toEqual([['business-1'], ['business-2']]);
  });

  it('reads the page query with the id in the URL, and shows what the store has once it has it', () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: entity('LtdFinancialEntity', 'business-1'),
    });
    useSectionQueryMock.mockReturnValue({
      financialEntity: entity('LtdFinancialEntity', 'business-1', { name: 'Saved' }),
    });

    render();

    expect(useSectionQueryMock.mock.lastCall![1]).toEqual({ businessId: 'business-1' });
    expect(lastProps().entity).toEqual({
      __typename: 'LtdFinancialEntity',
      id: 'business-1',
      name: 'Saved',
    });
  });

  // The breadcrumb reads the name from the loader's data
  it('loads the route again once the business is renamed, and not otherwise', () => {
    const named = (name: string) => ({
      financialEntity: { ...entity('LtdFinancialEntity', 'business-1'), name },
    });
    useLoaderDataMock.mockReturnValue(named('Old'));
    useSectionQueryMock.mockReturnValue(named('Old'));
    render();
    expect(revalidateMock).not.toHaveBeenCalled();

    useSectionQueryMock.mockReturnValue(named('New'));
    render();
    render();
    expect(revalidateMock).toHaveBeenCalledOnce();
  });

  it('refetches the page query through Relay when the page reports a save', async () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: entity('LtdFinancialEntity', 'business-1'),
    });
    render();

    await act(async () => lastProps().refetchBusiness());

    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it('renders no page for a tax category', () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: entity('TaxCategory', 'tax-category-1'),
    });

    render();

    expect(businessPropsMock).not.toHaveBeenCalled();
    expect(container.textContent).toBe('Business not found');
  });
});
