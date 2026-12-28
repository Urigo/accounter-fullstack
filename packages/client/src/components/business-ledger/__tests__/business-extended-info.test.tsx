import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessExtendedInfo } from '../business-extended-info.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useSectionQueryMock } = vi.hoisted(() => ({
  useSectionQueryMock: vi.fn<(query: unknown, variables: Record<string, unknown>) => unknown>(),
}));

vi.mock('../../../relay/section-query.js', () => ({
  useSectionQuery: useSectionQueryMock,
  prefetchSectionQuery: vi.fn(),
}));

// Invented account and amounts
const movement = (invoiceDate: string, raw: number) => ({
  amount: { formatted: `₪${raw}`, raw },
  business: { __typename: 'TaxCategory', id: 'account-1', name: 'Sample Account' },
  foreignAmount: null,
  invoiceDate,
  reference: null,
  details: null,
  counterAccount: null,
  chargeId: 'charge-1',
});

const answer = (openingBalance: { formatted: string; raw: number } | null | undefined) => [
  {
    fetching: false,
    data: {
      businessTransactionsFromLedgerRecords: {
        __typename: 'BusinessTransactionsFromLedgerRecordsSuccessfulResult',
        openingBalance,
        businessTransactions: [movement('2031-02-01', 40), movement('2031-03-01', -15)],
      },
    },
  },
];

describe('BusinessExtendedInfo', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useSectionQueryMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (props: { showOpeningBalance?: boolean; note?: string }) =>
    act(() =>
      root.render(
        <MemoryRouter>
          <BusinessExtendedInfo
            businessID="account-1"
            filter={{ fromDate: '2031-01-01', toDate: '2031-12-31' }}
            {...props}
          />
        </MemoryRouter>,
      ),
    );

  it('asks for the opening balance and pins it in the table header when shown on its own', () => {
    useSectionQueryMock.mockReturnValue(answer({ formatted: '₪100', raw: 100 }));
    render({});

    expect(useSectionQueryMock.mock.calls.at(-1)![1]).toEqual({
      filters: { fromDate: '2031-01-01', toDate: '2031-12-31', businessIDs: ['account-1'] },
      withOpening: true,
    });
    const row = container.querySelector('[data-testid="opening-balance-row"]');
    expect(row?.textContent).toBe('Opening balance: ₪100');
    // A header row: it stays put on every page and in every sort order.
    expect(row?.closest('thead')).not.toBeNull();
  });

  it('does not ask for an opening balance, and shows none, when the caller turns it off', () => {
    useSectionQueryMock.mockReturnValue(answer(undefined));
    render({ showOpeningBalance: false });

    expect(useSectionQueryMock.mock.calls.at(-1)![1]).toMatchObject({ withOpening: false });
    expect(container.querySelector('[data-testid="opening-balance-row"]')).toBeNull();
    expect(container.querySelector('[data-testid="account-card-note"]')).toBeNull();
    expect(container.querySelector('[data-testid="no-opening-balance-note"]')).toBeNull();
  });

  it('says so when an opening balance was asked for and the server has none', () => {
    // as for records of several businesses
    useSectionQueryMock.mockReturnValue(answer(null));
    render({});

    expect(container.querySelector('[data-testid="opening-balance-row"]')).toBeNull();
    expect(container.querySelector('[data-testid="no-opening-balance-note"]')?.textContent).toBe(
      'No opening balance is shown for this card, so its running balance starts at zero.',
    );
  });

  it("shows the caller's note above the table", () => {
    useSectionQueryMock.mockReturnValue(answer(null));
    render({ note: 'A note about these numbers.' });

    expect(container.querySelector('[data-testid="account-card-note"]')?.textContent).toBe(
      'A note about these numbers.',
    );
  });
});
