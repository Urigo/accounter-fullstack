import type { PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRecordAsStoredRow } from '../modules/payroll/helpers/charge-payroll.helper.js';
import type { SalaryRecordFromPayslip } from '../modules/payroll/helpers/finalize-mapping.helper.js';
import { PayrollCalculationProvider } from '../modules/payroll/providers/payroll-calculation.provider.js';
import { SalariesProvider } from '../modules/salaries/providers/salaries.provider.js';
import { payrollBusiness, type Reader } from './helpers/payroll-business.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Reading never finalizes a month's payroll; storing a ledger does.
 *
 * A salary charge with no salary records gets the payroll of its month when that payroll pays
 * exactly what the charge paid, and that finalizes the month. It happens when the ledger of the
 * charge is generated to be stored. Queries generate ledgers too, to compare them with the stored
 * ones: every field that does is read here on such a charge, and leaves the books as they were
 * while showing the ledger that storing it gives.
 *
 * June's payroll of two workers, made up: paid in one batch with a taxi refunded to the second
 * worker, with the income tax left for the next month. The business is this suite's own, so its
 * salary settings are complete and its books can be closed.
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
                throw new Error(`${String(key)} is stubbed in the payroll ledger reads test`);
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
  EMPLOYEES_BATCH,
  BANK,
  SALARY_TAX_CATEGORIES,
  OWNER,
  ACCOUNTANT,
  ASSISTANT,
  EMPLOYEE,
  SCRAPER,
  start,
  stop,
  request,
  execute,
  rows,
  setSalaries,
  payMonth,
} = payrollBusiness('payroll-ledger-reads');

const SALARY_CHARGE = uuid('charge', 'salaries');
const TAXI_CHARGE = uuid('charge', 'taxi');
const TAXI_AMOUNT = 120;
const TAG = uuid('tag', 'salaries');

const MONTH = '2026-06';
const PAID_ON = '2026-07-08';

