import { describe, expect, it } from 'vitest';
import { reconcileSalaryCharge, type ReconciliationSalaryRow } from '../reconciliation.helper.js';

const WORKER_A = '00000000-0000-4000-8000-000000000201';
const WORKER_B = '00000000-0000-4000-8000-000000000202';
const PENSION_FUND = '00000000-0000-4000-8000-0000000000f1';
const SOCIAL_SECURITY = '00000000-0000-4000-8000-0000000000b1';
const TAX_AUTHORITY = '00000000-0000-4000-8000-0000000000b2';
const STRANGER = '00000000-0000-4000-8000-0000000000ee';

function row(employeeId: string, net: number): ReconciliationSalaryRow {
  return {
    employee_id: employeeId,
    direct_payment_amount: String(net),
    tax_amount: '1000',
    social_security_amount_employee: '300',
    social_security_amount_employer: '400',
    health_payment_amount: '200',
    pension_employee_amount: '600',
    pension_employer_amount: '650',
    compensations_employer_amount: '800',
    training_fund_employee_amount: null,
    training_fund_employer_amount: null,
    pension_fund_id: PENSION_FUND,
    training_fund_id: null,
  };
}

const ids = { socialSecurityBusinessId: SOCIAL_SECURITY, taxDeductionsBusinessId: TAX_AUTHORITY };

describe('reconcileSalaryCharge', () => {
  it('balances when every payment matches its salary records', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [row(WORKER_A, 9000), row(WORKER_B, 7000)],
      transactions: [
        { amount: '-9000', business_id: WORKER_A },
        { amount: '-7000', business_id: WORKER_B },
        { amount: '-4100', business_id: PENSION_FUND },
        { amount: '-1800', business_id: SOCIAL_SECURITY },
        { amount: '-2000', business_id: TAX_AUTHORITY },
      ],
    });
    expect(result.balanced).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(result.lines.find(line => line.kind === 'PENSION_FUND')).toMatchObject({
      expected: 4100,
      paid: 4100,
      matched: true,
    });
  });

  it('tolerates rounding up to one shekel', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [row(WORKER_A, 9000)],
      transactions: [
        { amount: '-9000.6', business_id: WORKER_A },
        { amount: '-2050', business_id: PENSION_FUND },
        { amount: '-900', business_id: SOCIAL_SECURITY },
        { amount: '-1000', business_id: TAX_AUTHORITY },
      ],
    });
    expect(result.balanced).toBe(true);
  });

  it('lists a short net transfer, a missing payment and an unexpected one', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [row(WORKER_A, 9000)],
      transactions: [
        { amount: '-8500', business_id: WORKER_A },
        { amount: '-2050', business_id: PENSION_FUND },
        { amount: '-1000', business_id: TAX_AUTHORITY },
        { amount: '-120', business_id: STRANGER },
      ],
    });
    expect(result.balanced).toBe(false);
    expect(result.mismatches).toEqual([
      expect.objectContaining({ kind: 'NET_SALARY', counterpartyId: WORKER_A, difference: -500 }),
      expect.objectContaining({ kind: 'SOCIAL_SECURITY', expected: 900, paid: 0 }),
      expect.objectContaining({ kind: 'UNEXPECTED', counterpartyId: STRANGER, paid: 120 }),
    ]);
  });

  it('cannot match an authority payment when the admin context does not name it', () => {
    const result = reconcileSalaryCharge({
      socialSecurityBusinessId: null,
      taxDeductionsBusinessId: TAX_AUTHORITY,
      salaryRows: [row(WORKER_A, 9000)],
      transactions: [
        { amount: '-9000', business_id: WORKER_A },
        { amount: '-2050', business_id: PENSION_FUND },
        { amount: '-1000', business_id: TAX_AUTHORITY },
        { amount: '-900', business_id: SOCIAL_SECURITY },
      ],
    });
    expect(result.mismatches.map(line => line.kind)).toEqual(['SOCIAL_SECURITY', 'UNEXPECTED']);
  });
});
