import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { Client, Provider } from 'urql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import periodPanelQuery from '../../../../../relay/__generated__/PeriodPanelQuery.graphql.js';
import { PeriodPanel } from '../period-panel.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useSectionQueryMock, refetchMock } = vi.hoisted(() => ({
  useSectionQueryMock: vi.fn<(...args: unknown[]) => unknown>(),
  refetchMock: vi.fn<() => void>(),
}));

vi.mock('../../../../../relay/section-query.js', () => ({
  prefetchSectionQuery: vi.fn(),
  useSectionQuery: useSectionQueryMock,
}));
vi.mock('../../../../transactions-table/download-csv.js', () => ({ DownloadCSV: () => null }));
// The dialog has tests of its own; here it is only what the panel opens, and how it is told.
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

const transaction = (id: string, discussionSummary: { total: number; open: number }) => ({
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
});

const FILTERS = { fromDate: '2026-03-01', toDate: '2026-03-31', period: 'MONTHLY' } as const;

let container: HTMLDivElement;
let root: Root;

const answer = (result: { data?: unknown; fetching?: boolean; error?: unknown }): void => {
  useSectionQueryMock.mockReturnValue([{ fetching: false, ...result }, refetchMock]);
};
const render = (): void =>
  act(() =>
    root.render(
      <MemoryRouter>
        <Provider value={new Client({ url: 'http://localhost/graphql', exchanges: [] })}>
          <PeriodPanel filters={FILTERS} label="March 2026" />
        </Provider>
      </MemoryRouter>,
    ),
  );

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  refetchMock.mockReset();
  answer({
    data: {
      balanceReportTransactions: [
        transaction('tx-open', { total: 2, open: 1 }),
        transaction('tx-quiet', { total: 1, open: 0 }),
        transaction('tx-none', { total: 0, open: 0 }),
      ],
    },
  });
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

describe('an open period of the balance report', () => {
  it('asks for the transactions its figures count, by the filters it is given', () => {
    render();
    expect(useSectionQueryMock.mock.calls[0]).toEqual([periodPanelQuery, { filters: FILTERS }]);
  });

  it('links each transaction to its charge', () => {
    render();
    expect(container.querySelectorAll('a[href*="/charges/charge-1"]')).toHaveLength(3);
  });

  it('shows the counter on each transaction that has discussions, in its looks', () => {
    render();
    expect(counters().map(button => [button.dataset.discussionCounter, button.textContent])).toEqual(
      [
        ['open', '1'],
        ['quiet', ''],
      ],
    );
  });

  it('opens the dialog on the transaction whose counter was pressed', () => {
    render();
    expect(dialogTarget()).toBe('');
    act(() => counters()[0]!.click());
    expect(dialogTarget()).toBe('transaction:tx-open');
  });

  it('reads the transactions again after a change in the dialog, so the counter follows', () => {
    render();
    act(() => container.querySelector<HTMLButtonElement>('[data-dialog-change]')!.click());
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it('offers to try again when the transactions did not load', () => {
    answer({ error: new Error('network') });
    render();
    expect(container.textContent).toContain('Could not load the transactions');
    act(() => container.querySelector('button')!.click());
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });
});
