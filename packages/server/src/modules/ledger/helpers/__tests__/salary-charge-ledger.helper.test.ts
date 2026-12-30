import { describe, expect, it } from 'vitest';
import type { AdminContext } from '../../../admin-context/types.js';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import type { IGetSalaryRecordsByChargeIdsResult } from '../../../salaries/types.js';
import type { LedgerProto } from '../../../../shared/types/index.js';
import {
  employeeOpenBalances,
  generateEntriesFromSalaryRecords,
  getMonthlyExpensesEntriesProto,
  isSocialSecurityRounding,
  salaryRefundBatchEntries,
  salaryTransfers,
  withholdFromCredits,
} from '../salary-charge-ledger.helper.js';

/* All IDs and amounts below are made up. */
const OWNER = 'owner-1';
const CHARGE = 'charge-1';

const salaries = {
  taxDeductionsBusinessId: 'tax-deductions',
  zkufotExpensesTaxCategoryId: 'tc-zkufot-expenses',
  zkufotIncomeTaxCategoryId: 'tc-zkufot-income',
  socialSecurityExpensesTaxCategoryId: 'tc-social-security',
  salaryExpensesTaxCategoryId: 'tc-salary',
  trainingFundExpensesTaxCategoryId: 'tc-training-fund',
  pensionExpensesTaxCategoryId: 'tc-pension',
  compensationFundExpensesTaxCategoryId: 'tc-compensations',
} as unknown as AdminContext['salaries'];

const adminContext = {
  salaries,
  authorities: { socialSecurityBusinessId: 'social-security' },
  defaultLocalCurrency: 'ILS',
} as unknown as Pick<AdminContext, 'salaries' | 'authorities' | 'defaultLocalCurrency'>;

const charge = { id: CHARGE, owner_id: OWNER } as unknown as IGetChargesByIdsResult;

function record(
  overrides: Record<string, string | number | null>,
): IGetSalaryRecordsByChargeIdsResult {
  return {
    employee_id: 'employee-1',
    month: '2024-03',
    base_salary: '10000.00',
    global_additional_hours: null,
    bonus: null,
    gift: null,
    recovery: null,
    vacation_takeout: null,
    travel_and_subsistence: null,
    social_security_amount_employee: null,
    social_security_amount_employer: null,
    health_payment_amount: null,
    tax_amount: null,
    pension_employee_amount: null,
    pension_employer_amount: null,
    compensations_employer_amount: null,
    pension_fund_id: 'pension-fund',
    training_fund_employee_amount: null,
    training_fund_employer_amount: null,
    training_fund_id: 'training-fund',
    zkufot: null,
    voluntary_deductions: null,
    ...overrides,
  } as unknown as IGetSalaryRecordsByChargeIdsResult;
}

const fullRecord = record({
  employee_id: 'employee-1',
  base_salary: '10000.00',
  global_additional_hours: '250.50',
  bonus: '1000.00',
  gift: '200.00',
  recovery: '300.00',
  vacation_takeout: '150.25',
  travel_and_subsistence: '400.00',
  social_security_amount_employee: '500.00',
  social_security_amount_employer: '700.00',
  health_payment_amount: '300.00',
  tax_amount: '1200.00',
  pension_employee_amount: '600.00',
  pension_employer_amount: '650.00',
  compensations_employer_amount: '833.00',
  training_fund_employee_amount: '250.00',
  training_fund_employer_amount: '750.00',
  zkufot: 120,
});

const secondRecord = record({
  employee_id: 'employee-2',
  base_salary: '8000.00',
  bonus: '500.00',
  social_security_amount_employee: '300.00',
  social_security_amount_employer: '450.00',
  health_payment_amount: '200.00',
  tax_amount: '700.00',
  pension_employee_amount: '480.00',
  pension_employer_amount: '520.00',
  compensations_employer_amount: '666.50',
});

/** A month on unpaid leave whose deposits went on: the employee's share comes to a net of -700. */
const unpaidRecord = record({
  employee_id: 'employee-3',
  base_salary: '0.00',
  social_security_amount_employee: '30.00',
  health_payment_amount: '70.00',
  pension_employee_amount: '600.00',
});

