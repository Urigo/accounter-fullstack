import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoryScreen } from '../tax-category.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useLoaderDataMock, revalidateMock, pagePropsMock } = vi.hoisted(() => ({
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
  TaxCategoryPage: (props: unknown) => {
    pagePropsMock(props);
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
