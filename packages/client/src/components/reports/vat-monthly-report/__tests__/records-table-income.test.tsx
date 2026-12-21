import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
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

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Business = { __typename: string; id: string; name: string };

function makeIncome(business: Business, index: number): Record<string, unknown> {
  return {
    id: `document-${index}:income`,
    business,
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
    localVat: { formatted: '₪ 17', raw: 17 },
    foreignVatAfterDeduction: { formatted: '₪ 17', raw: 17 },
    localVatAfterDeduction: { formatted: '₪ 17', raw: 17 },
    roundedLocalVatAfterDeduction: { formatted: '₪ 17', raw: 17 },
    taxReducedLocalAmount: { formatted: '₪ 100', raw: 100 },
    recordType: 'INCOME',
  };
}

describe('VAT report income table', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function renderIncome(income: Array<Record<string, unknown>>): void {
    act(() => {
      root.render(
        <MemoryRouter>
          <RecordsTable
            // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- `useFragment` is mocked to the identity
            side="income"
            records={income as any}
            toggleMergeCharge={() => {}}
            mergeSelectedCharges={new Set()}
            rowFilter={{ search: '', onlyNotApproved: false }}
            onReportChanged={() => {}}
          />
        </MemoryRouter>,
      );
    });
  }

  it('links a business to its business page', () => {
    renderIncome([makeIncome({ __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme' }, 0)]);
    const link = container.querySelector('tbody a[href="/businesses/b-1"]');
    expect(link?.textContent).toBe('Acme');
    expect(link?.getAttribute('target')).toBe('_blank');
  });

  it('links a tax-category business to its tax category page', () => {
    renderIncome([makeIncome({ __typename: 'TaxCategory', id: 'tc-1', name: 'Sales' }, 0)]);
    const link = container.querySelector('tbody a[href="/tax-categories/tc-1"]');
    expect(link?.textContent).toBe('Sales');
    expect(container.querySelector('tbody a[href="/businesses/tc-1"]')).toBeNull();
  });
});
