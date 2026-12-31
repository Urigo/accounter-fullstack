import { describe, expect, it } from 'vitest';
import {
  reconcileSalaryCharge,
  unpaidIncomeTax,
  type ReconciliationSalaryRow,
} from '../reconciliation.helper.js';

const WORKER_A = '00000000-0000-4000-8000-000000000201';
const WORKER_B = '00000000-0000-4000-8000-000000000202';
const PENSION_FUND = '00000000-0000-4000-8000-0000000000f1';
const SOCIAL_SECURITY = '00000000-0000-4000-8000-0000000000b1';
const TAX_AUTHORITY = '00000000-0000-4000-8000-0000000000b2';
const STRANGER = '00000000-0000-4000-8000-0000000000ee';
const TRAINING_FUND = '00000000-0000-4000-8000-0000000000f2';
const EMPLOYEES_BATCH = '00000000-0000-4000-8000-0000000000c1';
const FUNDS_BATCH = '00000000-0000-4000-8000-0000000000c2';
const BANK = '00000000-0000-4000-8000-0000000000d1';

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

  const batches = {
    ...ids,
    batchedEmployeesBusinessId: EMPLOYEES_BATCH,
    batchedFundsBusinessId: FUNDS_BATCH,
  };
  const withTraining = (employeeId: string, net: number): ReconciliationSalaryRow => ({
    ...row(employeeId, net),
    training_fund_employee_amount: '250',
    training_fund_employer_amount: '750',
    training_fund_id: TRAINING_FUND,
  });

  it('matches batch transfers against the nets and deposits they pay, leaving fees out', () => {
    const result = reconcileSalaryCharge({
      ...batches,
      salaryRows: [withTraining(WORKER_A, 9000), withTraining(WORKER_B, 7000)],
      transactions: [
        { amount: '-16000', business_id: EMPLOYEES_BATCH },
        { amount: '-6100', business_id: FUNDS_BATCH },
        { amount: '-1800', business_id: SOCIAL_SECURITY },
        { amount: '-2000', business_id: TAX_AUTHORITY },
        { amount: '-5.4', business_id: BANK, is_fee: true },
      ],
    });
    expect(result.balanced).toBe(true);
    expect(result.lines.map(entry => [entry.kind, entry.counterpartyId, entry.expected])).toEqual([
      ['SOCIAL_SECURITY', SOCIAL_SECURITY, 1800],
      ['INCOME_TAX', TAX_AUTHORITY, 2000],
      ['NET_SALARY', EMPLOYEES_BATCH, 16000],
      ['FUNDS', FUNDS_BATCH, 6100],
    ]);
  });

  it('keeps an employee paid on their own out of the batch', () => {
    const result = reconcileSalaryCharge({
      ...batches,
      salaryRows: [row(WORKER_A, 9000), row(WORKER_B, 7000)],
      transactions: [
        { amount: '-9000', business_id: WORKER_A },
        { amount: '-6000', business_id: EMPLOYEES_BATCH },
        { amount: '-4100', business_id: PENSION_FUND },
        { amount: '-1800', business_id: SOCIAL_SECURITY },
        { amount: '-2000', business_id: TAX_AUTHORITY },
      ],
    });
    expect(result.mismatches).toEqual([
      expect.objectContaining({ kind: 'NET_SALARY', counterpartyId: EMPLOYEES_BATCH, difference: -1000 }),
    ]);
  });

  it('allows a shekel of rounding per employee on totals', () => {
    const result = reconcileSalaryCharge({
      ...batches,
      salaryRows: [row(WORKER_A, 9000), row(WORKER_B, 7000)],
      transactions: [
        { amount: '-16000', business_id: EMPLOYEES_BATCH },
        { amount: '-4100', business_id: FUNDS_BATCH },
        { amount: '-1802', business_id: SOCIAL_SECURITY },
        { amount: '-2000', business_id: TAX_AUTHORITY },
      ],
    });
    expect(result.balanced).toBe(true);
  });

  it('defers the tax of a charge that pays none, and expects it with the next month', () => {
    const odd = reconcileSalaryCharge({
      ...batches,
      salaryRows: [row(WORKER_A, 9000)],
      transactions: [
        { amount: '-9000', business_id: EMPLOYEES_BATCH },
        { amount: '-2050', business_id: FUNDS_BATCH },
        { amount: '-900', business_id: SOCIAL_SECURITY },
      ],
    });
    expect(odd.balanced).toBe(true);
    expect(odd.lines.find(entry => entry.kind === 'INCOME_TAX')).toMatchObject({
      expected: 1000,
      paid: 0,
      deferred: true,
      matched: true,
    });

    const even = (paidTax: string) =>
      reconcileSalaryCharge({
        ...batches,
        carriedIncomeTax: 1000,
        salaryRows: [row(WORKER_A, 9000)],
        transactions: [
          { amount: '-9000', business_id: EMPLOYEES_BATCH },
          { amount: '-2050', business_id: FUNDS_BATCH },
          { amount: '-900', business_id: SOCIAL_SECURITY },
          { amount: paidTax, business_id: TAX_AUTHORITY },
        ],
      });
    expect(even('-2000').balanced).toBe(true);
    expect(even('-1000').mismatches).toEqual([
      expect.objectContaining({ kind: 'INCOME_TAX', expected: 2000, paid: 1000, deferred: false }),
    ]);
  });

  it('does not defer the tax when the previous month is still unpaid', () => {
    const result = reconcileSalaryCharge({
      ...batches,
      carriedIncomeTax: 1000,
      salaryRows: [row(WORKER_A, 9000)],
      transactions: [
        { amount: '-9000', business_id: EMPLOYEES_BATCH },
        { amount: '-2050', business_id: FUNDS_BATCH },
        { amount: '-900', business_id: SOCIAL_SECURITY },
      ],
    });
    expect(result.mismatches).toEqual([
      expect.objectContaining({ kind: 'INCOME_TAX', expected: 2000, paid: 0 }),
    ]);
  });
});

