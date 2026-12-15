import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Client, Provider } from 'urql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BalanceReportExtendedTransactionsDocument } from '../../../../../gql/graphql.js';
import { ExtendedTransactionsCard } from '../extended-transactions.js';
import type { PeriodInfo } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: { query: unknown }) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
}));

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useQuery: useQueryMock,
}));
vi.mock('@/components/transactions-table/download-csv.js', () => ({ DownloadCSV: () => null }));
vi.mock('../period-summary.js', () => ({ PeriodSummary: () => null }));
// The dialog has tests of its own; here it is only what the card opens, and how it is told.
vi.mock('../../../../charges/discussions/item-discussions-dialog.js', () => ({
  ItemDiscussionsDialog: ({
    target,
    onChange,
  }: {
    target: { kind: string; id: string } | null;
    onChange: () => void;
  }) => (
    <div data-dialog-target={target ? `${target.kind}:${target.id}` : ''}>
      <button type="button" data-dialog-change onClick={onChange} />
    </div>
  ),
}));

const transaction = (id: string, discussionSummary: { total: number; open: number }) =>
  ({
    id,
    discussionSummary,
    isFee: false,
    swiftStatus: null,
    chargeId: 'charge-1',
    eventDate: '2026-03-03',
    effectiveDate: null,
    sourceEffectiveDate: null,
    amount: { raw: -1000, formatted: '-1,000.00' },
    cryptoExchangeRate: null,
    account: { id: 'account-1', name: 'Main account', type: 'BANK_ACCOUNT' },
    sourceDescription: 'Bank transfer',
    referenceKey: id,
    counterparty: null,
    missingInfoSuggestions: null,
    // A raw fixture stands in for the masked fragment.
  }) as never;

const periodInfo = {
  period: '2026-03',
  transactions: [
    { id: 'tx-open', amountUsd: { raw: 300 } },
    { id: 'tx-quiet', amountUsd: { raw: 200 } },
    { id: 'tx-none', amountUsd: { raw: 100 } },
  ],
} as unknown as PeriodInfo;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  refetchMock.mockReset();
  // Other queries in the table (the cells') are asked too: they get no data.
  useQueryMock.mockImplementation(({ query }) => [
    {
      fetching: false,
      data:
        query === BalanceReportExtendedTransactionsDocument
          ? {
              transactionsByIDs: [
                transaction('tx-open', { total: 2, open: 1 }),
                transaction('tx-quiet', { total: 1, open: 0 }),
                transaction('tx-none', { total: 0, open: 0 }),
              ],
            }
          : undefined,
    },
    refetchMock,
  ]);
  act(() =>
    root.render(
      <MemoryRouter>
        <Provider value={new Client({ url: 'http://localhost/graphql', exchanges: [] })}>
          <ExtendedTransactionsCard periodInfo={periodInfo} onCloseExtendedTransactions={vi.fn()} />
        </Provider>
      </MemoryRouter>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const counters = (): HTMLButtonElement[] => [
  ...container.querySelectorAll<HTMLButtonElement>('[data-discussion-counter]'),
];
const dialogTarget = (): string | undefined =>
  container.querySelector<HTMLElement>('[data-dialog-target]')?.dataset['dialogTarget'];

describe('the balance report’s transactions: discussions', () => {
  it('asks for the discussion counts of every transaction next to the rows', () => {
    expect(JSON.stringify(BalanceReportExtendedTransactionsDocument)).toContain(
      '"value":"discussionSummary"',
    );
  });

  it('shows the counter on each transaction that has discussions, in its looks', () => {
    expect(counters().map(button => [button.dataset.discussionCounter, button.textContent])).toEqual(
      [
        ['open', '1'],
        ['quiet', ''],
      ],
    );
  });

  it('opens the dialog on the transaction whose counter was pressed', () => {
    expect(dialogTarget()).toBe('');

    act(() => counters()[0]!.click());

    expect(dialogTarget()).toBe('transaction:tx-open');
  });

  it('reads the transactions again after a change in the dialog, so the counter follows', () => {
    act(() => counters()[0]!.click());
    act(() => container.querySelector<HTMLButtonElement>('[data-dialog-change]')!.click());

    expect(refetchMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
  });
});
