import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BalanceTotals } from '../balance-totals.js';
import { BankBalanceTile } from '../bank-balance.js';
import { periodsCsv, PeriodsTable } from '../periods-table.js';
import { bankAccountsOf } from '../series.js';

// `useFragment` hands back the plain fixture it is given (see `src/relay/testing.ts`).
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../period-panel.js', () => ({
  PeriodPanel: ({ filters }: { filters: { fromDate: string; toDate: string } }) => (
    <div data-panel={`${filters.fromDate}/${filters.toDate}`} />
  ),
}));
vi.mock('../../../../common/buttons/download-csv-button.js', () => ({
  DownloadCSVButton: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const totals = (income: number, expense: number, transactionsCount: number) => ({
  income: { raw: income },
  expense: { raw: expense },
  net: { raw: income + expense },
  byCurrency: [
    { currency: 'EUR', income: { raw: 0 }, expense: { raw: -50 }, net: { raw: -50 } },
    { currency: 'ILS', income: { raw: 370 }, expense: { raw: 0 }, net: { raw: 370 } },
  ],
  transactionsCount,
  unconvertedCount: 0,
});
const held = (id: string, raw: number) => ({
  account: { id, name: `Account ${id}` },
  total: { raw },
  byCurrency: [{ currency: 'USD', raw }],
});
const balance = (
  total: number,
  unconvertedCurrencies: string[] = [],
  accounts: ReturnType<typeof held>[] = [held('a', total)],
) => ({
  total: { raw: total },
  accounts,
  byCurrency: [
    { currency: 'ILS', raw: 370 },
    { currency: 'USD', raw: 1000 },
  ],
  asOfDate: '2026-01-30',
  unconvertedCurrencies,
});
const report = {
  openingBankBalance: null,
  periods: [
    {
      key: '2026-01',
      fromDate: '2026-01-01',
      toDate: '2026-01-31',
      totals: totals(100, -60, 3),
      cumulativeNet: { raw: 40 },
      bankBalance: null,
    },
    {
      key: '2026-02',
      fromDate: '2026-02-01',
      toDate: '2026-02-10',
      totals: totals(0, 0, 0),
      cumulativeNet: { raw: 40 },
      bankBalance: null,
    },
  ],
  total: totals(100, -60, 3),
};
/** The same report, for a business whose banks report their balances. */
const withBalances = {
  ...report,
  openingBankBalance: balance(500),
  periods: [
    { ...report.periods[0], bankBalance: balance(300) },
    // It has not begun, so there is no balance to show yet.
    report.periods[1],
  ],
};
const FILTERS = { fromDate: '2026-01-01', toDate: '2026-02-10', period: 'MONTHLY' } as const;

let container: HTMLDivElement;
let root: Root;
const onTogglePeriod = vi.fn<(key: string) => void>();

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  onTogglePeriod.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

type RenderOptions = { shown?: object; explainsBankBalance?: boolean };
const render = (
  openPeriod: string | null,
  { shown = report, explainsBankBalance = true }: RenderOptions = {},
): void =>
  act(() =>
    root.render(
      <PeriodsTable
        report={shown as never}
        explainsBankBalance={explainsBankBalance}
        bankAccounts={bankAccountsOf(
          (shown as typeof withBalances).periods.map(({ bankBalance }) => bankBalance),
        )}
        filters={FILTERS}
        period="MONTHLY"
        openPeriod={openPeriod}
        onTogglePeriod={onTogglePeriod}
        onAimPeriod={vi.fn()}
      />,
    ),
  );
const row = (key: string): HTMLElement => container.querySelector(`#balance-period-${key}`)!;

describe('the balance report’s periods', () => {
  it('shows a row a period and the total, with the dates of a period cut short', () => {
    render(null);
    expect(row('2026-01').textContent).toBe('January 2026$100.00-$60.00$40.00$40.003');
    expect(row('2026-02').textContent).toContain('01/02/26 – 10/02/26');
    expect(container.querySelector('tfoot')!.textContent).toBe('Total$100.00-$60.00$40.003');
    expect(container.querySelector('[data-panel]')).toBeNull();
  });

  it('opens a period from anywhere on its row, but not one with nothing in it', () => {
    render(null);
    act(() => row('2026-01').querySelectorAll('td')[2]!.click());
    act(() => row('2026-02').querySelectorAll('td')[2]!.click());
    expect(onTogglePeriod.mock.calls).toEqual([['2026-01']]);
    expect(row('2026-02').querySelector('button')).toBeNull();
  });

  it('toggles once from the button of the row', () => {
    render(null);
    act(() => row('2026-01').querySelector('button')!.click());
    expect(onTogglePeriod).toHaveBeenCalledTimes(1);
  });

  it('reads the open period by its own dates', () => {
    render('2026-01');
    expect(container.querySelector('[data-panel="2026-01-01/2026-01-31"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-panel]')).toHaveLength(1);
  });

  it('ends with the bank balance where the banks report one', () => {
    render(null, { shown: withBalances });
    expect(container.querySelector('thead')!.textContent).toContain('Bank balance');
    expect(container.querySelector('thead')!.textContent).not.toContain('Running net');
    expect(row('2026-01').textContent).toBe('January 2026$100.00-$60.00$40.00$300.003');
    expect(row('2026-02').querySelectorAll('td')[5]!.textContent).toBe('–');
  });

  it('explains how the balance of an open period changed', () => {
    render('2026-01', { shown: withBalances });
    const steps = [...container.querySelectorAll('dl:not(.grid) > div')].map(step => step.textContent);
    expect(steps).toEqual([
      'Opening bank balance$500.00',
      'Net$40.00',
      'Other changes-$240.00',
      'Closing bank balance$300.00',
    ]);
  });

  it('does not explain the balance by a net that counts only some of the money', () => {
    render('2026-01', { shown: withBalances, explainsBankBalance: false });
    expect(container.textContent).not.toContain('Other changes');
    // The balance itself is still there.
    expect(container.textContent).toContain('Last reported on 30/01/2026');
  });

  it('splits the balance of an open period into its accounts, when it has several', () => {
    const accountRows = () =>
      [...container.querySelectorAll('table table tr')].map(line =>
        [...line.querySelectorAll('td')].map(cell => cell.textContent),
      );
    render('2026-01', { shown: withBalances });
    expect(accountRows()).toEqual([]);

    const split = {
      ...withBalances,
      // Account b reported its first balance during January.
      openingBankBalance: balance(500, [], [held('a', 500)]),
      periods: [
        { ...report.periods[0], bankBalance: balance(300, [], [held('a', 380), held('b', -80)]) },
        report.periods[1],
      ],
    };
    render('2026-01', { shown: split });
    // Accounts in dollars only do not repeat the amount in the currencies' column.
    expect(accountRows().slice(1)).toEqual([
      ['Account a', '', '$500.00', '-$120.00', '$380.00'],
      ['Account b', '', '–', '–', '-$80.00'],
      ['Total', '$500.00', '-$200.00', '$300.00'],
    ]);
  });

  it('exports the periods', () => {
    expect(periodsCsv(withBalances.periods as never).split('\n').slice(1)).toEqual([
      '2026-01,2026-01-01,2026-01-31,100.00,-60.00,40.00,40.00,300.00,3',
      '2026-02,2026-02-01,2026-02-10,0.00,0.00,0.00,40.00,,0',
    ]);
  });
});

describe('the balance report’s totals', () => {
  const renderTotals = (unconvertedCount: number): void =>
    act(() =>
      root.render(
        <BalanceTotals
          totals={{ ...report.total, unconvertedCount } as never}
          average={{ count: 2, length: 'MONTHLY' }}
        />,
      ),
    );

  it('shows each figure in dollars, on average, and in the currencies that have it', () => {
    renderTotals(0);
    const [income, expense, net] = [...container.querySelectorAll('dd')].map(tile =>
      tile.textContent!.replace(/[\u2066\u2069]/g, ''),
    );
    expect(income).toBe('$100.00$50 a month on average₪370.00');
    expect(expense).toBe('-$60.00-$30 a month on average-€50.00');
    expect(net).toBe('$40.00$20 a month on average-€50.00₪370.00');
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('says when transactions had no exchange rate', () => {
    renderTotals(2);
    expect(container.querySelector('[role="status"]')!.textContent).toContain(
      '2 transactions count as $0',
    );
  });
});

describe('the bank balance', () => {
  it('lists its accounts, each in the same colour whichever periods it is in', () => {
    const both = balance(300, [], [held('a', 380), held('b', -80)]);
    const accounts = bankAccountsOf([null, balance(-80, [], [held('b', -80)]), both]);
    expect(accounts.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(accounts).toEqual(bankAccountsOf([both]));
    expect(new Set(accounts.map(({ color }) => color)).size).toBe(2);

    act(() => root.render(<BankBalanceTile balance={both as never} bankAccounts={accounts} />));
    const lines = [...container.querySelector('ul')!.children].map(line => line.textContent);
    expect(lines).toEqual(['Account a$380.00', 'Account b-$80.00']);
  });

  it('names the currencies it had to leave out', () => {
    act(() => root.render(<BankBalanceTile balance={balance(1100, ['SEK']) as never} bankAccounts={[]} />));
    expect(container.textContent).toContain('$1,100.00');
    expect(container.querySelector('li')!.textContent).toBe('₪370.00');
    expect(container.querySelector('[role="status"]')!.textContent).toBe(
      'Without SEK: no exchange rate was found.',
    );
  });
});
