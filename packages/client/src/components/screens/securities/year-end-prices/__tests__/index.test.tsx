import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../../gql/graphql.js';
import { SecuritiesYearEndPrices } from '../index.js';

const { useQueryMock, setPricesMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  setPricesMock: vi.fn(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));
vi.mock('../../../../../hooks/use-set-securities-year-end-prices.js', () => ({
  useSetSecuritiesYearEndPrices: () => ({
    fetching: false,
    setSecuritiesYearEndPrices: setPricesMock,
  }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/* The year-end prices screen over a mocked query. Made-up values. */

const holding = (
  id: string,
  name: string,
  overrides: Partial<{
    units: number | null;
    currency: Currency | null;
    cost: { raw: number; formatted: string } | null;
    price: { raw: number; formatted: string } | null;
    issue: string | null;
  }> = {},
) => ({
  id,
  security: { id, isin: `ISIN-${id}`, symbol: id.toUpperCase(), business: { id, name } },
  units: 10,
  currency: Currency.Usd,
  cost: { raw: 1000, formatted: '$1,000.00' },
  price: null,
  issue: null,
  ...overrides,
});

const DATA = {
  securitiesYearEndPrices: {
    year: 2025,
    date: '2025-12-31',
    holdings: [
      holding('priced', 'Priced Fund', { price: { raw: 120, formatted: '$120.00' } }),
      holding('unpriced', 'Unpriced Fund'),
      holding('unknown', 'Unknown Fund', {
        units: null,
        currency: null,
        cost: null,
        issue: 'it reports no currency, so the units held and their cost are not known',
      }),
    ],
  },
};

describe('SecuritiesYearEndPrices', () => {
  let container: HTMLDivElement;
  let root: Root;
  const refetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useQueryMock.mockReturnValue([{ data: DATA, fetching: false }, refetch]);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function render(url = '/securities/year-end-prices?year=2025') {
    const router = createMemoryRouter(
      [{ path: '/securities/year-end-prices', element: <SecuritiesYearEndPrices /> }],
      { initialEntries: [url] },
    );
    await act(async () => root.render(<RouterProvider router={router} />));
    return router;
  }

  const priceInput = (name: string) =>
    container.querySelector<HTMLInputElement>(`input[aria-label="Price of ${name} on 31/12"]`)!;
  const saveButton = () =>
    Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.startsWith('Save'),
    )!;

  async function type(input: HTMLInputElement, value: string) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('lists the holdings of the year in the URL, with the saved prices and what is missing', async () => {
    await render();

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { year: 2025 } }),
    );
    expect(container.textContent).toContain('3 Marketable securities held on 31/12/2025');
    expect(container.textContent).toContain('1 without a price');
    expect(priceInput('Priced Fund').value).toBe('120');
    expect(priceInput('Unpriced Fund').value).toBe('');
    // no currency, so no price can be entered
    expect(priceInput('Unknown Fund')).toBeNull();
    expect(container.textContent).toContain('Cannot be measured: it reports no currency');
    // 10 units × 120 − 1,000 cost
    expect(container.textContent).toContain('200.00 USD');
    expect(saveButton().disabled).toBe(true);
  });

  it('shows the year in the URL when it has none', async () => {
    const router = await render('/securities/year-end-prices');

    expect(router.state.location.search).toMatch(/^\?year=\d{4}$/);
  });

  it('saves only the prices that changed, then reloads', async () => {
    setPricesMock.mockResolvedValue(2025);
    await render();

    await type(priceInput('Unpriced Fund'), '55.5');
    await type(priceInput('Priced Fund'), '');
    expect(saveButton().textContent).toBe('Save 2 prices');
    await act(async () => saveButton().click());

    expect(setPricesMock).toHaveBeenCalledWith({
      year: 2025,
      prices: [
        { securityId: 'priced', price: null, currency: Currency.Usd },
        { securityId: 'unpriced', price: 55.5, currency: Currency.Usd },
      ],
    });
    expect(refetch).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
  });

  it('holds the save back while a price is invalid', async () => {
    await render();

    await type(priceInput('Unpriced Fund'), '12abc');

    expect(saveButton().disabled).toBe(true);
    expect(priceInput('Unpriced Fund').getAttribute('aria-invalid')).toBe('true');
  });
});