/** What attaching the payroll stores or changes, as it stands in the database. */
async function storedPayroll() {
  const [runs, payslips, salaryRecords, refunds, ledgerRecords, [charge]] = [
    await rows<{ status: string; charge_id: string | null }>(
      `SELECT status, charge_id FROM ${qualifyTable('payroll_runs')} WHERE owner_id = $1`,
      [OWNER_ID],
    ),
    await rows(`SELECT employee_id FROM ${qualifyTable('payslips')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]),
    await rows(`SELECT employee_id FROM ${qualifyTable('salaries')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]),
    await rows(
      `SELECT employee_id, reimbursed_charge_id, amount::float8
       FROM ${qualifyTable('salary_reimbursements')} WHERE owner_id = $1`,
      [OWNER_ID],
    ),
    await rows(`SELECT id FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
      SALARY_CHARGE,
    ]),
    await rows<{ accountant_status: string }>(
      `SELECT accountant_status FROM ${qualifyTable('charges')} WHERE id = $1`,
      [SALARY_CHARGE],
    ),
  ];
  return {
    runs,
    payslips: payslips.length,
    salaryRecords: salaryRecords.length,
    refunds,
    ledgerRecords: ledgerRecords.length,
    accountantStatus: charge.accountant_status,
  };
}

const NOTHING_STORED = {
  runs: [],
  payslips: 0,
  salaryRecords: 0,
  refunds: [],
  ledgerRecords: 0,
  accountantStatus: 'APPROVED',
};

const ATTACHED = {
  runs: [{ status: 'FINALIZED', charge_id: SALARY_CHARGE }],
  payslips: 2,
  salaryRecords: 2,
  refunds: [{ employee_id: WORKER_B, reimbursed_charge_id: TAXI_CHARGE, amount: TAXI_AMOUNT }],
  accountantStatus: 'PENDING',
};

const setLedgerLock = (date: string | null) =>
  rows(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`, [
    date,
    OWNER_ID,
  ]);

/** The salary charge as seeded: approved, paid, and with no payroll and no ledger. */
async function reset() {
  for (const table of ['salary_reimbursements', 'salaries', 'payroll_runs']) {
    await rows(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
  }
  await rows(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [SALARY_CHARGE]);
  await rows(`UPDATE ${qualifyTable('charges')} SET accountant_status = 'APPROVED' WHERE id = $1`, [
    SALARY_CHARGE,
  ]);
  await setLedgerLock(null);
}

/** June's salary charge, and the charge of the taxi that worker B paid for. */
async function seedCharges(client: PoolClient) {
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type, user_description)
     VALUES ($1, $3, 'PAYROLL', 'Salaries of 06/2026'), ($2, $3, 'COMMON', 'Taxi paid by Bravo')`,
    [SALARY_CHARGE, TAXI_CHARGE, OWNER_ID],
  );
  // a complete charge, so the VAT report lists it among the month's other charges
  await client.query(
    `INSERT INTO ${qualifyTable('tags')} (id, name, owner_id) VALUES ($1, 'example-salaries', $2)`,
    [TAG, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('charge_tags')} (charge_id, tag_id, owner_id) VALUES ($1, $2, $3)`,
    [SALARY_CHARGE, TAG, OWNER_ID],
  );
  // the ledger of the taxi's charge owes worker B what they paid for it
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date, description,
        debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
     VALUES ($1, $2, 'ILS', '2026-06-10', '2026-06-10', 'Taxi', $3, $4, $5, $4)`,
    [OWNER_ID, TAXI_CHARGE, BANK, TAXI_AMOUNT, WORKER_B],
  );
}

/** June's taxi refund to worker B, on their payslip. */
async function refundTaxi() {
  await execute(
    OWNER,
    /* GraphQL */ `
      mutation {
        setPayrollMonthInputs(
          workerId: "${WORKER_B}"
          month: "${MONTH}"
          input: {
            payItems: [{
              code: "REIMBURSEMENT"
              label: "Taxi"
              amount: ${TAXI_AMOUNT}
              pensionable: false
              taxable: false
            }]
          }
        ) { id }
      }
    `,
  );
}

beforeAll(async () => {
  await start(seedCharges);
  await setSalaries(15_000, 24_000);
  await refundTaxi();
  // the income tax is left for the next month
  const incomeTax = await payMonth(MONTH, {
    chargeId: SALARY_CHARGE,
    paidOn: PAID_ON,
    payIncomeTax: false,
  });
  expect(incomeTax).toBeGreaterThan(0);
});

beforeEach(reset);
afterEach(() => vi.restoreAllMocks());

afterAll(stop);

const ofCharge = (fields: string) => `{ charge(chargeId: "${SALARY_CHARGE}") { id ${fields} } }`;
const ofVatReport = (fields: string) =>
  `{ vatReport(filters: { monthDate: "${PAID_ON}", financialEntityId: "${OWNER_ID}" }) { ${fields} } }`;

/**
 * Every field whose resolver generates the ledger of a charge only to read it, asked so that it
 * reaches the salary charge, with what it answers about that charge.
 */
const LEDGER_READS: Array<{
  field: string;
  query: string;
  answers: { data?: unknown; errors?: unknown };
  /** what the charge needs for the field to generate its ledger */
  given?: () => Promise<unknown>;
  readers?: Reader[];
}> = [
  {
    field: 'Ledger.validate',
    query: ofCharge(
      'ledger { validate { isValid errors proposedRecords { creditAccount1 { id } } } }',
    ),
    answers: {
      data: {
        charge: {
          ledger: {
            validate: {
              isValid: false,
              errors: [],
              proposedRecords: expect.arrayContaining([
                { creditAccount1: { id: WORKER_A } },
                { creditAccount1: { id: WORKER_B } },
              ]),
            },
          },
        },
      },
    },
  },
  {
    field: 'Ledger.balance',
    query: ofCharge('ledger { balance { isBalanced } }'),
    answers: { data: { charge: { ledger: { balance: { isBalanced: true } } } } },
  },
  {
    field: 'ChargeMetadata.invalidLedger',
    query: ofCharge('metadata { invalidLedger }'),
    answers: { data: { charge: { metadata: { invalidLedger: 'DIFF' } } } },
  },
  {
    // Nothing is stored in a closed period, so there the argument only reads.
    field: 'Charge.ledger(generateIfMissing: true), in a closed period',
    query: ofCharge('ledger(generateIfMissing: true) { records { id } }'),
    answers: { data: { charge: { ledger: { records: [] } } } },
    given: () => setLedgerLock('2026-07-31'),
    // closed to agents
    readers: [OWNER, ACCOUNTANT],
  },
  {
    field: 'Query.chargesWithLedgerChanges',
    query: '{ chargesWithLedgerChanges { charge { id } } }',
    answers: {
      data: {
        chargesWithLedgerChanges: expect.arrayContaining([{ charge: { id: SALARY_CHARGE } }]),
      },
    },
  },
  {
    field: 'Query.ledgerLockReadiness',
    query: '{ ledgerLockReadiness(date: "2026-07-31") { blockers { reason charge { id } } } }',
    answers: {
      data: {
        ledgerLockReadiness: {
          blockers: expect.arrayContaining([
            { reason: 'NO_LEDGER', charge: { id: SALARY_CHARGE } },
          ]),
        },
      },
    },
  },
  {
    // A mutation, but what it refuses to do it has only read.
    field: 'Mutation.lockLedgerRecords, refused',
    query: 'mutation { lockLedgerRecords(date: "2026-07-31") }',
    answers: {
      errors: expect.arrayContaining([
        expect.objectContaining({
          extensions: expect.objectContaining({
            code: 'LEDGER_LOCK_BLOCKED',
            chargeIds: expect.arrayContaining([SALARY_CHARGE]),
          }),
        }),
      ]),
    },
  },
  {
    field: 'VatReportResult.otherCharges(group:)',
    query: ofVatReport('otherCharges(group: IN_PROGRESS) { id }'),
    answers: { data: { vatReport: { otherCharges: [{ id: SALARY_CHARGE }] } } },
  },
  {
    field: 'VatReportResult.otherChargeGroups',
    query: ofVatReport('otherChargeGroups { toDo inProgress done }'),
    answers: {
      data: { vatReport: { otherChargeGroups: { toDo: 0, inProgress: 1, done: 0 } } },
    },
  },
  {
    field: 'VatReportResult.differentMonthDoc(group:)',
    query: ofVatReport('differentMonthDoc(group: IN_PROGRESS) { id }'),
    answers: { data: { vatReport: { differentMonthDoc: [{ id: SALARY_CHARGE }] } } },
  },
  {
    field: 'VatReportResult.differentMonthDocGroups',
    query: ofVatReport('differentMonthDocGroups { toDo inProgress done }'),
    answers: {
      data: { vatReport: { differentMonthDocGroups: { toDo: 0, inProgress: 1, done: 0 } } },
    },
  },
  {
    field: 'CorporateTaxRulingComplianceReport.differences',
    query: '{ corporateTaxRulingComplianceReport(years: [2026]) { id differences { id } } }',
    answers: {
      data: { corporateTaxRulingComplianceReport: [{ differences: { id: expect.any(String) } }] },
    },
    // the report covers the charges with a ledger record in the year
    given: () =>
      rows(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, currency, invoice_date, value_date, description,
            debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
         VALUES ($1, $2, 'ILS', $3, $3, 'An older ledger', $4, 100, $5, 100)`,
        [OWNER_ID, SALARY_CHARGE, PAID_ON, EMPLOYEES_BATCH, BANK],
      ),
  },
];

