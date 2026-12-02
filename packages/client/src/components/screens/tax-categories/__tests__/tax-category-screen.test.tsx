import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoryScreen } from '../tax-category.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useLoaderDataMock, revalidateMock, pagePropsMock, mountMock } = vi.hoisted(() => ({
  mountMock: vi.fn<(id: string) => void>(),
  useLoaderDataMock: vi.fn(),
  revalidateMock: vi.fn(),
  pagePropsMock: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
  useLoaderData: useLoaderDataMock,
  useRevalidator: () => ({ revalidate: revalidateMock, state: 'idle' }),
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
    revalidateMock.mockReset().mockResolvedValue(undefined);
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

  it('re-runs the route loader when the page reports a save', async () => {
    useLoaderDataMock.mockReturnValue({
      financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1' },
    });
    render();

    await act(async () => lastProps().onSaved());

    expect(revalidateMock).toHaveBeenCalledTimes(1);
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
