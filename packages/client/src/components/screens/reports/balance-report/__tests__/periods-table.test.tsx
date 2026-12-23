import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BalanceTotals } from '../balance-totals.js';
import { periodsCsv, PeriodsTable } from '../periods-table.js';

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
const report = {
  periods: [
    {
      key: '2026-01',
      fromDate: '2026-01-01',
      toDate: '2026-01-31',
      totals: totals(100, -60, 3),
      cumulativeNet: { raw: 40 },
    },
    {
      key: '2026-02',
      fromDate: '2026-02-01',
      toDate: '2026-02-10',
      totals: totals(0, 0, 0),
      cumulativeNet: { raw: 40 },
    },
  ],
  total: totals(100, -60, 3),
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

const render = (openPeriod: string | null): void =>
  act(() =>
    root.render(
      <PeriodsTable
        report={report as never}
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

  it('exports the periods', () => {
    expect(periodsCsv(report.periods as never).split('\n').slice(1)).toEqual([
      '2026-01,2026-01-01,2026-01-31,100.00,-60.00,40.00,40.00,3',
      '2026-02,2026-02-01,2026-02-10,0.00,0.00,0.00,40.00,0',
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