/** The ledger of the salary charge as the charge page reads it: stored, proposed and balanced. */
const RECORD_FIELDS = /* GraphQL */ `
  debitAccount1 { id }
  debitAccount2 { id }
  creditAccount1 { id }
  creditAccount2 { id }
  localCurrencyDebitAmount1 { raw }
  localCurrencyDebitAmount2 { raw }
  localCurrencyCreditAmount1 { raw }
  localCurrencyCreditAmount2 { raw }
  invoiceDate
  valueDate
  description
  reference
`;
const BALANCE_FIELDS =
  'balance { isBalanced unbalancedEntities { entity { id } balance { raw } } }';

type LedgerLine = { creditAccount1: { id: string } | null; [field: string]: unknown };
type LedgerBalance = {
  isBalanced: boolean;
  unbalancedEntities: Array<{ entity: { id: string }; balance: { raw: number } }>;
};
type LedgerAnswer = {
  records: LedgerLine[];
  balance: LedgerBalance;
  validate: { isValid: boolean; errors: string[]; proposedRecords: LedgerLine[] };
};

async function readLedger(
  reader: Reader,
  { generateIfMissing = false } = {},
): Promise<LedgerAnswer> {
  const { charge } = await execute<{ charge: { ledger: LedgerAnswer } }>(
    reader,
    ofCharge(`
      ledger(generateIfMissing: ${generateIfMissing}) {
        records { ${RECORD_FIELDS} }
        ${BALANCE_FIELDS}
        validate { isValid errors proposedRecords { ${RECORD_FIELDS} } }
      }
    `),
  );
  return charge.ledger;
}

type Regenerated =
  { __typename: 'Ledger'; balance: LedgerBalance } | { __typename: 'CommonError'; message: string };

