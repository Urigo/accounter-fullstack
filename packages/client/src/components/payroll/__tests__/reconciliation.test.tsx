// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  ChargePayrollSource,
  ChargePayrollStatus,
  PayrollReconciliationKind,
} from '../../../gql/schema-types.js';
import { UserContext, type UserInfo } from '../../../providers/user-context.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import {
  CalculatedPayroll,
  ReconciliationTable,
} from '../../charges/extended-info/payroll-reconciliation.js';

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
              deferred: false,
            },
            {
              kind: PayrollReconciliationKind.PensionFund,
              counterparty: fund,
              expected: 4160,
              paid: 3900,
              difference: -260,
              matched: false,
              deferred: false,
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

  it('marks the income tax paid with the next month and a funds batch', () => {
    const { container } = renderWithRouter(
      <ReconciliationTable
        expectedLabel="calculated payroll"
        reconciliation={{
          balanced: true,
          lines: [
            {
              kind: PayrollReconciliationKind.Funds,
              counterparty: fund,
              expected: 22_753,
              paid: 22_753,
              difference: 0,
              matched: true,
              deferred: false,
            },
            {
              kind: PayrollReconciliationKind.IncomeTax,
              counterparty: null,
              expected: 6760,
              paid: 0,
              difference: -6760,
              matched: true,
              deferred: true,
            },
          ],
        }}
      />,
    );
    expect(container.textContent).toContain('Every payment matches the calculated payroll');
    expect(container.textContent).toContain('Pension and training funds');
    expect(container.textContent).toContain('Next month');
    expect(container.querySelectorAll('[data-testid="reconciliation-mismatch"]')).toHaveLength(0);
  });
});

describe('Payroll that matches a salary charge', () => {
  const matchesFor = (role: string, source: ChargePayrollSource) => {
    const userContext = {
      context: { adminBusinessId: 'b1', memberships: [{ businessId: 'b1', role }] },
    } as unknown as UserInfo;
    const { container } = renderWithRouter(
      <UserContext.Provider value={{ userContext, setUserContext: () => {} }}>
        <CalculatedPayroll
          calculated={{
            month: '2026-06',
            status: ChargePayrollStatus.Matches,
            source,
            reason: null,
            reconciliation: null,
          }}
        />
      </UserContext.Provider>,
    );
    return container.querySelector('[data-testid="calculated-payroll-matches"]')?.textContent;
  };

  it.each([
    [ChargePayrollSource.ApprovedRun, 'the approved payroll run'],
    [ChargePayrollSource.Calculated, 'the payroll Accounter calculates'],
  ])(
    'tells the business owner how to attach it, and others that the owner does (%s)',
    (source, payroll) => {
      const forOwner = matchesFor('business_owner', source);
      expect(forOwner).toContain(`The payments match ${payroll}`);
      expect(forOwner).toContain('Generating the ledger of this charge writes its salary records.');

      const forAccountant = matchesFor('accountant', source);
      expect(forAccountant).toContain(`The payments match ${payroll}`);
      expect(forAccountant).toContain('The business owner attaches it to this charge');
    },
  );
});
