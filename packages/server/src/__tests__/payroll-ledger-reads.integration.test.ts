import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { salaryRecordAsStoredRow } from '../modules/payroll/helpers/charge-payroll.helper.js';
import type { SalaryRecordFromPayslip } from '../modules/payroll/helpers/finalize-mapping.helper.js';
import { PayrollCalculationProvider } from '../modules/payroll/providers/payroll-calculation.provider.js';
import { SalariesProvider } from '../modules/salaries/providers/salaries.provider.js';
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { CountryCode, Currency } from '../shared/enums.js';
import { createBusiness, createFinancialAccount, createTaxCategory } from './factories/index.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { insertFixture } from './helpers/fixture-loader.js';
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

const uuid = (kind: string, name: string) => makeUUID(kind, `payroll-ledger-reads-${name}`);

const OWNER_ID = uuid('business', 'owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_USER = uuid('user', 'owner');
const ACCOUNTANT_USER = uuid('user', 'accountant');
const EMPLOYEE_USER = uuid('user', 'employee');

const WORKER_A = uuid('business', 'worker-a');
const WORKER_B = uuid('business', 'worker-b');
const PENSION_FUND = uuid('business', 'pension-fund');
const SOCIAL_SECURITY = uuid('business', 'social-security');
const TAX_DEDUCTIONS = uuid('business', 'tax-deductions');
const EMPLOYEES_BATCH = uuid('business', 'employees-batch');

const BANK = uuid('tax-category', 'bank');
/** the salary settings of the admin context, by column of `businesses_admin` */
const SALARY_TAX_CATEGORIES = Object.fromEntries(
  [
    'zkufot_expenses',
    'zkufot_income',
    'social_security_expenses',
    'salary_expenses',
    'training_fund_expenses',
    'pension_fund_expenses',
    'compensation_fund_expenses',
  ].map(name => [`${name}_tax_category_id`, uuid('tax-category', name)]),
);

const ACCOUNT_NUMBER = 'PAYROLL-LEDGER-READS-1';
const SALARY_CHARGE = uuid('charge', 'salaries');
const TAXI_CHARGE = uuid('charge', 'taxi');
const TAXI_AMOUNT = 120;
const TAG = uuid('tag', 'salaries');

const MONTH = '2026-06';
const PAID_ON = '2026-07-08';

type Reader = { name: string; userId: string; headers?: Record<string, string> };
const OWNER: Reader = { name: 'the business owner', userId: OWNER_USER };
const ACCOUNTANT: Reader = { name: 'the accountant', userId: ACCOUNTANT_USER };
const ASSISTANT: Reader = {
  name: "the owner's AI assistant",
  userId: OWNER_USER,
  headers: { 'x-agent-client': 'mcp/test; client=vitest' },
};
const EMPLOYEE: Reader = { name: 'an employee', userId: EMPLOYEE_USER };

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string; chargeIds?: string[] } }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function request<T>(reader: Reader, query: string): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-test-user': reader.userId,
      ...reader.headers,
    },
    body: JSON.stringify({ query }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(reader: Reader, query: string): Promise<T> {
  const { data, errors } = await request<T>(reader, query);
  expect(errors).toBeUndefined();
  return data!;
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

async function rows<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const result = await withSuperuserClient(client => client.query<T>(sql, params));
  return result.rows;
}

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

/** Deletes everything the suite created; safe to run when nothing exists. */
async function removeOwner() {
  await withSuperuserClient(async client => {
    const sources = await client.query(
      `SELECT source_id FROM ${qualifyTable('transactions')} WHERE owner_id = $1`,
      [OWNER_ID],
    );
    for (const table of [
      'salary_reimbursements',
      'salaries',
      'payroll_runs',
      'payroll_month_inputs',
      'employee_terms',
      'employee_fund_accounts',
      'employee_tax_profiles',
      'payroll_employer_settings',
      'ledger_records',
      'transactions',
      'charge_tags',
      'tags',
      'charges',
      'employees',
      'pension_funds',
      'financial_accounts_tax_categories',
      'financial_accounts',
      'business_users',
      'businesses_admin',
      'tax_categories',
      'audit_logs',
    ]) {
      const column = ['business_users', 'audit_logs'].includes(table) ? 'business_id' : 'owner_id';
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = $1`, [OWNER_ID]);
    }
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [
      sources.rows.map(row => row.source_id),
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('businesses')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OWNER_ID,
    ]);
  });
}

async function seedBusiness(client: PoolClient) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, 'Payroll ledger reads owner', 'business', NULL)`,
    [OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
    [OWNER_ID],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [OWNER_ID],
  );
  const business = (id: string, name: string) =>
    createBusiness({ id, name, country: CountryCode.Israel, ownerId: OWNER_ID });
  await insertFixture(
    client,
    {
      businesses: {
        businesses: [
          // the owner is seeded above; it is listed for the fixture's own validation
          createBusiness({ id: OWNER_ID, name: 'Payroll ledger reads owner' }),
          business(WORKER_A, 'Alpha Example'),
          business(WORKER_B, 'Bravo Example'),
          business(PENSION_FUND, 'Example Pension Fund'),
          business(SOCIAL_SECURITY, 'Example Social Security'),
          business(TAX_DEDUCTIONS, 'Example Tax Deductions'),
          business(EMPLOYEES_BATCH, 'Example Employees Batch'),
        ],
      },
      taxCategories: {
        taxCategories: [
          createTaxCategory({ id: BANK, name: 'Example bank', ownerId: OWNER_ID }),
          ...Object.entries(SALARY_TAX_CATEGORIES).map(([name, id]) =>
            createTaxCategory({ id, name, ownerId: OWNER_ID }),
          ),
        ],
      },
      accounts: {
        accounts: [
          createFinancialAccount({
            accountNumber: ACCOUNT_NUMBER,
            type: 'BANK_ACCOUNT',
            ownerId: OWNER_ID,
          }),
        ],
      },
      accountTaxCategories: {
        mappings: [
          {
            accountNumber: ACCOUNT_NUMBER,
            currency: Currency.Ils,
            taxCategoryId: BANK,
            ownerId: OWNER_ID,
          },
        ],
      },
    },
    OWNER_ID,
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID, {
    ...SALARY_TAX_CATEGORIES,
    social_security_business_id: SOCIAL_SECURITY,
    tax_deductions_business_id: TAX_DEDUCTIONS,
    batched_employees_business_id: EMPLOYEES_BATCH,
  });
  for (const [userId, role] of [
    [OWNER_USER, 'business_owner'],
    [ACCOUNTANT_USER, 'accountant'],
    [EMPLOYEE_USER, 'employee'],
  ]) {
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, $3)`,
      [userId, OWNER_ID, role],
    );
  }

  await client.query(
    `INSERT INTO ${qualifyTable('pension_funds')} (id, name, type, owner_id)
     VALUES ($1, 'Example Pension Fund', 'pension', $2)`,
    [PENSION_FUND, OWNER_ID],
  );
  for (const [id, name] of [
    [WORKER_A, 'Alpha'],
    [WORKER_B, 'Bravo'],
  ]) {
    await client.query(
      `INSERT INTO ${qualifyTable('employees')}
         (business_id, owner_id, employer, start_work_date, first_name, last_name, birth_date,
          gender)
       VALUES ($1, $2, $2, '2026-06-01', $3, 'Example', '1990-05-10', 'male')`,
      [id, OWNER_ID, name],
    );
  }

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

/** The workers' facts, and June's taxi refund to worker B, through the API. */
async function setUpPayroll() {
  for (const [workerId, baseSalary] of [
    [WORKER_A, 15_000],
    [WORKER_B, 24_000],
  ]) {
    await execute(
      OWNER,
      /* GraphQL */ `
        mutation {
          addEmployeeTerms(
            workerId: "${workerId}"
            input: { effectiveFrom: "${MONTH}", baseSalary: ${baseSalary} }
          ) { id }
          addEmployeeFundAccount(
            workerId: "${workerId}"
            input: {
              kind: PENSION
              fundId: "${PENSION_FUND}"
              effectiveFrom: "${MONTH}"
              employeeRate: 6
              employerRate: 6.5
              severanceRate: 8.33
              section14: true
            }
          ) { id }
          addEmployeeTaxProfile(
            workerId: "${workerId}"
            input: { taxYear: 2026, maritalStatus: SINGLE }
          ) { id }
        }
      `,
    );
  }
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

/** Pays June as calculated: the employees in one batch, the refund with it, and no income tax. */
async function payJune() {
  const { payrollPreview } = await execute<{
    payrollPreview: { payslips: Array<Record<string, number>> };
  }>(
    OWNER,
    /* GraphQL */ `
      {
        payrollPreview(month: "${MONTH}") {
          payslips {
            netToPay incomeTax nationalInsuranceEmployee nationalInsuranceEmployer healthInsurance
            pensionEmployee pensionEmployer severance
          }
        }
      }
    `,
  );
  const total = (...fields: string[]) =>
    payrollPreview.payslips.reduce(
      (sum, payslip) => sum + fields.reduce((own, field) => own + payslip[field], 0),
      0,
    );
  expect(total('incomeTax')).toBeGreaterThan(0);
  const payments: Array<[businessId: string, amount: number]> = [
    [EMPLOYEES_BATCH, total('netToPay')],
    [PENSION_FUND, total('pensionEmployee', 'pensionEmployer', 'severance')],
    [
      SOCIAL_SECURITY,
      total('nationalInsuranceEmployee', 'nationalInsuranceEmployer', 'healthInsurance'),
    ],
  ];
  await withSuperuserClient(async client => {
    for (const [index, [businessId, amount]] of payments.entries()) {
      const originKey = uuid('raw-transaction', String(index));
      const source = await client.query<{ id: string }>(
        `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id)
         VALUES ($1) RETURNING id`,
        [originKey],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('transactions')}
           (owner_id, charge_id, account_id, source_id, currency, event_date, debit_date, amount,
            current_balance, business_id, source_reference, source_origin, origin_key)
         SELECT $1, $2, account.id, $3, 'ILS', $4, $4, $5, 0, $6, 'TEST-REF', 'TEST', $7
         FROM ${qualifyTable('financial_accounts')} account WHERE account.owner_id = $1`,
        [
          OWNER_ID,
          SALARY_CHARGE,
          source.rows[0].id,
          PAID_ON,
          -Math.round(amount * 100) / 100,
          businessId,
          originKey,
        ],
      );
    }
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwner();
  await withSuperuserClient(async client => {
    await client.query('BEGIN');
    try {
      await seedBusiness(client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga<{ request: Request }>({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      // As in the server, so requests that declare an agent client meet the @agent rule.
      ...agentPlugins(transformedSchema, { confirmationSecret: 'payroll-ledger-reads-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: ({ request }) => ({
      env,
      pool,
      rawAuth: { authType: 'devBypass', token: request.headers.get('x-test-user') },
    }),
  });

  await setUpPayroll();
  await payJune();
});

beforeEach(reset);
afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwner();
  await db.close();
});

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
    const { validate } = await readLedger(EMPLOYEE);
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
  it('attaches the payroll when the business owner regenerates the ledger', async () => {
    expect(await regenerateLedger(OWNER)).toMatchObject({
      __typename: 'Ledger',
      balance: { isBalanced: true },
    });
    const stored = await storedPayroll();
    expect(stored).toMatchObject(ATTACHED);
    expect(stored.ledgerRecords).toBeGreaterThan(0);
  });

  it('attaches the payroll when the business owner opens the charge, which stores its first ledger', async () => {
    const { records, validate } = await readLedger(OWNER, { generateIfMissing: true });
    expect(validate).toEqual(VALID);
    const stored = await storedPayroll();
    expect(stored).toMatchObject(ATTACHED);
    expect(stored.ledgerRecords).toBe(records.length);
    expect(records.length).toBeGreaterThan(0);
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

  it.each([ACCOUNTANT, ASSISTANT])(
    'leaves it to the business owner, and stores nothing, when $name regenerates the ledger',
    async reader => {
      expect(await regenerateLedger(reader)).toEqual({
        __typename: 'CommonError',
        message: `Failed to generate ledger records for charge ID="${SALARY_CHARGE}"\nError: The payroll of 2026-06 pays exactly what this charge paid and is ready to be attached to it. Attaching it finalizes the month, so only the business owner can do it, by generating the ledger of this charge in the app. Nothing was stored.`,
      });
      expect(await storedPayroll()).toEqual(NOTHING_STORED);
    },
  );

  it('leaves it to the business owner when the accountant opens the charge first', async () => {
    const opened = await readLedger(ACCOUNTANT, { generateIfMissing: true });
    expect(opened.records).toEqual([]);
    expect(opened.validate).toMatchObject({ isValid: false, errors: [] });
    expect(opened.validate.proposedRecords.length).toBeGreaterThan(0);
    expect(await storedPayroll()).toEqual(NOTHING_STORED);

    await readLedger(OWNER, { generateIfMissing: true });
    expect(await storedPayroll()).toMatchObject(ATTACHED);
  });
});