async function regenerateLedger(reader: Reader): Promise<Regenerated> {
  const { regenerateLedgerRecords } = await execute<{ regenerateLedgerRecords: Regenerated[] }>(
    reader,
    /* GraphQL */ `
      mutation {
        regenerateLedgerRecords(chargeIds: ["${SALARY_CHARGE}"]) {
          __typename
          ... on Ledger { ${BALANCE_FIELDS} }
          ... on CommonError { message }
        }
      }
    `,
  );
  return regenerateLedgerRecords[0];
}

/** What `Ledger.validate` answers for a stored ledger that a fresh generation agrees with. */
const VALID: LedgerAnswer['validate'] = { isValid: true, errors: [], proposedRecords: [] };

/** Rows in one order, to compare a proposed ledger with a stored one. */
const inOrder = (items: readonly unknown[]) => items.map(item => JSON.stringify(item)).toSorted();

/** June's payroll run, calculated and approved by a person. */
async function approveRun() {
  await execute(
    OWNER,
    /* GraphQL */ `
      mutation {
        createPayrollRun(month: "${MONTH}") { id }
        approvePayrollRun(month: "${MONTH}") { id }
      }
    `,
  );
}

describe('reading the ledger of a salary charge whose payroll is ready to be attached', () => {
  describe.each(LEDGER_READS.map(read => [read.field, read] as const))(
    '%s',
    (_, { query, answers, given, readers = [OWNER, ACCOUNTANT, ASSISTANT] }) => {
      it.each(readers)('stores nothing when $name asks', async reader => {
        await given?.();
        const before = await storedPayroll();
        expect(before).toEqual({ ...NOTHING_STORED, ledgerRecords: before.ledgerRecords });
        const calculateMonth = vi.spyOn(PayrollCalculationProvider.prototype, 'calculateMonth');

        const response = await request(reader, query);

        // the field did generate the ledger of the charge, from June's payroll
        expect(calculateMonth).toHaveBeenCalledWith(OWNER_ID, MONTH);
        expect(response).toMatchObject(answers);
        expect(!!response.errors).toBe(!!answers.errors);
        expect(await storedPayroll()).toEqual(before);
      });
    },
  );

  it('shows the ledger that storing it gives', async () => {
    const read = await readLedger(OWNER);
    expect(read.records).toEqual([]);
    expect(read.validate).toMatchObject({ isValid: false, errors: [] });
    // the taxi refunded to worker B with the salary closes what its own charge owes them
    expect(read.balance).toMatchObject({
      isBalanced: true,
      unbalancedEntities: expect.arrayContaining([
        { entity: { id: WORKER_B }, balance: { raw: -TAXI_AMOUNT } },
      ]),
    });

    const regenerated = await regenerateLedger(OWNER);
    const stored = await readLedger(OWNER);
    expect(inOrder(stored.records)).toEqual(inOrder(read.validate.proposedRecords));
    expect(stored.validate).toEqual(VALID);
    expect(stored.balance).toEqual(read.balance);
    expect(regenerated).toEqual({ __typename: 'Ledger', balance: read.balance });
  });

  it('takes a calculated salary record for the row it is stored as', async () => {
    const insert = vi.spyOn(SalariesProvider.prototype, 'insertSalaryRecords');
    await regenerateLedger(OWNER);
    const inserted = insert.mock.calls[0][0].salaryRecords as SalaryRecordFromPayslip[];
    const stored = await rows(`SELECT * FROM ${qualifyTable('salaries')} WHERE charge_id = $1`, [
      SALARY_CHARGE,
    ]);
    // the database writes an amount with its two decimals
    const asNumbers = (row: object) =>
      Object.fromEntries(
        Object.entries(row).map(([column, value]) => [
          column,
          typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value,
        ]),
      );
    expect(inserted).toHaveLength(2);
    for (const record of inserted) {
      const row = stored.find(({ employee_id }) => employee_id === record.employeeId)!;
      expect(asNumbers(row)).toEqual(asNumbers(salaryRecordAsStoredRow(record)));
    }
  });

  it('leaves an approved run approved, and shows the ledger of its payslips', async () => {
    await approveRun();
    const before = await storedPayroll();
    expect(before).toEqual({
      ...NOTHING_STORED,
      runs: [{ status: 'APPROVED', charge_id: null }],
      payslips: 2,
    });

    for (const reader of [OWNER, ACCOUNTANT, ASSISTANT]) {
      const { validate } = await readLedger(reader);
      expect(validate.errors).toEqual([]);
      expect(validate.proposedRecords.map(record => record.creditAccount1?.id)).toEqual(
        expect.arrayContaining([WORKER_A, WORKER_B]),
      );
    }
    expect(await storedPayroll()).toEqual(before);
  });

  it('does not show the salaries to a member who may not read payroll', async () => {
    const { validate } = await readLedger(SCRAPER);
    expect(validate.errors).toContain(`No salary records found for charge ${SALARY_CHARGE}`);
    // the payments of the charge, and nothing about what each worker earned
    const proposed = JSON.stringify(validate.proposedRecords);
    expect(proposed).toContain(PENSION_FUND);
    expect(proposed).not.toContain(WORKER_A);
    expect(proposed).not.toContain(WORKER_B);
    expect(proposed).not.toContain(SALARY_TAX_CATEGORIES.salary_expenses_tax_category_id);
    expect(await storedPayroll()).toEqual(NOTHING_STORED);
  });
});

