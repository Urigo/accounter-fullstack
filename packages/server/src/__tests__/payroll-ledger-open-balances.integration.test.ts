import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { payrollBusiness } from './helpers/payroll-business.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * What a salary charge pays can differ from its salary records and still be right. Two months of two
 * workers, made up, entered as salary records and paid in one batch each:
 *
 * - in June worker B is on unpaid leave while their pension deposits go on. Their net comes to -700:
 *   nothing is transferred, and they owe it;
 * - in July a voluntary deduction of 700 collects it;
 * - Bituach Leumi is paid a shekel more than June's records say, and a shekel less than July's.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        has: () => true,
        get: (_, key) =>
          key === 'then'
            ? undefined
            : () => {
                throw new Error(`${String(key)} is stubbed in the payroll open balances test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const {
  uuid,
  OWNER_ID,
  WORKER_A,
  WORKER_B,
  PENSION_FUND,
  SOCIAL_SECURITY,
  TAX_DEDUCTIONS,
  EMPLOYEES_BATCH,
  BANK,
  BALANCE_CANCELLATION,
  OWNER,
  ACCOUNTANT,
  start,
  stop,
  execute,
  rows,
  pay,
} = payrollBusiness('payroll-ledger-open-balances');

/** Whom the charges pay. Tax categories stay open in the ledger of every charge. */
const PAID_BUSINESSES = new Set([
  WORKER_A,
  WORKER_B,
  PENSION_FUND,
  SOCIAL_SECURITY,
  TAX_DEDUCTIONS,
  EMPLOYEES_BATCH,
]);

const JUNE_CHARGE = uuid('charge', 'june');
const JULY_CHARGE = uuid('charge', 'july');

const seedCharges = (client: PoolClient) =>
  client
    .query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type, user_description)
       VALUES ($1, $3, 'PAYROLL', 'Salaries of 06/2026'), ($2, $3, 'PAYROLL', 'Salaries of 07/2026')`,
      [JUNE_CHARGE, JULY_CHARGE, OWNER_ID],
    )
    .then(() => undefined);

beforeAll(async () => {
  await start(seedCharges);
  await execute(
    OWNER,
    /* GraphQL */ `
      fragment Inserted on InsertSalaryRecordsResult {
        ... on InsertSalaryRecordsSuccessfulResult { salaryRecords { month } }
        ... on CommonError { message }
      }
      mutation {
        june: insertSalaryRecords(
          salaryRecords: [
            {
              month: "2026-06", chargeId: "${JUNE_CHARGE}", employer: "${OWNER_ID}"
              employeeId: "${WORKER_A}", pensionFundId: "${PENSION_FUND}"
              baseSalary: 10000, directPaymentAmount: 8200, taxAmount: 500
              socialSecurityAmountEmployee: 400, socialSecurityAmountEmployer: 550
              healthPaymentAmount: 300, pensionEmployeeAmount: 600, pensionEmployerAmount: 650
              compensationsEmployerAmount: 833
            }
            {
              month: "2026-06", chargeId: "${JUNE_CHARGE}", employer: "${OWNER_ID}"
              employeeId: "${WORKER_B}", pensionFundId: "${PENSION_FUND}"
              baseSalary: 0, directPaymentAmount: -700, taxAmount: 0
              socialSecurityAmountEmployee: 30, socialSecurityAmountEmployer: 0
              healthPaymentAmount: 70, pensionEmployeeAmount: 600, pensionEmployerAmount: 650
              compensationsEmployerAmount: 833
            }
          ]
        ) { ...Inserted }
        july: insertSalaryRecords(
          salaryRecords: [
            {
              month: "2026-07", chargeId: "${JULY_CHARGE}", employer: "${OWNER_ID}"
              employeeId: "${WORKER_A}", pensionFundId: "${PENSION_FUND}"
              baseSalary: 10000, directPaymentAmount: 8200, taxAmount: 500
              socialSecurityAmountEmployee: 400, socialSecurityAmountEmployer: 550
              healthPaymentAmount: 300, pensionEmployeeAmount: 600, pensionEmployerAmount: 650
              compensationsEmployerAmount: 833
            }
            {
              month: "2026-07", chargeId: "${JULY_CHARGE}", employer: "${OWNER_ID}"
              employeeId: "${WORKER_B}", pensionFundId: "${PENSION_FUND}"
              baseSalary: 9000, directPaymentAmount: 7560, voluntaryDeductions: 700, taxAmount: 300
              socialSecurityAmountEmployee: 350, socialSecurityAmountEmployer: 450
              healthPaymentAmount: 250, pensionEmployeeAmount: 540, pensionEmployerAmount: 585
              compensationsEmployerAmount: 750
            }
          ]
        ) { ...Inserted }
      }
    `,
  );
  await pay(JUNE_CHARGE, '2026-07-08', [
    [EMPLOYEES_BATCH, 8200],
    [PENSION_FUND, 4166],
    [SOCIAL_SECURITY, 1351],
    [TAX_DEDUCTIONS, 500],
  ]);
  await pay(JULY_CHARGE, '2026-08-09', [
    [EMPLOYEES_BATCH, 8200 + 7560 - 700],
    [PENSION_FUND, 3958],
    [SOCIAL_SECURITY, 2299],
    [TAX_DEDUCTIONS, 800],
  ]);
});

afterAll(stop);

type Side = { id: string } | null;
type StoredLedger = {
  records: Array<{
    debitAccount1: Side;
    creditAccount1: Side;
    localCurrencyDebitAmount1: { raw: number };
    description: string | null;
  }>;
  balance: {
    isBalanced: boolean;
    unbalancedEntities: Array<{ entity: { id: string }; balance: { raw: number } }>;
  };
  validate: { isValid: boolean; errors: string[] };
};
type Line = { kind: string; expected: number; paid: number; matched: boolean };

/** Stores the ledger of a charge, and reads it with the payroll check of the charge. */
async function regenerate(chargeId: string) {
  const { regenerateLedgerRecords } = await execute<{
    regenerateLedgerRecords: Array<{ __typename: string; message?: string }>;
  }>(
    OWNER,
    /* GraphQL */ `
      mutation {
        regenerateLedgerRecords(chargeIds: ["${chargeId}"]) {
          __typename
          ... on CommonError { message }
        }
      }
    `,
  );
  expect(regenerateLedgerRecords).toEqual([{ __typename: 'Ledger' }]);

  const { charge } = await execute<{
    charge: {
      ledger: StoredLedger;
      payrollReconciliation: { balanced: boolean; lines: Line[] };
    };
  }>(
    ACCOUNTANT,
    /* GraphQL */ `
      {
        charge(chargeId: "${chargeId}") {
          ledger {
            records {
              debitAccount1 { id }
              creditAccount1 { id }
              localCurrencyDebitAmount1 { raw }
              description
            }
            balance { isBalanced unbalancedEntities { entity { id } balance { raw } } }
            validate { isValid errors }
          }
          ... on SalaryCharge {
            payrollReconciliation { balanced lines { kind expected paid matched } }
          }
        }
      }
    `,
  );
  const { ledger, payrollReconciliation } = charge;
  return {
    ...ledger,
    payrollReconciliation,
    /** what stays open, by business */
    open: Object.fromEntries(
      ledger.balance.unbalancedEntities
        .filter(({ entity }) => PAID_BUSINESSES.has(entity.id))
        .map(({ entity, balance }) => [entity.id, balance.raw]),
    ),
    /** the records of a pair of accounts, as amounts */
    between: (debit: string, credit: string) =>
      ledger.records
        .filter(
          record => record.debitAccount1?.id === debit && record.creditAccount1?.id === credit,
        )
        .map(record => record.localCurrencyDebitAmount1.raw),
  };
}

describe('a salary charge that pays other amounts than its salary records', () => {
  it('leaves a net below zero for the employee to owe, and out of the batch', async () => {
    const june = await regenerate(JUNE_CHARGE);
    expect(june.validate).toEqual({ isValid: true, errors: [] });
    expect(june.balance.isBalanced).toBe(true);
    expect(june.open).toEqual({ [WORKER_B]: -700 });
    expect(june.between(WORKER_A, BANK)).toEqual([8200]);
    expect(june.between(WORKER_B, BANK)).toEqual([]);

    expect(june.payrollReconciliation.balanced).toBe(true);
    expect(june.payrollReconciliation.lines).toContainEqual({
      kind: 'NET_SALARY',
      expected: 8200,
      paid: 8200,
      matched: true,
    });
  });

  it('holds a voluntary deduction back from the batch, which settles that debt', async () => {
    const july = await regenerate(JULY_CHARGE);
    expect(july.validate).toEqual({ isValid: true, errors: [] });
    expect(july.balance.isBalanced).toBe(true);
    expect(july.open).toEqual({ [WORKER_B]: 700 });
    expect(july.between(WORKER_A, BANK)).toEqual([8200]);
    expect(july.between(WORKER_B, BANK)).toEqual([6860]);
    expect(july.payrollReconciliation.balanced).toBe(true);

    const june = await regenerate(JUNE_CHARGE);
    expect(june.open[WORKER_B] + july.open[WORKER_B]).toBe(0);
  });

  it('closes the rounding of the Bituach Leumi payment, over or under', async () => {
    const june = await regenerate(JUNE_CHARGE);
    expect(june.between(BALANCE_CANCELLATION, SOCIAL_SECURITY)).toEqual([1]);
    expect(june.between(SOCIAL_SECURITY, BALANCE_CANCELLATION)).toEqual([]);

    const july = await regenerate(JULY_CHARGE);
    expect(july.between(SOCIAL_SECURITY, BALANCE_CANCELLATION)).toEqual([1]);
    expect(july.between(BALANCE_CANCELLATION, SOCIAL_SECURITY)).toEqual([]);
  });

  it('leaves the rounding to a charge that says how to close it', async () => {
    await rows(
      `INSERT INTO ${qualifyTable('charge_balance_cancellation')}
         (charge_id, business_id, description, owner_id)
       VALUES ($1, $2, 'Closed by hand', $3)`,
      [JUNE_CHARGE, SOCIAL_SECURITY, OWNER_ID],
    );
    try {
      const june = await regenerate(JUNE_CHARGE);
      expect(june.validate).toEqual({ isValid: true, errors: [] });
      expect(
        june.records
          .filter(record => record.debitAccount1?.id === BALANCE_CANCELLATION)
          .map(record => record.description),
      ).toEqual(['Closed by hand']);
    } finally {
      await rows(`DELETE FROM ${qualifyTable('charge_balance_cancellation')} WHERE charge_id = $1`, [
        JUNE_CHARGE,
      ]);
    }
  });

  it('still reports a Bituach Leumi payment that is off by more than rounding', async () => {
    const payMore = (amount: number) =>
      rows(
        `UPDATE ${qualifyTable('transactions')} SET amount = amount - $1
         WHERE charge_id = $2 AND business_id = $3`,
        [amount, JUNE_CHARGE, SOCIAL_SECURITY],
      );
    await payMore(2);
    try {
      const june = await regenerate(JUNE_CHARGE);
      expect(june.balance.isBalanced).toBe(false);
      expect(june.open).toEqual({ [WORKER_B]: -700, [SOCIAL_SECURITY]: -3 });
      expect(june.between(BALANCE_CANCELLATION, SOCIAL_SECURITY)).toEqual([]);
      expect(june.payrollReconciliation.balanced).toBe(false);
    } finally {
      await payMore(-2);
    }
  });
});
