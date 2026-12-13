import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IncomeTable } from '../income-section/income-table.js';

// The charge detail panel only mounts on expansion, but it pulls urql in through its imports.
vi.mock('../../../charges/charge-extended-info.js', () => ({
  ChargeExtendedInfo: () => null,
}));

vi.mock('../cells/accountant-approval.js', () => ({
  AccountantApproval: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Business = { __typename: string; id: string; name: string };

/**
 * `getFragmentData` is the identity function at runtime under the codegen client preset, so plain
 * fixture objects stand in for masked fragments.
 */
function makeIncome(business: Business, index: number): Record<string, unknown> {
  return {
    business,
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
          <IncomeTable
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- runtime-identity fragment masking
            data={{ income } as any}
            toggleMergeCharge={() => {}}
            mergeSelectedCharges={new Set()}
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
