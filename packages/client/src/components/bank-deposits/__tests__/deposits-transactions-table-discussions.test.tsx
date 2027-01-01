import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { getRequest } from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../gql/graphql.js';
import query from '../../../relay/__generated__/DepositsTransactionsTableQuery.graphql.js';
import { UserContext, type UserInfo } from '../../../providers/user-context.js';
import { DepositsTransactionsTable } from '../deposits-transactions-table.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: unknown) => unknown>(),
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

const transaction = (
  id: string,
  eventDate: string,
  discussionSummary: { total: number; open: number },
) => ({
  id,
  chargeId: `charge-${id}`,
  eventDate,
  discussionSummary,
  amount: { raw: -1000, formatted: '-1,000.00', currency: Currency.Ils },
  debitExchangeRates: null,
  eventExchangeRates: null,
});

const DEPOSIT = {
  id: 'deposit-1',
  currency: Currency.Ils,
  metadata: {
    id: 'metadata-1',
    transactions: [
      transaction('tx-open', '2026-01-01', { total: 2, open: 1 }),
      transaction('tx-quiet', '2026-02-01', { total: 1, open: 0 }),
      transaction('tx-none', '2026-03-01', { total: 0, open: 0 }),
    ],
    interestTransactionIds: [],
  },
  timeline: {
    id: 'timeline-1',
    // The bank capitalized interest on the first event: a row that is no transaction.
    steps: [
      {
        id: 'step-1',
        chargeId: 'charge-tx-open',
        transactionIds: ['tx-open'],
        date: '2026-01-01',
        rate: 1,
        revaluation: { raw: 0 },
        capitalizedInterest: { raw: 10 },
        capitalizedInterestLocal: { raw: 10 },
        taxCapitalized: { raw: 0 },
        taxPaidOut: { raw: 0 },
        source: 'BANK',
        warnings: [],
      },
    ],
    yearEnds: [],
    unmatchedTaxEvents: [],
    warnings: [],
  },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  useQueryMock.mockReturnValue([{ fetching: false, data: { deposit: DEPOSIT } }, vi.fn()]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (onOpenDiscussions?: (transactionId: string) => void): void =>
  act(() =>
    root.render(
      <MemoryRouter>
        <DepositsTransactionsTable depositId="deposit-1" onOpenDiscussions={onOpenDiscussions} />
      </MemoryRouter>,
    ),
  );

const counters = (): HTMLButtonElement[] => [
  ...container.querySelectorAll<HTMLButtonElement>('[data-discussion-counter]'),
];

describe('the deposit transactions table: discussions', () => {
  it('asks for the discussion counts of the transactions next to the rows', () => {
    render();
    expect(getRequest(query).params.text).toContain('discussionSummary');
  });

  it('shows a counter on each transaction that has discussions, and none on the realized rows', () => {
    render(vi.fn());

    expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(counters().map(button => [button.dataset.discussionCounter, button.textContent])).toEqual(
      [
        ['open', '1'],
        ['quiet', ''],
      ],
    );
  });

  it('opens the transaction whose counter was pressed', () => {
    const onOpenDiscussions = vi.fn<(transactionId: string) => void>();
    render(onOpenDiscussions);

    act(() => counters()[1]!.click());

    expect(onOpenDiscussions).toHaveBeenCalledWith('tx-quiet');
  });

  it('shows no counter, and no column for it, where the table is not given what opens them', () => {
    render();

    expect(counters()).toEqual([]);
    expect(container.textContent).not.toContain('Discussions');
  });
});

describe('the deposit transactions table: amounts', () => {
  it('shows the local amounts in shekels when several businesses are open', () => {
    // No one local currency: the user context has an empty one.
    const userContext = { context: { defaultLocalCurrency: '' } } as UserInfo;
    useQueryMock.mockReturnValue([
      { fetching: false, data: { deposit: { ...DEPOSIT, currency: Currency.Usd } } },
      vi.fn(),
    ]);

    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() } as never}>
          <MemoryRouter>
            <DepositsTransactionsTable depositId="deposit-1" />
          </MemoryRouter>
        </UserContext.Provider>,
      ),
    );

    expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(container.textContent).toContain('₪');
  });
});
