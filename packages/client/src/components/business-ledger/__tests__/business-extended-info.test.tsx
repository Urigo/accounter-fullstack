import { act, type ComponentProps } from 'react';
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

const { ownerScopeMock } = vi.hoisted(() => ({
  ownerScopeMock: vi.fn<() => string[] | undefined>(),
}));
vi.mock('../../financial-entity/use-owner-scope-ids.js', () => ({
  useOwnerScopeIds: ownerScopeMock,
}));

const { chartMock } = vi.hoisted(() => ({
  chartMock: vi.fn<(props: Record<string, unknown>) => null>(() => null),
}));
vi.mock('../balance-chart.js', () => ({ BusinessBalanceChart: chartMock }));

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
    ownerScopeMock.mockReset().mockReturnValue(['owner-1']);
    chartMock.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (props: {
    showOpeningBalance?: boolean;
    note?: string;
    showChart?: boolean;
    filter?: ComponentProps<typeof BusinessExtendedInfo>['filter'];
  }) =>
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

  const missingNote = () =>
    container.querySelector('[data-testid="no-opening-balance-note"]')?.textContent;

  it('says that a card of several owners has no opening balance, and how to see it', () => {
    useSectionQueryMock.mockReturnValue(answer(null));
    render({ filter: { fromDate: '2031-01-01', ownerIds: ['owner-1', 'owner-2'] } });

    expect(container.querySelector('[data-testid="opening-balance-row"]')).toBeNull();
    expect(missingNote()).toBe(
      'This card covers several businesses, so it starts from zero and leaves out the balance from before 01/01/2031. To see the opening balance, choose one owner in the filter.',
    );
  });

  it('counts the businesses in scope when the filter names no owner', () => {
    ownerScopeMock.mockReturnValue(['owner-1', 'owner-2']);
    useSectionQueryMock.mockReturnValue(answer(null));
    render({});
    expect(missingNote()).toContain('This card covers several businesses');
  });

  it('says that the opening balance of one owner could not be calculated', () => {
    useSectionQueryMock.mockReturnValue(answer(null));
    render({ filter: { fromDate: '2031-01-01', ownerIds: ['owner-1'] } });
    expect(missingNote()).toBe(
      'The opening balance could not be calculated, so this card starts from zero and leaves out the balance from before 01/01/2031.',
    );
  });

  it('says nothing about the opening balance when the records themselves failed to load', () => {
    useSectionQueryMock.mockReturnValue([
      {
        fetching: false,
        data: {
          businessTransactionsFromLedgerRecords: { __typename: 'CommonError', message: 'failed' },
        },
      },
    ]);
    render({});
    expect(missingNote()).toBeUndefined();
  });

  it("shows the caller's note above the table", () => {
    useSectionQueryMock.mockReturnValue(answer(null));
    render({ note: 'A note about these numbers.' });

    expect(container.querySelector('[data-testid="account-card-note"]')?.textContent).toBe(
      'A note about these numbers.',
    );
  });

  describe('the chart', () => {
    /** The chart's code is loaded on demand */
    const renderChart = async (props: Parameters<typeof render>[0]) => {
      render({ showChart: true, ...props });
      await vi.waitFor(() => expect(chartMock).toHaveBeenCalled());
      return chartMock.mock.calls.at(-1)![0];
    };

    it('is not drawn unless the caller asks for it', async () => {
      useSectionQueryMock.mockReturnValue(answer({ formatted: '₪100', raw: 100 }));
      render({});
      await act(async () => {});

      expect(chartMock).not.toHaveBeenCalled();
    });

    it('starts from the opening balance of the period', async () => {
      useSectionQueryMock.mockReturnValue(answer({ formatted: '₪100', raw: 100 }));

      expect(await renderChart({})).toMatchObject({
        openingBalance: 100,
        fromDate: '2031-01-01',
        toDate: '2031-12-31',
      });
    });

    it('has no balance when the opening balance of the period is not known', async () => {
      useSectionQueryMock.mockReturnValue(answer(null));

      expect(await renderChart({})).toMatchObject({ openingBalance: null });
    });

    it('starts all years at zero', async () => {
      useSectionQueryMock.mockReturnValue(answer(null));

      expect(await renderChart({ filter: {} })).toMatchObject({ openingBalance: 0 });
    });
  });
});