function amounts(result: ReturnType<typeof generateEntriesFromSalaryRecords>) {
  return Object.fromEntries(
    result.monthlyEntriesProto.map(entry => [
      `${entry.taxCategoryId}:${entry.isCredit ? 'credit' : 'debit'}`,
      entry.amount,
    ]),
  );
}

/**
 * Characterisation of the amounts the salary ledger helper produces: the monthly expense
 * prototypes (salary expense plus the employer-side costs) are what the employer cost helper
 * of form 973 shares, so they must not change when that logic is moved.
 */
describe('generateEntriesFromSalaryRecords', () => {
  it('books salary expense and the employer-side costs of one record', () => {
    const result = generateEntriesFromSalaryRecords([fullRecord], charge, adminContext);

    expect(result.month).toBe('2024-03');
    expect(amounts(result)).toEqual({
      'tc-zkufot-expenses:debit': 120,
      'tc-zkufot-income:credit': 120,
      'tc-social-security:debit': 700,
      // base + additional hours + bonus + gift + recovery + vacation takeout + travel
      'tc-salary:debit': 12300.75,
      'tc-training-fund:debit': 750,
      'tc-pension:debit': 650,
      'tc-compensations:debit': 833,
    });
  });

  it('sums the monthly expense amounts over several records', () => {
    const result = generateEntriesFromSalaryRecords(
      [fullRecord, secondRecord],
      charge,
      adminContext,
    );

    expect(amounts(result)).toEqual({
      'tc-zkufot-expenses:debit': 120,
      'tc-zkufot-income:credit': 120,
      'tc-social-security:debit': 1150,
      'tc-salary:debit': 20800.75,
      'tc-training-fund:debit': 750,
      'tc-pension:debit': 1170,
      'tc-compensations:debit': 1499.5,
    });
  });

  it('treats missing optional amounts as zero', () => {
    const result = generateEntriesFromSalaryRecords(
      [record({ base_salary: '5000.00' })],
      charge,
      adminContext,
    );

    expect(amounts(result)).toEqual({
      'tc-zkufot-expenses:debit': 0,
      'tc-zkufot-income:credit': 0,
      'tc-social-security:debit': 0,
      'tc-salary:debit': 5000,
      'tc-training-fund:debit': 0,
      'tc-pension:debit': 0,
      'tc-compensations:debit': 0,
    });
  });

  it('generates the per-account entries (direct payment, funds, social security, tax)', () => {
    const { entries } = generateEntriesFromSalaryRecords([fullRecord], charge, adminContext);

    const byAccount = Object.fromEntries(
      entries.map(entry => [
        entry.creditAccountID1 ?? entry.debitAccountID1,
        entry.localCurrencyCreditAmount1,
      ]),
    );
    expect(byAccount).toEqual({
      // salary 12300.75 - social security 500 - health 300 - tax 1200 - pension 600 - training 250
      'employee-1': 9450.75,
      // employee 500 + employer 700 + health 300
      'social-security': 1500,
      // pension employee 600 + employer 650 + compensations 833
      'pension-fund': 2083,
      // training fund employee 250 + employer 750
      'training-fund': 1000,
      'tax-deductions': 1200,
    });
    expect(entries.every(entry => entry.chargeId === CHARGE && entry.ownerId === OWNER)).toBe(true);
  });

  it('books a net below zero as what the employee owes', () => {
    const { entries } = generateEntriesFromSalaryRecords([unpaidRecord], charge, adminContext);

    const employeeEntry = entries.find(entry => entry.debitAccountID1 === 'employee-3');
    expect(employeeEntry).toMatchObject({
      localCurrencyCreditAmount1: 700,
      localCurrencyDebitAmount1: 700,
    });
    expect(employeeEntry?.creditAccountID1).toBeUndefined();
  });

  it('rejects a record without a base salary', () => {
    expect(() =>
      generateEntriesFromSalaryRecords([record({ base_salary: null })], charge, adminContext),
    ).toThrow(/missing amount/);
  });

  it('rejects an empty record list', () => {
    expect(() => generateEntriesFromSalaryRecords([], charge, adminContext)).toThrow(
      /No salary records found/,
    );
  });
});