describe('reconcileSalaryCharge with refunds paid with the salary', () => {
  const payments = [
    { amount: '-2050', business_id: PENSION_FUND },
    { amount: '-900', business_id: SOCIAL_SECURITY },
    { amount: '-1000', business_id: TAX_AUTHORITY },
  ];

  it('expects the net salary plus the refund in the transfer', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [{ ...row(WORKER_A, 9000), net_adjustment: 239 }],
      transactions: [{ amount: '-9239', business_id: WORKER_A }, ...payments],
    });
    expect(result.balanced).toBe(true);
    expect(result.lines.find(line => line.kind === 'NET_SALARY')).toMatchObject({
      expected: 9239,
      paid: 9239,
    });
  });

  it('counts refunds in a salary batch', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      batchedEmployeesBusinessId: EMPLOYEES_BATCH,
      salaryRows: [{ ...row(WORKER_A, 9000), net_adjustment: 239 }, row(WORKER_B, 7000)],
      transactions: [
        { amount: '-16239', business_id: EMPLOYEES_BATCH },
        { amount: '-4100', business_id: PENSION_FUND },
        { amount: '-1800', business_id: SOCIAL_SECURITY },
        { amount: '-2000', business_id: TAX_AUTHORITY },
      ],
    });
    expect(result.balanced).toBe(true);
  });

  it('flags a refund that was not transferred', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [{ ...row(WORKER_A, 9000), net_adjustment: 239 }],
      transactions: [{ amount: '-9000', business_id: WORKER_A }, ...payments],
    });
    expect(result.balanced).toBe(false);
    expect(result.mismatches).toEqual([
      expect.objectContaining({ kind: 'NET_SALARY', expected: 9239, paid: 9000 }),
    ]);
  });
});

describe('reconcileSalaryCharge with voluntary deductions', () => {
  const payments = [
    { amount: '-2050', business_id: PENSION_FUND },
    { amount: '-900', business_id: SOCIAL_SECURITY },
    { amount: '-1000', business_id: TAX_AUTHORITY },
  ];

  it('expects the net salary less an advance repaid from it', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [{ ...row(WORKER_A, 9000), voluntary_deductions: '2000' }],
      transactions: [{ amount: '-7000', business_id: WORKER_A }, ...payments],
    });
    expect(result.balanced).toBe(true);
    expect(result.lines.find(line => line.kind === 'NET_SALARY')).toMatchObject({
      expected: 7000,
      paid: 7000,
    });
  });

  it('nets a deduction and a refund of the same month', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [{ ...row(WORKER_A, 9000), voluntary_deductions: '1000', net_adjustment: 239 }],
      transactions: [{ amount: '-8239', business_id: WORKER_A }, ...payments],
    });
    expect(result.balanced).toBe(true);
  });
});

describe('reconcileSalaryCharge with a net below zero', () => {
  const authorities = [
    { amount: '-4100', business_id: PENSION_FUND },
    { amount: '-1800', business_id: SOCIAL_SECURITY },
    { amount: '-2000', business_id: TAX_AUTHORITY },
  ];
  const onUnpaidLeave = row(WORKER_B, -700);

  it('expects no transfer of it, and does not lower the batch by it', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      batchedEmployeesBusinessId: EMPLOYEES_BATCH,
      salaryRows: [row(WORKER_A, 9000), onUnpaidLeave],
      transactions: [{ amount: '-9000', business_id: EMPLOYEES_BATCH }, ...authorities],
    });
    expect(result.balanced).toBe(true);
    expect(result.lines.filter(line => line.kind === 'NET_SALARY')).toEqual([
      expect.objectContaining({ counterpartyId: EMPLOYEES_BATCH, expected: 9000, paid: 9000 }),
    ]);
  });

  it('reports a transfer to the employee as unexpected', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [row(WORKER_A, 9000), onUnpaidLeave],
      transactions: [
        { amount: '-9000', business_id: WORKER_A },
        { amount: '-50', business_id: WORKER_B },
        ...authorities,
      ],
    });
    expect(result.mismatches).toEqual([
      expect.objectContaining({ kind: 'UNEXPECTED', counterpartyId: WORKER_B, paid: 50 }),
    ]);
  });

  it('sets a refund off against it', () => {
    const result = reconcileSalaryCharge({
      ...ids,
      salaryRows: [row(WORKER_A, 9000), { ...onUnpaidLeave, net_adjustment: 1000 }],
      transactions: [
        { amount: '-9000', business_id: WORKER_A },
        { amount: '-300', business_id: WORKER_B },
        ...authorities,
      ],
    });
    expect(result.balanced).toBe(true);
  });
});

describe('unpaidIncomeTax', () => {
  const rows = [{ tax_amount: '1000' }, { tax_amount: '661' }];

  it('is the withheld tax its charges did not pay', () => {
    expect(
      unpaidIncomeTax({ salaryRows: rows, transactions: [], taxDeductionsBusinessId: TAX_AUTHORITY }),
    ).toBe(1661);
  });

  it('is zero once paid, within rounding, or when paid with the month before', () => {
    for (const amount of ['-1661', '-1660', '-3300']) {
      expect(
        unpaidIncomeTax({
          salaryRows: rows,
          transactions: [{ amount, business_id: TAX_AUTHORITY }],
          taxDeductionsBusinessId: TAX_AUTHORITY,
        }),
      ).toBe(0);
    }
  });
});
