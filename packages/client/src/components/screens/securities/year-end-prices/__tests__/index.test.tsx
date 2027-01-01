import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../../gql/schema-types.js';
import { UnsavedChangesBlocker } from '../../../../layout/unsaved-changes-blocker.js';
import {
  answerUnsavedChanges,
  unsavedChangesDialog,
  unsavedChangesQuestion,
} from '../../../../../test-utils/unsaved-changes-dialog.js';
import { SecuritiesYearEndPrices } from '../index.js';

const { useQueryMock, setPricesMock, regenerateMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  setPricesMock: vi.fn(),
  regenerateMock: vi.fn(async (_chargeIds: string[]) => [] as unknown[]),
}));

vi.mock('../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));
// The fair value alert reads its fragment: it gets the data itself
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../../../hooks/use-regenerate-ledger-records.js', () => ({
  useRegenerateLedgerRecords: () => ({ fetching: false, regenerateLedgerRecords: regenerateMock }),
}));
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
    bankPrice: { raw: number; formatted: string; currency: Currency } | null;
    bankPriceDate: string | null;
    bankPriceIssue: string | null;
    eodPrice: { raw: number; formatted: string; currency: Currency } | null;
    eodPriceDate: string | null;
    eodPriceSymbol: string | null;
    eodPriceIssue: string | null;
    priceSourcesDeviation: number | null;
    exchangeRate: number | null;
    issue: string | null;
  }> = {},
) => ({
  id,
  security: { id, isin: `ISIN-${id}`, symbol: id.toUpperCase(), business: { id, name } },
  units: 10,
  currency: Currency.Usd,
  cost: { raw: 1000, formatted: '$1,000.00' },
  price: null,
  bankPrice: null,
  bankPriceDate: null,
  bankPriceIssue: 'no bank price is stored for it; check the last securities price scrape',
  eodPrice: null,
  eodPriceDate: null,
  eodPriceSymbol: null,
  eodPriceIssue: null,
  priceSourcesDeviation: null,
  exchangeRate: 3.5,
  issue: null,
  ...overrides,
});