describe('getMonthlyExpensesEntriesProto', () => {
  it('rejects missing salary tax categories', () => {
    expect(() =>
      getMonthlyExpensesEntriesProto({
        salaryExpensesAmount: 1,
        socialSecurityExpensesAmount: 0,
        pensionFundExpensesAmount: 0,
        compensationProvidentFundExpensesAmount: 0,
        trainingFundExpensesAmount: 0,
        zkufotAmount: 0,
        salaries: {} as AdminContext['salaries'],
      }),
    ).toThrow('Missing salary tax categories');
  });
});

describe('salaryRefundBatchEntries', () => {
  const base = {
    date: '2025-12-04' as const,
    ownerId: OWNER,
    chargeId: CHARGE,
    currency: 'ILS' as never,
  };

  it('credits each refunded employee the refund, to split the batch by', () => {
    const entries = salaryRefundBatchEntries({
      ...base,
      refunds: new Map([['employee-gil', 239]]),
      ownTransferEntries: [],
    });
    expect(entries).toEqual([
      expect.objectContaining({
        creditAccountID1: 'employee-gil',
        localCurrencyCreditAmount1: 239,
        localCurrencyDebitAmount1: 239,
      }),
    ]);
    expect(entries[0].debitAccountID1).toBeUndefined();
  });

  it('leaves out an employee paid by a transfer of their own', () => {
    const ownTransfer = { debitAccountID1: 'employee-gil' } as LedgerProto;
    expect(
      salaryRefundBatchEntries({
        ...base,
        refunds: new Map([
          ['employee-gil', 239],
          ['employee-dana', 50],
        ]),
        ownTransferEntries: [ownTransfer],
      }).map(entry => entry.creditAccountID1),
    ).toEqual(['employee-dana']);
  });
});

/** A record of a net salary of `net`, with no deductions of any kind. */
const netRecord = (employeeId: string, net: number, voluntaryDeductions: string | null = null) =>
  record({
    employee_id: employeeId,
    base_salary: String(net),
    voluntary_deductions: voluntaryDeductions,
  });

describe('salaryTransfers', () => {
  it('transfers a net salary whole', () => {
    expect(salaryTransfers([netRecord('employee-1', 9000)], new Map())).toEqual(
      new Map([['employee-1', { withheld: 0, balance: 0 }]]),
    );
  });

  it('holds voluntary deductions back, and leaves them to settle what the employee owes', () => {
    expect(salaryTransfers([netRecord('employee-1', 9000, '1400.00')], new Map())).toEqual(
      new Map([['employee-1', { withheld: 1400, balance: 1400 }]]),
    );
  });

  it('transfers nothing of a net below zero, which the employee owes', () => {
    expect(salaryTransfers([unpaidRecord], new Map())).toEqual(
      new Map([['employee-3', { withheld: 700, balance: -700 }]]),
    );
  });

  it('transfers refunded expenses on top, also to an employee without a salary record', () => {
    expect(
      salaryTransfers(
        [netRecord('employee-1', 9000, '1400.00')],
        new Map([
          ['employee-1', 250],
          ['employee-2', 80],
        ]),
      ),
    ).toEqual(
      new Map([
        ['employee-1', { withheld: 1400, balance: 1150 }],
        ['employee-2', { withheld: 0, balance: -80 }],
      ]),
    );
  });

  it('sets a refund off against a net below zero', () => {
    expect(salaryTransfers([unpaidRecord], new Map([['employee-3', 1000]]))).toEqual(
      new Map([['employee-3', { withheld: 700, balance: -1000 }]]),
    );
    expect(salaryTransfers([unpaidRecord], new Map([['employee-3', 200]]))).toEqual(
      new Map([['employee-3', { withheld: 700, balance: -700 }]]),
    );
  });
});

