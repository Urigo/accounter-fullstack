import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoryScreen } from '../tax-category.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useLoaderDataMock, useMirroredQueryMock, refetchMock, pagePropsMock, mountMock } = vi.hoisted(() => ({
  mountMock: vi.fn<(id: string) => void>(),
  useLoaderDataMock: vi.fn(),
  useMirroredQueryMock: vi.fn(),
  refetchMock: vi.fn<() => Promise<void>>(),
  pagePropsMock: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
  useLoaderData: useLoaderDataMock,
  useParams: () => ({
    taxCategoryId: (useLoaderDataMock() as { financialEntity: { id: string } }).financialEntity.id,
  }),
}));

// The page query is read from Relay's store; the loader's result stands in until it is there.
vi.mock('../../../../relay/mirrored-query.js', () => ({
  useMirroredQuery: (...args: unknown[]) => [{ data: useMirroredQueryMock(...args) }, refetchMock],
}));

/** The page has its own tests; here only the props the screen hands it matter */
vi.mock('@/components/tax-category/index.js', () => ({
  TaxCategoryPage: (props: { data: { id: string } }) => {
    pagePropsMock(props);
    // Runs once per instance, so it counts how often the page was mounted afresh
    useEffect(() => mountMock(props.data.id), []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
  },
}));

type PageProps = { data: { id: string }; onSaved: () => void };

const lastProps = (): PageProps => pagePropsMock.mock.lastCall![0] as PageProps;

describe('TaxCategoryScreen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useLoaderDataMock.mockReset();
    useMirroredQueryMock.mockReset().mockReturnValue(undefined);
    refetchMock.mockReset().mockResolvedValue(undefined);
    pagePropsMock.mockReset();
    mountMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (): void => {
    act(() => root.render(<TaxCategoryScreen />));
  };

  it('renders the loader data', () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: { __typename: 'TaxCategory', id: 'from-loader' },
    });

    render();

    expect(lastProps().data).toEqual({ __typename: 'TaxCategory', id: 'from-loader' });
  });

  it('mounts the page afresh for another category, but not for a reload of the same one', () => {
    const load = (id: string): void => {
      useLoaderDataMock.mockReturnValue({ financialEntity: { __typename: 'TaxCategory', id } });
      render();
    };

    load('tax-category-1');
    load('tax-category-1');
    expect(mountMock.mock.calls).toEqual([['tax-category-1']]);

    load('tax-category-2');
    expect(mountMock.mock.calls).toEqual([['tax-category-1'], ['tax-category-2']]);
  });

  it('reads the page query with the id in the URL, and shows what the store has once it has it', () => {
    useLoaderDataMock.mockReturnValue({ financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1' } });
    useMirroredQueryMock.mockReturnValue({
      financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1', name: 'Saved' },
    });

    render();

    expect(useMirroredQueryMock.mock.lastCall![1]).toEqual({ taxCategoryId: 'tax-category-1' });
    expect(lastProps().data).toEqual({ __typename: 'TaxCategory', id: 'tax-category-1', name: 'Saved' });
  });

  it('refetches the page query through Relay when the page reports a save', async () => {
    useLoaderDataMock.mockReturnValue({ financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1' } });
    render();

    await act(async () => lastProps().onSaved());

    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it('renders no page for another kind of financial entity', () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: { __typename: 'LtdFinancialEntity', id: 'business-1' },
    });

    render();

    expect(pagePropsMock).not.toHaveBeenCalled();
    expect(container.textContent).toBe('Tax category not found');
  });
});