const DATA = {
  securitiesYearEndPrices: {
    date: '2025-12-31',
    localCurrency: Currency.Ils,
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

const FINAL_STATUS = {
  chargeId: 'fair-value-charge',
  upToDate: true,
  final: true,
  addedSecurities: [] as string[],
  removedSecurities: [] as string[],
  changedSecurities: [] as string[],
  otherChanges: false,
  missingPrices: [] as { id: string; name: string; reason: string }[],
  issues: [] as string[],
  locked: false,
};

/** The year's booked fair value charge, as the screen's second query answers */
const chargeOfYear = (status: typeof FINAL_STATUS | null) => ({
  data: {
    annualFinancialCharges: {
      id: '2025-12-31-financial-charges',
      securitiesFairValueChargeStatus: status,
    },
  },
  fetching: false,
});

let chargeResult: ReturnType<typeof chargeOfYear>;
const refetchCharge = vi.fn();

/** Answers the prices query with the result, and the charge query with `chargeResult` */
function mockPricesQuery(result: unknown) {
  useQueryMock.mockImplementation(({ query }: { query: unknown }) =>
    query === 'YearEndPricesChargeQuery' ? [chargeResult, refetchCharge] : result,
  );
}

describe('SecuritiesYearEndPrices', () => {
  let container: HTMLDivElement;
  let root: Root;
  const refetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    chargeResult = chargeOfYear(FINAL_STATUS);
    mockPricesQuery([{ data: DATA, fetching: false }, refetch]);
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

  it("measures a holding with no price entered at the bank's price, and says so", async () => {
    mockPricesQuery([
      {
        data: {
          securitiesYearEndPrices: {
            ...DATA.securitiesYearEndPrices,
            holdings: [
              holding('bank', 'Bank Priced Fund', {
                bankPrice: { raw: 90, formatted: '$90.00', currency: Currency.Usd },
                bankPriceDate: '2025-12-30',
                bankPriceIssue: null,
              }),
              holding('stale', 'Stale Fund', {
                bankPriceIssue: "the bank's latest price is from 2025-11-02",
              }),
            ],
          },
        },
        fetching: false,
      },
      refetch,
    ]);
    await render();

    expect(container.textContent).toContain('1 without a price');
    expect(priceInput('Bank Priced Fund').value).toBe('');
    expect(priceInput('Bank Priced Fund').placeholder).toBe('90');
    // the source of the price and its date
    expect(container.textContent).toContain('Bankprice of 2025-12-30');
    // 10 units × 90 − 1,000 cost
    expect(container.textContent).toContain('-100.00 USD');
    expect(container.textContent).toContain(
      "No bank price to use: the bank's latest price is from 2025-11-02",
    );

    // an entered price replaces the bank's
    await type(priceInput('Bank Priced Fund'), '130');
    expect(container.textContent).not.toContain('Bankprice of 2025-12-30');
    expect(container.textContent).toContain('300.00 USD');
  });

  it('says a saved price was entered by hand', async () => {
    await render();

    expect(container.textContent).toContain('Enteredby hand, for 2025-12-31');
  });

  it("measures a holding the bank has no usable price of at the EODHD close, and says so", async () => {
    mockPricesQuery([
      {
        data: {
          securitiesYearEndPrices: {
            ...DATA.securitiesYearEndPrices,
            holdings: [
              holding('eod', 'Provider Priced Fund', {
                bankPriceIssue: "the bank's latest price is from 2025-11-02",
                eodPrice: { raw: 95, formatted: '$95.00', currency: Currency.Usd },
                eodPriceDate: '2025-12-31',
                eodPriceSymbol: 'VOO.US',
              }),
              holding('other-currency', 'Other Currency Fund', {
                bankPrice: { raw: 80, formatted: '€80.00', currency: Currency.Eur },
                bankPriceDate: '2025-12-30',
                bankPriceIssue: null,
                eodPrice: { raw: 96, formatted: '$96.00', currency: Currency.Usd },
                eodPriceDate: '2025-12-31',
                eodPriceSymbol: 'IUSA.LSE',
              }),
              holding('neither', 'Unpriced Fund', {
                eodPriceSymbol: 'OLD.US',
                eodPriceIssue: 'the latest EODHD OLD.US close is from 2025-10-01',
              }),
            ],
          },
        },
        fetching: false,
      },
      refetch,
    ]);
    await render();

    expect(container.textContent).toContain('1 without a price');
    expect(priceInput('Provider Priced Fund').placeholder).toBe('95');
    expect(container.textContent).toContain('EODHDVOO.US close of 2025-12-31');
    expect(container.textContent).toContain(
      "No bank price to use: the bank's latest price is from 2025-11-02",
    );
    // 10 units × 95 − 1,000 cost
    expect(container.textContent).toContain('-50.00 USD');
    // a bank price in another currency gives way to the close in the holding's
    expect(priceInput('Other Currency Fund').placeholder).toBe('96');
    expect(container.textContent).toContain("No bank price to use: the bank's price is in EUR");
    expect(container.textContent).toContain(
      'No EODHD close to use: the latest EODHD OLD.US close is from 2025-10-01',
    );
  });

  it("points out an EODHD close far from the bank's price, which still measures the holding", async () => {
    const bankPriced = (id: string, name: string, eod: number, deviation: number) =>
      holding(id, name, {
        bankPrice: { raw: 100, formatted: '$100.00', currency: Currency.Usd },
        bankPriceDate: '2025-12-31',
        bankPriceIssue: null,
        eodPrice: { raw: eod, formatted: `$${eod}.00`, currency: Currency.Usd },
        eodPriceDate: '2025-12-31',
        eodPriceSymbol: `${id.toUpperCase()}.US`,
        priceSourcesDeviation: deviation,
      });
    mockPricesQuery([
      {
        data: {
          securitiesYearEndPrices: {
            ...DATA.securitiesYearEndPrices,
            holdings: [
              bankPriced('same', 'Agreeing Fund', 100, 0),
              bankPriced('near', 'Drifting Fund', 103, 0.03),
              bankPriced('far', 'Split Fund', 50, 0.5),
            ],
          },
        },
        fetching: false,
      },
      refetch,
    ]);
    await render();

    expect(priceInput('Split Fund').placeholder).toBe('100');
    expect(container.textContent).not.toContain('EODHD SAME.US closed at');
    expect(container.textContent).toContain(
      'EODHD NEAR.US closed at $103.00 on 2025-12-31, 3% away: check it against',
    );
    expect(container.textContent).toContain(
      'EODHD FAR.US closed at $50.00 on 2025-12-31, 50% away: one of the two is wrong',
    );
  });

  it('shows each value in the local currency at the 31/12 rate, and their total', async () => {
    await render();

    expect(container.textContent).toContain('Values in ILS are at the rates of 31/12/2025');
    expect(container.textContent).toContain('USD 3.5');
    // 10 units × 120 USD × 3.5, and its gain of 200 USD × 3.5
    expect(container.textContent).toContain('4,200.00 ILS');
    expect(container.textContent).toContain('700.00 ILS');
    expect(container.textContent).toContain('Total in ILS');
    expect(container.textContent).toContain('2 holdings with no ILS value left out');

    // a typed price joins the total: 10 × 55.5 × 3.5 = 1,942.50, a loss of 445 × 3.5 = 1,557.50
    await type(priceInput('Unpriced Fund'), '55.5');
    expect(container.textContent).toContain('1,942.50 ILS');
    expect(container.textContent).toContain('6,142.50 ILS');
    expect(container.textContent).toContain('-857.50 ILS');
    expect(container.textContent).toContain('1 holding with no ILS value left out');
  });

  it('shows the holdings with no rate as having no local value', async () => {
    mockPricesQuery([
      {
        data: {
          securitiesYearEndPrices: {
            ...DATA.securitiesYearEndPrices,
            holdings: [
              holding('priced', 'Priced Fund', {
                price: { raw: 120, formatted: '$120.00' },
                exchangeRate: null,
              }),
            ],
          },
        },
        fetching: false,
      },
      refetch,
    ]);
    await render();

    expect(container.textContent).toContain('1 holding has no rate, so no ILS value');
    expect(container.textContent).toContain('1,200.00 USD');
    expect(container.textContent).not.toContain('4,200.00 ILS');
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
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('asks before leaving with typed prices, and not once they are saved', async () => {
    setPricesMock.mockResolvedValue(2025);
    // The root layout mounts the blocker that asks for every guarded screen
    const router = createMemoryRouter(
      [
        {
          path: '/securities/year-end-prices',
          element: (
            <>
              <UnsavedChangesBlocker />
              <SecuritiesYearEndPrices />
            </>
          ),
        },
        { path: '/other', element: <p>other page</p> },
      ],
      { initialEntries: ['/securities/year-end-prices?year=2025'] },
    );
    await act(async () => root.render(<RouterProvider router={router} />));

    await type(priceInput('Unpriced Fund'), '55.5');
    await act(async () => {
      await router.navigate('/other');
    });
    expect(unsavedChangesQuestion()).toBe(
      'You have unsaved year-end prices. Discard them and leave?',
    );
    await answerUnsavedChanges(false);
    expect(router.state.location.pathname).toBe('/securities/year-end-prices');

    await act(async () => saveButton().click());
    await act(async () => {
      await router.navigate('/other');
    });
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.pathname).toBe('/other');
  });

  it('holds the save back while a price is invalid', async () => {
    await render();

    await type(priceInput('Unpriced Fund'), '12abc');

    expect(saveButton().disabled).toBe(true);
    expect(priceInput('Unpriced Fund').getAttribute('aria-invalid')).toBe('true');
  });

  it('shows no charge warning when the booked charge is final', async () => {
    await render();

    expect(container.textContent).not.toContain('securities fair value charge is');
  });

  it('warns that the booked charge is out of date, says what changed, and regenerates it', async () => {
    chargeResult = chargeOfYear({
      ...FINAL_STATUS,
      upToDate: false,
      final: false,
      addedSecurities: ['Priced Fund'],
      missingPrices: [{ id: 'unpriced', name: 'Unpriced Fund', reason: 'no bank price' }],
    });
    await render();

    expect(container.textContent).toContain('The 2025 securities fair value charge is out of date');
    expect(container.textContent).toContain('Not booked yet: Priced Fund');
    expect(container.textContent).toContain('Unpriced Fund: no bank price');
    const regenerate = Array.from(container.querySelectorAll('button')).find(
      button => button.textContent === 'Regenerate the charge',
    )!;
    await act(async () => regenerate.click());
    expect(regenerateMock).toHaveBeenCalledWith(['fair-value-charge']);
    expect(refetchCharge).toHaveBeenCalledTimes(1);
  });

  it('reads the charge status again after saving prices', async () => {
    setPricesMock.mockResolvedValue(true);
    await render();
    await type(priceInput('Unpriced Fund'), '95');
    await act(async () => saveButton().click());

    expect(refetchCharge).toHaveBeenCalledTimes(1);
  });
});