describe('withholdFromCredits', () => {
  const credit = (employeeId: string, amount: number, id = employeeId) =>
    ({
      id,
      creditAccountID1: employeeId,
      localCurrencyCreditAmount1: amount,
      localCurrencyDebitAmount1: amount,
    }) as LedgerProto;
  const held = (employeeId: string, withheld: number) =>
    new Map([[employeeId, { withheld, balance: 0 }]]);

  it('leaves the credits of others as they are', () => {
    const credits = [credit('employee-1', 9000), credit('pension-fund', 2000)];
    expect(withholdFromCredits(credits, held('employee-2', 500))).toEqual(credits);
  });

  it('takes what is held back off the salary, and leaves the refund', () => {
    expect(
      withholdFromCredits(
        [credit('employee-1', 9000), credit('employee-1', 250, 'refund')],
        held('employee-1', 1400),
      ),
    ).toEqual([credit('employee-1', 7600), credit('employee-1', 250, 'refund')]);
  });

  it('goes on to the next credit when the first does not cover it, and drops what is used up', () => {
    expect(
      withholdFromCredits(
        [credit('employee-1', 300), credit('employee-1', 1000, 'refund')],
        held('employee-1', 700),
      ),
    ).toEqual([credit('employee-1', 600, 'refund')]);
  });
});

describe('employeeOpenBalances', () => {
  const refunds = new Map([['employee-1', 250]]);
  const open = (amount: number, records = [netRecord('employee-1', 9000)]) =>
    employeeOpenBalances(
      salaryTransfers(records, refunds),
      refunds,
      new Map([['employee-1', { amount }]]),
    );

  it('allows an employee to stay open by exactly the refund', () => {
    expect(open(-250)).toEqual({ allowed: ['employee-1'], errors: [] });
  });

  it('reports a gap that is not the refund', () => {
    const result = open(-251.3);
    expect(result.allowed).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining('paid 251.3 besides')]);
  });

  it('reports a refund that was not paid', () => {
    const result = employeeOpenBalances(salaryTransfers([], refunds), refunds, new Map());
    expect(result.errors).toEqual([expect.stringContaining('come to 250')]);
  });

  it('allows for a deduction next to the refund', () => {
    const records = [netRecord('employee-1', 9000, '1400.00')];
    expect(open(1150, records)).toEqual({ allowed: ['employee-1'], errors: [] });
    // 300 was transferred besides the salary less the deduction
    expect(open(1100, records).errors).toEqual([expect.stringContaining('paid 300 besides')]);
  });

  it('allows exactly the deduction or the net below zero, and nothing else', () => {
    const transfers = salaryTransfers(
      [netRecord('employee-1', 9000, '1400.00'), netRecord('employee-2', 9000), unpaidRecord],
      new Map(),
    );
    const allowed = (balances: Array<[string, number]>) =>
      employeeOpenBalances(
        transfers,
        new Map(),
        new Map(balances.map(([id, amount]) => [id, { amount }])),
      );
    expect(
      allowed([
        ['employee-1', 1400],
        ['employee-3', -700],
      ]),
    ).toEqual({ allowed: ['employee-1', 'employee-2', 'employee-3'], errors: [] });
    // the ledger reports these as unbalanced businesses
    expect(
      allowed([
        ['employee-1', 1390],
        ['employee-2', 5],
        ['employee-3', 700],
      ]),
    ).toEqual({ allowed: [], errors: [] });
  });
});

describe('isSocialSecurityRounding', () => {
  const payment = { debitAccountID1: 'social-security' } as LedgerProto;
  const isRounding = (amount: number, paymentEntries = [payment]) =>
    isSocialSecurityRounding({
      socialSecurityBusinessId: 'social-security',
      ledgerBalance: new Map([['social-security', { amount }]]),
      salaryRecordsCount: 2,
      paymentEntries,
    });

  it('is up to a shekel per salary record, paid over or under', () => {
    expect([-2, -1, 1, 2, 2.000_000_000_3].map(amount => isRounding(amount))).toEqual(
      Array.from({ length: 5 }, () => true),
    );
  });

  it('is not a balanced account, nor a larger difference', () => {
    expect([0, 0.000_000_1, 2.01, -3].map(amount => isRounding(amount))).toEqual(
      Array.from({ length: 4 }, () => false),
    );
  });

  it('is not what stays owed when the charge did not pay Bituach Leumi', () => {
    expect(isRounding(1, [{ debitAccountID1: 'employee-1' } as LedgerProto])).toBe(false);
  });
});
