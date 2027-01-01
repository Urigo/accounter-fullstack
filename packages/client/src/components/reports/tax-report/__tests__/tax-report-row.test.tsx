import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportCommentaryRow_commentary$key } from '../../../../relay/__generated__/ReportCommentaryRow_commentary.graphql.js';
import { fragmentKey } from '../../../../relay/testing.js';
import {
  componentRows,
  ROW_TEXTS,
  type TaxReportComponent,
  type TaxReportLine,
  type TaxReportYear,
} from '../row-explanations.js';
import { TaxReportRow } from '../tax-report-row.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function component(
  kind: TaxReportComponent['kind'],
  raw: number,
  extra: Partial<TaxReportComponent> = {},
): TaxReportComponent {
  return {
    kind,
    reversed: false,
    name: null,
    year: null,
    rate: null,
    base: null,
    amount: { raw, formatted: `₪ ${raw.toFixed(2)}` },
    ...extra,
  };
}

/** All amounts are made up */
function yearOf(year: number, line: TaxReportLine, components: TaxReportComponent[]) {
  return { year, explanations: [{ line, components }] } as unknown as TaxReportYear;
}

describe('componentRows', () => {
  it('lines up the components of the years, each trip on its own row', () => {
    const rows = componentRows('BUSINESS_TRIPS_EXCESS', [
      yearOf(2025, 'BUSINESS_TRIPS_EXCESS', [
        component('BUSINESS_TRIP', 10, { name: 'Oslo' }),
        component('BUSINESS_TRIP', 20, { name: 'Oslo' }),
        component('YEAR_END_BUSINESS_TRIPS', 0),
        component('ROUNDING', 0.01),
      ]),
      yearOf(2024, 'BUSINESS_TRIPS_EXCESS', [
        component('BUSINESS_TRIP', 5, { name: 'Lisbon' }),
        component('YEAR_END_BUSINESS_TRIPS', 0),
      ]),
    ]);
    expect(rows.map(({ label, byYear }) => [label, ...byYear.map(c => c?.amount.raw)])).toEqual([
      ['Trip: Oslo', 10, undefined],
      ['Trip: Oslo', 20, undefined],
      ['Trip: Lisbon', undefined, 5],
      ['Rounding', 0.01, undefined],
    ]);
  });

  it('says when the sign of a component is reversed', () => {
    const [row] = componentRows('TAXABLE_LOSS', [
      yearOf(2025, 'TAXABLE_LOSS', [component('TAXABLE_INCOME', 100, { reversed: true })]),
    ]);
    expect(row?.label).toBe('Taxable Income, with the sign reversed');
  });
});

describe('TaxReportRow', () => {
  let container: HTMLTableSectionElement;
  let root: Root;

  beforeEach(() => {
    const table = document.createElement('table');
    container = document.createElement('tbody');
    table.append(container);
    document.body.append(table);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  // the tooltip around the toggle is a button too: the toggle is the inner one
  const open = () => act(() => container.querySelector<HTMLElement>('button button')!.click());

  it('opens to its meaning, its formula and components that end in the total', () => {
    const year = yearOf(2025, 'TAXABLE_LOSS', [
      component('TAXABLE_INCOME', 500, { reversed: true }),
      component('SPECIAL_TAXABLE_INCOME', -80, { reversed: true }),
    ]);
    act(() =>
      root.render(
        <TaxReportRow
          label="Taxable Loss"
          text={ROW_TEXTS.taxableLoss}
          years={[year]}
          value={() => '₪ 420.00'}
          line="TAXABLE_LOSS"
        />,
      ),
    );
    expect(container.textContent).not.toContain(ROW_TEXTS.taxableLoss.meaning);
    open();
    expect(container.textContent).toContain(ROW_TEXTS.taxableLoss.meaning);
    expect(container.textContent).toContain(ROW_TEXTS.taxableLoss.formula);
    expect(
      [...container.querySelectorAll('[data-testid="tax-report-component"]')].map(
        row => row.textContent,
      ),
    ).toEqual([
      'Taxable Income, with the sign reversed₪ 500.00',
      'Income with Special Tax Rate, with the sign reversed₪ -80.00',
    ]);
    expect(container.lastElementChild?.textContent).toBe('Total: Taxable Loss₪ 420.00');
  });

  it('shows the amount and the rate a component comes from', () => {
    const year = yearOf(2025, 'ANNUAL_TAX_EXPENSE', [
      component('TAX_ON_ALL_INCOME', 23, { base: { formatted: '₪ 100.00' }, rate: 0.23 }),
    ]);
    act(() =>
      root.render(
        <TaxReportRow
          label="Annual Tax Expense"
          text={ROW_TEXTS.annualTaxExpense}
          years={[year]}
          value={() => '₪ 23.00'}
          line="ANNUAL_TAX_EXPENSE"
        />,
      ),
    );
    open();
    expect(container.textContent).toContain('₪ 100.00 × 23.0%');
  });

  it('explains a row of ledger records even when it has none', () => {
    act(() =>
      root.render(
        <TaxReportRow
          label="Fines"
          text={ROW_TEXTS.fines}
          years={[yearOf(2025, 'TAXABLE_LOSS', [])]}
          value={() => '₪ 0.00'}
          commentary={fragmentKey<ReportCommentaryRow_commentary$key>({ records: [] })}
        />,
      ),
    );
    open();
    expect(container.textContent).toContain(ROW_TEXTS.fines.meaning);
    expect(container.querySelector('table')).toBeNull();
  });
});
