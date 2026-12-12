// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { PayrollReconciliationKind } from '../../../gql/graphql.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { ReconciliationTable } from '../../charges/extended-info/payroll-reconciliation.js';

vi.mock('urql', () => ({ useQuery: vi.fn() }));

const fund = { __typename: 'LtdFinancialEntity' as const, id: 'f1', name: 'Example Pension Fund' };
const employee = { __typename: 'PersonalFinancialEntity' as const, id: 'w1', name: 'Noa Example' };

describe('Salary charge reconciliation', () => {
  it('highlights the lines that do not match', () => {
    const { container } = renderWithRouter(
      <ReconciliationTable
        reconciliation={{
          balanced: false,
          lines: [
            {
              kind: PayrollReconciliationKind.NetSalary,
              counterparty: employee,
              expected: 14_300,
              paid: 14_300,
              difference: 0,
              matched: true,
            },
            {
              kind: PayrollReconciliationKind.PensionFund,
              counterparty: fund,
              expected: 4160,
              paid: 3900,
              difference: -260,
              matched: false,
            },
          ],
        }}
      />,
    );
    expect(container.querySelector('[data-testid="reconciliation-unbalanced"]')?.textContent).toContain(
      '1 line',
    );
    const mismatches = container.querySelectorAll('[data-testid="reconciliation-mismatch"]');
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0].textContent).toContain('Example Pension Fund');
    expect(mismatches[0].textContent).toContain('Mismatch');
    expect(container.querySelectorAll('[data-testid="reconciliation-line"]')).toHaveLength(1);
  });

  it('says so when every payment matches', () => {
    const { container } = renderWithRouter(
      <ReconciliationTable reconciliation={{ balanced: true, lines: [] }} />,
    );
    expect(container.querySelector('[data-testid="reconciliation-balanced"]')).not.toBeNull();
  });
});
