import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecordsTable } from '../records-section/records-table.js';

// The table reads its records through Relay: `useFragment` hands back the plain fixture it is given
// (see `src/relay/testing.ts`). The charge detail panel only mounts on expansion.
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../../relay/all-charges/row-expansion.js', () => ({
  RowExpansion: ({ chargeId }: { chargeId: string }) => <div data-testid="expansion">{chargeId}</div>,
}));

vi.mock('../../../../relay/all-charges/charges-list.js', () => ({
  useRefreshCharge: () => () => undefined,
}));

vi.mock('../../../common/inputs/update-accountant-status.js', () => ({
  UpdateAccountantStatus: () => <button type="button">approve</button>,
}));

vi.mock('../../../charges/charge-actions-menu.js', () => ({
  ChargeActionsMenu: () => null,
}));

const EXPENSE_COUNT = 25;
const AMOUNT_PER_ROW = 100;
const VAT_PER_ROW = 17;

const expenses = Array.from({ length: EXPENSE_COUNT }, (_, index) => ({
  id: `document-${index}:expense`,
  business: {
    __typename: 'LtdFinancialEntity',
    id: `business-${index}`,
    name: `Business ${index}`,
  },
  charge: { __typename: 'CommonCharge', id: `charge-${index}`, accountantApproval: 'UNAPPROVED', userDescription: null },
  vatNumber: `1234${index}`,
  image: null,
  allocationNumber: null,
  documentSerial: `INV-${index}`,
  documentDate: '2026-01-01',
  chargeDate: '2026-01-01',
  chargeId: `charge-${index}`,
  amount: { formatted: '₪ 117', raw: 117 },
  localAmount: { formatted: '₪ 117', raw: 117 },
  localVat: { formatted: '₪ 17', raw: VAT_PER_ROW },
  foreignVatAfterDeduction: { formatted: '₪ 17', raw: VAT_PER_ROW },
  localVatAfterDeduction: { formatted: '₪ 17', raw: VAT_PER_ROW },
  roundedLocalVatAfterDeduction: { formatted: '₪ 17', raw: VAT_PER_ROW },
  taxReducedLocalAmount: { formatted: '₪ 100', raw: AMOUNT_PER_ROW },
  recordType: 'INVOICE',
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <MemoryRouter>
        <RecordsTable
          // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- `useFragment` is mocked to the identity
          side="expenses"
            records={expenses as any}
          toggleMergeCharge={() => {}}
          mergeSelectedCharges={new Set()}
          rowFilter={{ search: '', onlyNotApproved: false }}
          onReportChanged={() => {}}
        />
      </MemoryRouter>,
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('VAT report expenses table', () => {
  it('renders every expense row', () => {
    // The reported bug: the shared feature set registered a paginated row model, so this table —
    // which renders no pagination control — showed only TanStack's default 10 rows.
    expect(container.querySelectorAll('tbody tr')).toHaveLength(EXPENSE_COUNT);
  });

  it('carries the running totals through to the last row', () => {
    const rows = [...container.querySelectorAll('tbody tr')];
    const headers = [...container.querySelectorAll('thead th')].map(th => th.textContent?.trim());
    const cumulativeAmountIndex = headers.indexOf('Cum. before VAT ₪');
    const cumulativeVatIndex = headers.indexOf('Cum. VAT ₪');

    expect(cumulativeAmountIndex).toBeGreaterThanOrEqual(0);
    expect(cumulativeVatIndex).toBeGreaterThanOrEqual(0);

    // Why this table must not paginate: the cumulative columns are a running total over the whole
    // list, so the final row is only correct when every row before it is on screen.
    const lastRow = rows.at(-1)!.querySelectorAll('td');
    // The cells render through `formatStringifyAmount`, which groups thousands.
    const formatted = (value: number): string => value.toLocaleString('en-US');
    expect(lastRow[cumulativeAmountIndex]?.textContent).toContain(
      formatted(AMOUNT_PER_ROW * EXPENSE_COUNT),
    );
    expect(lastRow[cumulativeVatIndex]?.textContent).toContain(
      formatted(VAT_PER_ROW * EXPENSE_COUNT),
    );
  });

  it('shows the converted VAT of a foreign-currency document, with the original under it', () => {
    act(() => {
      root.render(
        <MemoryRouter>
          <RecordsTable
            side="expenses"
            records={
              [
                {
                  ...expenses[0],
                  amount: { formatted: '$ 117', raw: 117 },
                  localAmount: { formatted: '₪ 427.05', raw: 427.05 },
                  localVat: null,
                  foreignVat: { formatted: '$ 17', raw: 17 },
                  foreignVatAfterDeduction: { formatted: '$ 17', raw: 17 },
                  localVatAfterDeduction: { formatted: '₪ 62.05', raw: 62.05 },
                  roundedLocalVatAfterDeduction: { formatted: '₪ 62', raw: 62 },
                },
                // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- `useFragment` is mocked to the identity
              ] as any
            }
            toggleMergeCharge={() => {}}
            mergeSelectedCharges={new Set()}
            rowFilter={{ search: '', onlyNotApproved: false }}
            onReportChanged={() => {}}
          />
        </MemoryRouter>,
      );
    });

    const headers = [...container.querySelectorAll('thead th')].map(th => th.textContent?.trim());
    const cell = container.querySelectorAll('tbody tr td')[headers.indexOf('VAT ₪')];
    expect(cell?.textContent).toBe('₪ 62.05$ 17');
  });

  it('links a business to its business page', () => {
    const link = container.querySelector('tbody a[href="/businesses/business-0"]');
    expect(link?.textContent).toBe('Business 0');
  });

  it('links a tax-category business to its tax category page', () => {
    act(() => {
      root.render(
        <MemoryRouter>
          <RecordsTable
            // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- `useFragment` is mocked to the identity
            side="expenses"
            records={[
                  {
                    ...expenses[0],
                    business: { __typename: 'TaxCategory', id: 'tc-1', name: 'VAT' },
                  },
                ] as any}
            toggleMergeCharge={() => {}}
            mergeSelectedCharges={new Set()}
            rowFilter={{ search: '', onlyNotApproved: false }}
          onReportChanged={() => {}}
          />
        </MemoryRouter>,
      );
    });
    const link = container.querySelector('tbody a[href="/tax-categories/tc-1"]');
    expect(link?.textContent).toBe('VAT');
    expect(container.querySelector('tbody a[href="/businesses/tc-1"]')).toBeNull();
  });

  it('names the expenses as deductible', () => {
    expect(container.querySelector('h2')?.textContent).toBe('Deductible expenses');
  });

  it('opens the charge under the row when the row is clicked, as on All Charges', () => {
    const firstRow = container.querySelector<HTMLTableRowElement>('tbody tr')!;
    const serialCell = [...firstRow.querySelectorAll('td')].find(td =>
      td.textContent?.includes('INV-0'),
    )!;
    act(() => {
      serialCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(firstRow.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-testid="expansion"]')?.textContent).toBe('charge-0');

    act(() => {
      serialCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="expansion"]')).toBeNull();
  });

  it('does not open the charge when a control on the row is clicked', () => {
    const firstRow = container.querySelector<HTMLTableRowElement>('tbody tr')!;
    const approve = [...firstRow.querySelectorAll('button')].find(b => b.textContent === 'approve')!;
    act(() => {
      approve.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="expansion"]')).toBeNull();
  });
});