describe('storing the ledger of a salary charge whose payroll is ready to be attached', () => {
  describe.each([OWNER, ACCOUNTANT])('attaches the payroll when $name', person => {
    it('regenerates the ledger', async () => {
      expect(await regenerateLedger(person)).toMatchObject({
        __typename: 'Ledger',
        balance: { isBalanced: true },
      });
      const stored = await storedPayroll();
      expect(stored).toMatchObject(ATTACHED);
      expect(stored.ledgerRecords).toBeGreaterThan(0);
    });

    it('opens the charge, which stores its first ledger', async () => {
      const { records, validate } = await readLedger(person, { generateIfMissing: true });
      expect(validate).toEqual(VALID);
      const stored = await storedPayroll();
      expect(stored).toMatchObject(ATTACHED);
      expect(stored.ledgerRecords).toBe(records.length);
      expect(records.length).toBeGreaterThan(0);
    });
  });

  it('finalizes an approved run onto the charge', async () => {
    await approveRun();
    expect(await regenerateLedger(OWNER)).toMatchObject({ __typename: 'Ledger' });
    expect(await storedPayroll()).toMatchObject(ATTACHED);
  });

  // The request that comes second finds the month finalized, and generates its ledger from the
  // payroll and the refund the first one stored: from anything less it would store a wrong ledger.
  it('attaches the payroll once when two requests regenerate the ledger at once', async () => {
    const answers = await Promise.all([regenerateLedger(OWNER), regenerateLedger(OWNER)]);
    for (const answer of answers) {
      expect(answer).toMatchObject({ __typename: 'Ledger', balance: { isBalanced: true } });
    }
    expect(await storedPayroll()).toMatchObject(ATTACHED);
    expect((await readLedger(OWNER)).validate).toEqual(VALID);
  });

  it('attaches the payroll once when two requests open the charge at once', async () => {
    const opened = await Promise.all([
      readLedger(OWNER, { generateIfMissing: true }),
      readLedger(OWNER, { generateIfMissing: true }),
    ]);
    expect(opened.map(({ validate }) => validate)).toEqual([VALID, VALID]);
    expect(await storedPayroll()).toMatchObject(ATTACHED);
  });

  it.each([ASSISTANT, { ...ASSISTANT, name: "the accountant's AI assistant", userId: ACCOUNTANT.userId }])(
    'leaves it to a person, and stores nothing, when $name regenerates the ledger',
    async assistant => {
      expect(await regenerateLedger(assistant)).toEqual({
        __typename: 'CommonError',
        message: `Failed to generate ledger records for charge ID="${SALARY_CHARGE}"\nError: The payroll of 2026-06 pays exactly what this charge paid and is ready to be attached to it. Attaching it finalizes the month, so only the business owner or its accountant can do it, by generating the ledger of this charge in the app. Nothing was stored.`,
      });
      expect(await storedPayroll()).toEqual(NOTHING_STORED);
    },
  );

  it('stores nothing when a member who may not read payroll opens the charge first', async () => {
    expect((await readLedger(SCRAPER, { generateIfMissing: true })).records).toEqual([]);
    expect(await storedPayroll()).toEqual(NOTHING_STORED);

    await readLedger(ACCOUNTANT, { generateIfMissing: true });
    expect(await storedPayroll()).toMatchObject(ATTACHED);
  });

  it('opens no charge to an employee, and stores nothing for one', async () => {
    const answer = await request<{ charge: unknown }>(
      EMPLOYEE,
      ofCharge('ledger(generateIfMissing: true) { records { invoiceDate } }'),
    );
    expect(answer.data?.charge ?? null).toBeNull();
    expect(answer.errors?.map(({ extensions }) => extensions?.code)).toEqual(['FORBIDDEN']);
    expect(await storedPayroll()).toEqual(NOTHING_STORED);
  });
});
