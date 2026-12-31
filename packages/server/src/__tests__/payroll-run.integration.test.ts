import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FORM_126_LAYOUTS } from '@accounter/israeli-payroll-forms';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { generateEntriesFromSalaryRecords } from '../modules/ledger/helpers/salary-charge-ledger.helper.js';
import { createGraphQLApp } from '../modules-app.js';
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { TestDatabase } from './helpers/db-setup.js';
import { withReadOnlyAccess } from './helpers/read-only-access.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * A month of payroll end to end, through the real application: two workers with terms, funds and
 * a tax profile; preview, create, approve and finalize against a salary charge; the salary records
 * it writes, and the salary charge ledger built from them; the run files; the next month
 * continuing from the stored year-to-date state. All names, ids and numbers are synthetic.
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
                throw new Error(`${String(key)} is stubbed in the payroll run test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/**
 * The seeded admin business (`db.seedAdmin()`): finalizing writes salary records, which needs a
 * complete admin context. Shared with suites running in parallel, so this suite never removes it
 * and only removes the rows it created.
 */
const OWNER_ID = makeUUID('business', 'Admin Business');
const WORKER_A = makeUUID('business', 'payroll-run-worker-a');
const WORKER_B = makeUUID('business', 'payroll-run-worker-b');
const PENSION_FUND = makeUUID('business', 'payroll-run-pension-fund');
const TRAINING_FUND = makeUUID('business', 'payroll-run-training-fund');
const CHARGE_ID = makeUUID('charge', 'payroll-run-charge');
/** salary charges of months paid outside Accounter: March as calculated, April paid short */
const MARCH_CHARGE = makeUUID('charge', 'payroll-run-charge-march');
const APRIL_CHARGE = makeUUID('charge', 'payroll-run-charge-april');
/** May's salary charge, which also refunds worker A an expense booked on EXPENSE_CHARGE */
const MAY_CHARGE = makeUUID('charge', 'payroll-run-charge-may');
const EXPENSE_CHARGE = makeUUID('charge', 'payroll-run-charge-expense');
const ALL_CHARGES = [CHARGE_ID, MARCH_CHARGE, APRIL_CHARGE, MAY_CHARGE, EXPENSE_CHARGE];
const BANK_ACCOUNT = makeUUID('financial-account', 'payroll-run-bank');

const OWNER_USER = makeUUID('user', 'payroll-run-owner');
const ACCOUNTANT_USER = makeUUID('user', 'payroll-run-accountant');
const ALL_USERS = [OWNER_USER, ACCOUNTANT_USER];
const WORKERS = [WORKER_A, WORKER_B];
const FUNDS = [PENSION_FUND, TRAINING_FUND];

const MONTH = '2026-01';

/** An id that passes the Israeli ID check digit. */
function validIsraeliId(prefix: string): string {
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    let product = Number(prefix[i]) * ((i % 2) + 1);
    if (product > 9) product -= 9;
    sum += product;
  }
  return `${prefix}${(10 - (sum % 10)) % 10}`;
}

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type App = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
const apps = new Map<string, App>();

async function execute<T>(userId: string, query: string, variables = {}): Promise<T> {
  const response = await apps.get(userId)!.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as GraphQLResponse<T>;
  expect(json.errors).toBeUndefined();
  return json.data!;
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Imports a month's salary records, with no payroll run: those of an earlier month again. */
async function importMonthLike(
  from: { chargeId: string; month: string },
  to: { chargeId: string; month: string },
) {
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('salaries')}
       SELECT (jsonb_populate_record(NULL::${qualifyTable('salaries')},
                 to_jsonb(s) || jsonb_build_object('charge_id', $3::text, 'month', $4::text))).*
       FROM ${qualifyTable('salaries')} s
       WHERE s.charge_id = $1 AND s.month = $2`,
      [from.chargeId, from.month, to.chargeId, to.month],
    ),
  );
}

async function ensureEntity(client: PoolClient, id: string, name: string, ownerId: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', $3) ON CONFLICT (id) DO NOTHING`,
    [id, name, ownerId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id)
     VALUES ($1, 'ISR', $2) ON CONFLICT (id) DO NOTHING`,
    [id, ownerId],
  );
}

async function removeEverything() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('salaries')} WHERE charge_id = ANY($1)`, [
      ALL_CHARGES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = ANY($1)`, [
      ALL_CHARGES,
    ]);
    const sources = await client.query(
      `DELETE FROM ${qualifyTable('transactions')} WHERE charge_id = ANY($1) RETURNING source_id`,
      [ALL_CHARGES],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [
      sources.rows.map(row => row.source_id),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE id = $1`, [
      BANK_ACCOUNT,
    ]);
    for (const table of [
      'payroll_runs',
      'payroll_month_inputs',
      'employee_terms',
      'employee_fund_accounts',
      'employee_tax_profiles',
      'payroll_employer_settings',
      'employee_leave_balances',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
    }
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [ALL_CHARGES]);
    await client.query(`DELETE FROM ${qualifyTable('employees')} WHERE business_id = ANY($1)`, [
      WORKERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('pension_funds')} WHERE id = ANY($1)`, [FUNDS]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      ALL_USERS,
    ]);
    const others = [...WORKERS, ...FUNDS];
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [others]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      others,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeEverything();

  await withSuperuserClient(async client => {
    for (const [userId, role] of [
      [OWNER_USER, 'business_owner'],
      [ACCOUNTANT_USER, 'accountant'],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [userId, OWNER_ID, role],
      );
    }

    await ensureEntity(client, PENSION_FUND, 'Example Pension Fund', OWNER_ID);
    await ensureEntity(client, TRAINING_FUND, 'Example Training Fund', OWNER_ID);
    for (const [id, name, type, otsar, company] of [
      [PENSION_FUND, 'Example Pension Fund', 'pension', '512', validIsraeliId('51000001')],
      [TRAINING_FUND, 'Example Training Fund', 'training_fund', '1234', validIsraeliId('51000002')],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('pension_funds')}
           (id, name, type, otsar_id, managing_company_id, owner_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, name, type, otsar, company, OWNER_ID],
      );
    }

    for (const [id, firstName, nationalId, gender, controlling, bank] of [
      [WORKER_A, 'Alpha', validIsraeliId('12345678'), 'male', false, [12, 601, 222_333]],
      [WORKER_B, 'Bravo', validIsraeliId('23456789'), 'female', true, null],
    ] as const) {
      await ensureEntity(client, id, `${firstName} Example`, OWNER_ID);
      await client.query(
        `INSERT INTO ${qualifyTable('employees')}
           (business_id, owner_id, employer, start_work_date, first_name, last_name, national_id,
            birth_date, gender, email, phone_number, controlling_shareholder, bank_number,
            branch_number, account_number)
         VALUES ($1, $2, $2, '2024-01-01', $3, 'Example', $4, '1990-05-10', $5, $6, '0521111111',
                 $7, $8, $9, $10)`,
        [
          id,
          OWNER_ID,
          firstName,
          nationalId,
          gender,
          `${firstName.toLowerCase()}@example.com`,
          controlling,
          bank?.[0] ?? null,
          bank?.[1] ?? null,
          bank?.[2] ?? null,
        ],
      );
    }
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id) VALUES ($1, $2)`,
      [CHARGE_ID, OWNER_ID],
    );
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  for (const userId of ALL_USERS) {
    apps.set(
      userId,
      createYoga({
        maskedErrors: false,
        logging: false,
        plugins: [
          dbCleanupPlugin(),
          // As in the server, so requests that declare an agent client meet the @agent rule.
          ...agentPlugins(transformedSchema, { confirmationSecret: 'payroll-run-test-secret' }),
          useGraphQLModules(application),
          useSchema(transformedSchema),
        ],
        context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: userId } }),
      }),
    );
  }

  // the workers' facts, through the API
  for (const [workerId, baseSalary, training] of [
    [WORKER_A, 15_000, true],
    [WORKER_B, 24_000, false],
  ] as const) {
    await execute(
      OWNER_USER,
      /* GraphQL */ `
        mutation Terms($workerId: UUID!, $baseSalary: Float!) {
          addEmployeeTerms(
            workerId: $workerId
            input: { effectiveFrom: "2024-01", baseSalary: $baseSalary, globalOvertimeAmount: 1000 }
          ) {
            id
          }
          addEmployeeFundAccount(
            workerId: $workerId
            input: {
              kind: PENSION
              fundId: "${PENSION_FUND}"
              effectiveFrom: "2024-01"
              employeeRate: 6
              employerRate: 6.5
              severanceRate: 8.33
              section14: true
            }
          ) {
            id
          }
          addEmployeeTaxProfile(
            workerId: $workerId
            input: { taxYear: 2026, maritalStatus: MARRIED, spouseHasIncome: true }
          ) {
            id
          }
        }
      `,
      { workerId, baseSalary },
    );
    if (training) {
      await execute(
        OWNER_USER,
        /* GraphQL */ `
          mutation Training($workerId: UUID!) {
            addEmployeeFundAccount(
              workerId: $workerId
              input: {
                kind: TRAINING_FUND
                fundId: "${TRAINING_FUND}"
                effectiveFrom: "2024-01"
                employeeRate: 2.5
                employerRate: 7.5
              }
            ) {
              id
            }
          }
        `,
        { workerId },
      );
    }
  }
  await execute(
    OWNER_USER,
    /* GraphQL */ `
      mutation Settings {
        updatePayrollEmployerSettings(
          input: {
            deductionFileNumber: "912345678"
            masavInstitutionCode: "12345678"
            masavSenderCode: "12345"
            contactFirstName: "Dana"
            contactLastName: "Example"
            contactPhone: "035555555"
            contactMobile: "0525555555"
            contactEmail: "payroll@example.com"
            bankNumber: 12
            branchNumber: 600
            accountNumber: "123456"
          }
        ) {
          id
          deductionFileNumber
        }
      }
    `,
  );
});

afterAll(async () => {
  if (db) {
    await removeEverything();
  }
});

const PAYSLIP_FIELDS = /* GraphQL */ `
  workerId
  gross
  net
  netToPay
  incomeTax
  nationalInsuranceEmployee
  healthInsurance
  pensionEmployee
  trainingFundEmployee
  creditPoints
  ytd {
    months
    gross
    incomeTax
  }
`;

type Payslip = {
  workerId: string;
  gross: number;
  net: number;
  netToPay: number;
  incomeTax: number;
  nationalInsuranceEmployee: number;
  healthInsurance: number;
  pensionEmployee: number;
  trainingFundEmployee: number;
  creditPoints: number;
  ytd: { months: number; gross: number; incomeTax: number };
};

describe('a payroll month end to end', () => {
  it('previews, creates, approves and finalizes a month into salary records', async () => {
    const preview = await execute<{
      payrollPreview: {
        payslips: Payslip[];
        totals: { workerCount: number; gross: number; form102: { controllingShareholderCount: number } };
      };
    }>(
      OWNER_USER,
      /* GraphQL */ `
        query Preview($month: String!) {
          payrollPreview(month: $month) {
            payslips { ${PAYSLIP_FIELDS} }
            totals { workerCount gross form102 { controllingShareholderCount totalContributions } }
          }
        }
      `,
      { month: MONTH },
    );
    expect(preview.payrollPreview.totals).toMatchObject({
      workerCount: 2,
      gross: 41_000,
      form102: { controllingShareholderCount: 1 },
    });
    const alpha = preview.payrollPreview.payslips.find(p => p.workerId === WORKER_A)!;
    expect(alpha.gross).toBe(16_000);
    expect(alpha.creditPoints).toBe(2.25);
    expect(alpha.incomeTax).toBeGreaterThan(0);
    expect(alpha.trainingFundEmployee).toBe(375);
    expect(alpha.ytd).toMatchObject({ months: 1, gross: 16_000 });
    const bravo = preview.payrollPreview.payslips.find(p => p.workerId === WORKER_B)!;
    expect(bravo.creditPoints).toBe(2.75);

    await execute(OWNER_USER, `mutation { createPayrollRun(month: "${MONTH}") { id status } }`);
    await execute(ACCOUNTANT_USER, `mutation { approvePayrollRun(month: "${MONTH}") { status } }`);
    const finalized = await execute<{
      finalizePayrollRun: {
        status: string;
        files: Array<{ kind: string; fileName: string; fundId: string | null }>;
      };
    }>(
      OWNER_USER,
      /* GraphQL */ `
        mutation Finalize($month: String!, $chargeId: UUID!) {
          finalizePayrollRun(month: $month, chargeId: $chargeId) {
            status
            files { kind fileName fundId }
          }
        }
      `,
      { month: MONTH, chargeId: CHARGE_ID },
    );
    expect(finalized.finalizePayrollRun.status).toBe('FINALIZED');
    // the uniform pension file needs the employer's company number, which the seeded business lacks
    expect(finalized.finalizePayrollRun.files.map(file => file.kind).sort()).toEqual([
      'BITUACH_LEUMI_REPORT',
      'FORM_102',
      'MASAV',
    ]);
    const regenerated = await execute<{
      generatePayrollRunFiles: {
        files: Array<{ kind: string }>;
        skipped: Array<{ kind: string; fundId: string | null; reason: string }>;
      };
    }>(
      OWNER_USER,
      /* GraphQL */ `
        mutation Files($month: String!) {
          generatePayrollRunFiles(month: $month) {
            files { kind }
            skipped { kind fundId reason }
          }
        }
      `,
      { month: MONTH },
    );
    expect(regenerated.generatePayrollRunFiles.files).toHaveLength(3);
    expect(regenerated.generatePayrollRunFiles.skipped).toEqual(
      expect.arrayContaining([
        { kind: 'PENSION_UNIFORM_FILE', fundId: PENSION_FUND, reason: expect.stringContaining('id') },
        { kind: 'PENSION_UNIFORM_FILE', fundId: TRAINING_FUND, reason: expect.any(String) },
        {
          kind: 'MASAV',
          fundId: null,
          reason: expect.stringContaining('no bank account on file: Bravo Example'),
        },
      ]),
    );

    // the salary records, and the salary charge ledger they make
    const rows = await withSuperuserClient(async client => {
      const result = await client.query(
        `SELECT * FROM ${qualifyTable('salaries')} WHERE charge_id = $1 ORDER BY employee_id`,
        [CHARGE_ID],
      );
      return result.rows;
    });
    expect(rows).toHaveLength(2);
    const alphaRow = rows.find(row => row.employee_id === WORKER_A)!;
    expect(Number(alphaRow.base_salary)).toBe(15_000);
    expect(Number(alphaRow.global_additional_hours)).toBe(1000);
    expect(Number(alphaRow.direct_payment_amount)).toBe(alpha.net);
    expect(Number(alphaRow.tax_amount)).toBe(alpha.incomeTax);
    expect(alphaRow.pension_fund_id).toBe(PENSION_FUND);
    expect(alphaRow.training_fund_id).toBe(TRAINING_FUND);

    const ids = (name: string) => makeUUID('tax-category', `payroll-run-${name}`);
    const { entries, month } = generateEntriesFromSalaryRecords(
      rows,
      { id: CHARGE_ID, owner_id: OWNER_ID } as never,
      {
        defaultLocalCurrency: 'ILS',
        authorities: { socialSecurityBusinessId: ids('social-security') },
        salaries: {
          taxDeductionsBusinessId: ids('tax-deductions'),
          zkufotExpensesTaxCategoryId: ids('zkufot-expenses'),
          zkufotIncomeTaxCategoryId: ids('zkufot-income'),
          socialSecurityExpensesTaxCategoryId: ids('social-security-expenses'),
          salaryExpensesTaxCategoryId: ids('salary-expenses'),
          trainingFundExpensesTaxCategoryId: ids('training-fund-expenses'),
          pensionExpensesTaxCategoryId: ids('pension-expenses'),
          compensationFundExpensesTaxCategoryId: ids('compensation-expenses'),
        },
      } as never,
    );
    expect(month).toBe(MONTH);
    const netEntry = entries.find(entry => entry.creditAccountID1 === WORKER_A);
    expect(netEntry?.localCurrencyCreditAmount1).toBeCloseTo(alpha.net, 2);
    expect(entries.find(entry => entry.creditAccountID1 === PENSION_FUND)).toBeDefined();
  });

  it('serves the forms of the finalized month', async () => {
    const payslip = await execute<{ payrollForm: { fileName: string; encodedContent: string } }>(
      OWNER_USER,
      /* GraphQL */ `
        query Payslip($workerId: UUID!) {
          payrollForm(workerId: $workerId, form: PAYSLIP, year: 2026, month: 1) {
            fileName
            encodedContent
          }
        }
      `,
      { workerId: WORKER_A },
    );
    expect(Buffer.from(payslip.payrollForm.encodedContent, 'base64').subarray(0, 5).toString()).toBe(
      '%PDF-',
    );
    for (const form of ['FORM_102', 'FORM_126']) {
      const data = await execute<{ payrollForm: { fileName: string } }>(
        ACCOUNTANT_USER,
        `query { payrollForm(form: ${form}, year: 2026, month: 1) { fileName } }`,
      );
      expect(data.payrollForm.fileName).toContain(form.toLowerCase());
    }
    const file126 = await execute<{ payrollForm126File: { fileName: string } }>(
      ACCOUNTANT_USER,
      `query { payrollForm126File(year: 2026) { fileName } }`,
    );
    expect(file126.payrollForm126File.fileName).toMatch(/^\d{8}\.026$/);
  });

  it('finds nothing wrong in the month when it audits it', async () => {
    const audit = await execute<{
      payrollAudit: { checkedMonths: string[]; findings: Array<{ severity: string; code: string }> };
    }>(
      ACCOUNTANT_USER,
      `query { payrollAudit(fromMonth: "${MONTH}", toMonth: "${MONTH}") { checkedMonths findings { severity code } } }`,
    );
    expect(audit.payrollAudit.checkedMonths).toEqual([MONTH]);
    expect(audit.payrollAudit.findings.filter(f => f.severity === 'ERROR')).toEqual([]);
  });

  it('links the month to the salary charge its records are on', async () => {
    const result = await execute<{ payrollMonthSalaryCharges: Array<{ id: string }> }>(
      ACCOUNTANT_USER,
      `query { payrollMonthSalaryCharges(month: "${MONTH}") { id } }`,
    );
    expect(result.payrollMonthSalaryCharges).toEqual([{ id: CHARGE_ID }]);
  });

  it('does not report a month with nothing to audit as checked', async () => {
    // February has no payroll run and no salary records yet
    const audit = await execute<{
      payrollAudit: { checkedMonths: string[]; uncheckedMonths: string[] };
    }>(
      ACCOUNTANT_USER,
      `query { payrollAudit(fromMonth: "${MONTH}", toMonth: "2026-02") { checkedMonths uncheckedMonths } }`,
    );
    expect(audit.payrollAudit.checkedMonths).toEqual([MONTH]);
    expect(audit.payrollAudit.uncheckedMonths).toEqual(['2026-02']);
  });

  it('continues the next month from the stored year-to-date state', async () => {
    const preview = await execute<{ payrollPreview: { payslips: Payslip[] } }>(
      OWNER_USER,
      /* GraphQL */ `
        query Preview {
          payrollPreview(month: "2026-02") { payslips { ${PAYSLIP_FIELDS} } }
        }
      `,
    );
    const alpha = preview.payrollPreview.payslips.find(p => p.workerId === WORKER_A)!;
    expect(alpha.ytd.months).toBe(2);
    expect(alpha.ytd.gross).toBe(32_000);
  });

  it('audits a month paid outside Accounter from its salary records', async () => {
    // February as another payroll system would have paid it: January's figures again
    await importMonthLike(
      { chargeId: CHARGE_ID, month: MONTH },
      { chargeId: CHARGE_ID, month: '2026-02' },
    );
    const audit = () =>
      execute<{
        payrollAudit: {
          checkedMonths: string[];
          uncheckedMonths: string[];
          findings: Array<{
            severity: string;
            code: string;
            month: string;
            workerId: string;
            salaryCharge: { id: string } | null;
          }>;
        };
      }>(
        ACCOUNTANT_USER,
        `query { payrollAudit(fromMonth: "${MONTH}", toMonth: "2026-02") { checkedMonths uncheckedMonths findings { severity code month workerId salaryCharge { id } } } }`,
      );

    const clean = await audit();
    expect(clean.payrollAudit.checkedMonths).toEqual([MONTH, '2026-02']);
    expect(clean.payrollAudit.uncheckedMonths).toEqual([]);
    expect(clean.payrollAudit.findings.filter(f => f.severity === 'ERROR')).toEqual([]);

    await withSuperuserClient(client =>
      client.query(
        `UPDATE ${qualifyTable('salaries')} SET tax_amount = tax_amount + 300
         WHERE charge_id = $1 AND month = '2026-02' AND employee_id = $2`,
        [CHARGE_ID, WORKER_A],
      ),
    );
    const tampered = await audit();
    expect(
      tampered.payrollAudit.findings.some(
        f =>
          f.month === '2026-02' &&
          f.workerId === WORKER_A &&
          f.severity === 'ERROR' &&
          f.salaryCharge?.id === CHARGE_ID,
      ),
    ).toBe(true);
  });

  describe('Form 126 of months paid outside payroll runs', () => {
    /** The file of a year, as its records by type, and its warnings. */
    async function form126(year: number, report = 'ANNUAL') {
      const { payrollForm126File: file } = await execute<{
        payrollForm126File: { encodedContent: string; warnings: string[] };
      }>(
        ACCOUNTANT_USER,
        `query { payrollForm126File(year: ${year}, report: ${report}) { encodedContent warnings } }`,
      );
      // one character for each byte
      const records = Buffer.from(file.encodedContent, 'base64')
        .toString('latin1')
        .split('\r\n')
        .filter(Boolean);
      const ofType = (type: 10 | 20 | 50) =>
        records.filter(record => record.slice(11, 13) === String(type));
      return {
        employer: ofType(10)[0],
        employees: ofType(20),
        months: ofType(50),
        warnings: file.warnings,
      };
    }
    const field = (record: string, type: 10 | 20 | 50, name: string) => {
      const { start, length } = FORM_126_LAYOUTS[type].find(spec => spec.field === name)!;
      return record.slice(start - 1, start - 1 + length).trim();
    };

    it('adds them to the months of the payroll runs', async () => {
      // January is a finalized run and February has only salary records
      const { employees, months, warnings } = await form126(2026);
      expect(employees).toHaveLength(2);
      for (const employee of employees) {
        expect(field(employee, 20, '24')).toBe('0102');
      }
      expect(months.map(month => Number(field(month, 50, '7')))).toEqual([
        2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      ]);
      expect(field(months[1], 50, '8')).toBe(field(months[0], 50, '8'));
      // both are married, and the details of a spouse are not kept
      expect(warnings).toEqual([expect.stringMatching(/^Fields 19 to 21 /)]);

      const summary = await execute<{ payrollForm: { warnings: string[] } }>(
        ACCOUNTANT_USER,
        'query { payrollForm(form: FORM_126, year: 2026) { warnings } }',
      );
      expect(summary.payrollForm.warnings).toEqual(warnings);

      const halfYear = await form126(2026, 'BITUACH_LEUMI_HALF_YEAR');
      expect(field(halfYear.employer, 10, '23א')).toBe('01');
      expect(halfYear.employees).toEqual(employees);
    });

    it('covers a year with no payroll run, and names what is missing', async () => {
      const setMaritalStatus = (status: string | null) =>
        withSuperuserClient(client =>
          client.query(
            `UPDATE ${qualifyTable('employees')} SET family_status = $1 WHERE business_id = $2`,
            [status, WORKER_A],
          ),
        );
      await importMonthLike(
        { chargeId: CHARGE_ID, month: MONTH },
        { chargeId: CHARGE_ID, month: '2025-11' },
      );
      try {
        const errorOf = async (query: string) => {
          const response = await apps.get(ACCOUNTANT_USER)!.fetch('http://localhost/graphql', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ query }),
          });
          const { errors } = (await response.json()) as GraphQLResponse<unknown>;
          return errors?.[0];
        };
        // 2025 has no tax profile, which is where the marital status of both workers is
        const missing = await errorOf('query { payrollForm126File(year: 2025) { id } }');
        expect(missing?.extensions?.code).toBe('PAYROLL_FORM_INVALID');
        expect(missing?.message).toContain('Alpha Example is not in Form 126');
        expect(missing?.message).toContain('marital status');

        await setMaritalStatus('married');
        // November is after the months of the half-year report
        const halfYear = await errorOf(
          'query { payrollForm126File(year: 2025, report: BITUACH_LEUMI_HALF_YEAR) { id } }',
        );
        expect(halfYear?.message).toContain('must list at least one employee');
        const { employees, months, warnings } = await form126(2025);
        expect(employees).toHaveLength(1);
        expect(field(employees[0], 20, '24')).toBe('11');
        expect(Number(field(months[10], 50, '7'))).toBe(1);
        expect(warnings[0]).toContain('Bravo Example is not in Form 126');
        expect(warnings.some(warning => warning.startsWith('Field 122ה'))).toBe(true);
      } finally {
        await setMaritalStatus(null);
        await withSuperuserClient(client =>
          client.query(
            `DELETE FROM ${qualifyTable('salaries')} WHERE charge_id = $1 AND month = '2025-11'`,
            [CHARGE_ID],
          ),
        );
      }
    });
  });
});

describe('a salary charge paid outside Accounter', () => {
  const PAID_FIELDS = /* GraphQL */ `
    workerId
    net
    nationalInsuranceEmployee
    nationalInsuranceEmployer
    healthInsurance
    pensionEmployee
    pensionEmployer
    severance
    trainingFundEmployee
    trainingFundEmployer
  `;
  type Payslip = {
    workerId: string;
    net: number;
    nationalInsuranceEmployee: number;
    nationalInsuranceEmployer: number;
    healthInsurance: number;
    pensionEmployee: number;
    pensionEmployer: number;
    severance: number;
    trainingFundEmployee: number;
    trainingFundEmployer: number;
  };

  interface CalculatedPayroll {
    month: string | null;
    status: string;
    source: string | null;
    reconciliation: {
      balanced: boolean;
      lines: Array<{ kind: string; expected: number; paid: number; deferred: boolean }>;
    } | null;
  }

  /** A PAYROLL charge whose bank payments are what `payslips` pay, `netShortBy` short to A. */
  async function paidCharge(chargeId: string, paidOn: string, payslips: Payslip[], netShortBy = 0) {
    const pension = payslips.reduce(
      (sum, p) => sum + p.pensionEmployee + p.pensionEmployer + p.severance,
      0,
    );
    const training = payslips.reduce(
      (sum, p) => sum + p.trainingFundEmployee + p.trainingFundEmployer,
      0,
    );
    const socialSecurity = payslips.reduce(
      (sum, p) => sum + p.nationalInsuranceEmployee + p.nationalInsuranceEmployer + p.healthInsurance,
      0,
    );
    const { authorities } = await withSuperuserClient(async client => {
      const result = await client.query(
        `SELECT social_security_business_id FROM ${qualifyTable('businesses_admin')} WHERE id = $1`,
        [OWNER_ID],
      );
      return { authorities: result.rows[0]?.social_security_business_id as string };
    });
    const payments: Array<[string, number]> = [
      ...payslips.map(
        p => [p.workerId, p.net - (p.workerId === WORKER_A ? netShortBy : 0)] as [string, number],
      ),
      [PENSION_FUND, pension],
      [TRAINING_FUND, training],
      [authorities, socialSecurity],
    ];
    await withSuperuserClient(async client => {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type) VALUES ($1, $2, 'PAYROLL')`,
        [chargeId, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner, owner_id)
         VALUES ($1, 'payroll-run-test-account', 'BANK_ACCOUNT', $2, $2) ON CONFLICT (id) DO NOTHING`,
        [BANK_ACCOUNT, OWNER_ID],
      );
      for (const [index, [businessId, amount]] of payments.entries()) {
        const sourceId = makeUUID('transaction-source', `${chargeId}-${index}`);
        await client.query(
          `INSERT INTO ${qualifyTable('transactions_raw_list')} (id, etherscan_id) VALUES ($1, $2)`,
          [sourceId, makeUUID('transaction-etherscan', `${chargeId}-${index}`)],
        );
        await client.query(
          `INSERT INTO ${qualifyTable('transactions')}
             (owner_id, charge_id, account_id, source_id, currency, event_date, amount,
              current_balance, business_id, source_reference, source_origin, origin_key)
           VALUES ($1, $2, $3, $4, 'ILS', $5, $6, 0, $7, 'payroll-run-test', 'test', $8)`,
          [
            OWNER_ID,
            chargeId,
            BANK_ACCOUNT,
            sourceId,
            paidOn,
            -Math.round(amount * 100) / 100,
            businessId,
            `payroll-run-test-${chargeId}-${index}`,
          ],
        );
      }
    });
  }

  const calculatedPayroll = (chargeId: string) =>
    execute<{ charge: { calculatedPayroll: CalculatedPayroll } }>(
      ACCOUNTANT_USER,
      /* GraphQL */ `
        query Calculated($chargeId: UUID!) {
          charge(chargeId: $chargeId) {
            ... on SalaryCharge {
              calculatedPayroll {
                month
                status
                source
                reconciliation { balanced lines { kind expected paid deferred } }
              }
            }
          }
        }
      `,
      { chargeId },
    );

  const regenerate = (chargeId: string) =>
    execute(
      OWNER_USER,
      /* GraphQL */ `
        mutation Regenerate($chargeId: UUID!) {
          regenerateLedgerRecords(chargeIds: [$chargeId]) { __typename }
        }
      `,
      { chargeId },
    );

  const salaryRowsOf = (chargeId: string) =>
    withSuperuserClient(async client => {
      const result = await client.query(
        `SELECT employee_id, month, direct_payment_amount FROM ${qualifyTable('salaries')}
         WHERE charge_id = $1 ORDER BY employee_id`,
        [chargeId],
      );
      return result.rows;
    });

  const preview = async (month: string) =>
    (
      await execute<{ payrollPreview: { payslips: Payslip[] } }>(
        OWNER_USER,
        `query { payrollPreview(month: "${month}") { payslips { ${PAID_FIELDS} } } }`,
      )
    ).payrollPreview.payslips;

  it('attaches the calculated payroll when it pays what the charge paid', async () => {
    const march = await preview('2026-03');
    await paidCharge(MARCH_CHARGE, '2026-04-08', march);

    const before = await calculatedPayroll(MARCH_CHARGE);
    expect(before.charge.calculatedPayroll).toMatchObject({
      month: '2026-03',
      status: 'MATCHES',
      source: 'CALCULATED',
      reconciliation: { balanced: true },
    });
    expect(await salaryRowsOf(MARCH_CHARGE)).toEqual([]);

    // Validating the ledger generates it, and stores nothing: not for access that only reads either.
    await withReadOnlyAccess(() =>
      execute(
        OWNER_USER,
        `query { charge(chargeId: "${MARCH_CHARGE}") { ledger { validate { errors } } } }`,
      ),
    );
    expect(await salaryRowsOf(MARCH_CHARGE)).toEqual([]);

    await regenerate(MARCH_CHARGE);

    const rows = await salaryRowsOf(MARCH_CHARGE);
    expect(rows.map(row => [row.employee_id, row.month, Number(row.direct_payment_amount)])).toEqual(
      march
        .map(p => [p.workerId, '2026-03', p.net])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    const run = await execute<{
      payrollRun: { status: string; comments: Array<{ authorRole: string | null; text: string }> };
    }>(
      ACCOUNTANT_USER,
      `query { payrollRun(month: "2026-03") { status comments { authorRole text } } }`,
    );
    expect(run.payrollRun.status).toBe('FINALIZED');
    expect(run.payrollRun.comments).toEqual([
      expect.objectContaining({ authorRole: 'SYSTEM', text: expect.stringContaining(MARCH_CHARGE) }),
    ]);
    expect((await calculatedPayroll(MARCH_CHARGE)).charge.calculatedPayroll.status).toBe(
      'HAS_RECORDS',
    );
  });

  it('leaves a charge whose payments differ from the calculation without salary records', async () => {
    const april = await preview('2026-04');
    await paidCharge(APRIL_CHARGE, '2026-05-07', april, 500);

    const calculated = await calculatedPayroll(APRIL_CHARGE);
    expect(calculated.charge.calculatedPayroll.status).toBe('DIFFERS');
    expect(calculated.charge.calculatedPayroll.reconciliation?.balanced).toBe(false);

    await regenerate(APRIL_CHARGE);
    expect(await salaryRowsOf(APRIL_CHARGE)).toEqual([]);
    const run = await execute<{ payrollRun: null | { status: string } }>(
      ACCOUNTANT_USER,
      `query { payrollRun(month: "2026-04") { status } }`,
    );
    expect(run.payrollRun).toBeNull();
  });

  it('links a month with no salary records to the salary charge its payments date to it', async () => {
    const result = await execute<{ payrollMonthSalaryCharges: Array<{ id: string }> }>(
      ACCOUNTANT_USER,
      `query { payrollMonthSalaryCharges(month: "2026-04") { id } }`,
    );
    expect(result.payrollMonthSalaryCharges).toEqual([{ id: APRIL_CHARGE }]);
  });

  it('counts an expense refunded with the salary as paid to the employee', async () => {
    // April's records are entered from its payslips: May is attached only after it
    await importMonthLike(
      { chargeId: MARCH_CHARGE, month: '2026-03' },
      { chargeId: APRIL_CHARGE, month: '2026-04' },
    );
    const may = await preview('2026-05');
    // worker A is transferred 300 more than the net salary: a refund of an expense they paid
    await paidCharge(MAY_CHARGE, '2026-06-08', may, -300);
    await withSuperuserClient(async client => {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type, user_description)
         VALUES ($1, $2, 'COMMON', 'Taxi paid by worker A')`,
        [EXPENSE_CHARGE, OWNER_ID],
      );
      // the expense charge's ledger owes worker A the 300
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, currency, invoice_date, value_date, description,
            debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
         VALUES ($1, $2, 'ILS', '2026-05-10', '2026-05-10', 'Taxi', $1, 300, $3, 300)`,
        [OWNER_ID, EXPENSE_CHARGE, WORKER_A],
      );
    });

    type Refunds = {
      charge: {
        reimbursements: Array<{ id: string; employee: { id: string }; amount: { raw: number } }>;
        reimbursementSuggestions: Array<{
          employee: { id: string };
          charge: { id: string };
          owed: { raw: number };
        }>;
      };
    };
    const refunds = () =>
      execute<Refunds>(
        ACCOUNTANT_USER,
        /* GraphQL */ `
          query Refunds($chargeId: UUID!) {
            charge(chargeId: $chargeId) {
              ... on SalaryCharge {
                reimbursements { id employee { id } amount { raw } }
                reimbursementSuggestions { employee { id } charge { id } owed { raw } }
              }
            }
          }
        `,
        { chargeId: MAY_CHARGE },
      );

    expect((await calculatedPayroll(MAY_CHARGE)).charge.calculatedPayroll.status).toBe('DIFFERS');
    expect((await refunds()).charge.reimbursementSuggestions).toEqual([
      { employee: { id: WORKER_A }, charge: { id: EXPENSE_CHARGE }, owed: { raw: 300 } },
    ]);

    await execute(
      OWNER_USER,
      /* GraphQL */ `
        mutation Refund($salaryChargeId: UUID!, $employeeId: UUID!, $reimbursedChargeId: UUID!) {
          reimburseExpenseWithSalary(
            salaryChargeId: $salaryChargeId
            employeeId: $employeeId
            reimbursedChargeId: $reimbursedChargeId
          ) { id }
        }
      `,
      { salaryChargeId: MAY_CHARGE, employeeId: WORKER_A, reimbursedChargeId: EXPENSE_CHARGE },
    );
    const linked = await refunds();
    expect(linked.charge.reimbursements).toEqual([
      { id: expect.any(String), employee: { id: WORKER_A }, amount: { raw: 300 } },
    ]);
    expect(linked.charge.reimbursementSuggestions).toEqual([]);

    // with the refund counted, the calculation pays what the charge paid and is attached
    expect((await calculatedPayroll(MAY_CHARGE)).charge.calculatedPayroll).toMatchObject({
      status: 'MATCHES',
      reconciliation: { balanced: true },
    });
    await regenerate(MAY_CHARGE);
    expect(await salaryRowsOf(MAY_CHARGE)).toHaveLength(may.length);

    // the payroll check of the attached records counts the refund too
    const reconciled = await execute<{ charge: { payrollReconciliation: { balanced: boolean } } }>(
      ACCOUNTANT_USER,
      /* GraphQL */ `
        query Reconciled($chargeId: UUID!) {
          charge(chargeId: $chargeId) {
            ... on SalaryCharge { payrollReconciliation { balanced } }
          }
        }
      `,
      { chargeId: MAY_CHARGE },
    );
    expect(reconciled.charge.payrollReconciliation.balanced).toBe(true);

    await execute(
      OWNER_USER,
      `mutation { removeSalaryReimbursement(id: "${linked.charge.reimbursements[0].id}") { id } }`,
    );
    expect((await refunds()).charge.reimbursements).toEqual([]);
    expect((await refunds()).charge.reimbursementSuggestions).toHaveLength(1);
  });
});

describe('the salary records of a finalized month', () => {
  type Outcome = { __typename: string; message?: string };

  /** Runs a salary mutation that answers a union and returns the outcome and the raw result. */
  async function salaryMutation(userId: string, query: string): Promise<Outcome> {
    const data = await execute<Record<string, Outcome>>(userId, query);
    return Object.values(data)[0];
  }

  async function taxAmountOf(month: string): Promise<number> {
    return withSuperuserClient(async client => {
      const { rows } = await client.query(
        `SELECT tax_amount FROM ${qualifyTable('salaries')}
         WHERE charge_id = $1 AND month = $2 AND employee_id = $3`,
        [CHARGE_ID, month, WORKER_A],
      );
      return Number(rows[0].tax_amount);
    });
  }

  it('refuses updateSalaryRecord and leaves the record as the payslip made it', async () => {
    const before = await taxAmountOf(MONTH);
    const outcome = await salaryMutation(
      OWNER_USER,
      `mutation {
        updateSalaryRecord(salaryRecord: { employeeId: "${WORKER_A}", month: "${MONTH}", taxAmount: 999999 }) {
          __typename
          ... on CommonError { message }
        }
      }`,
    );
    expect(outcome.__typename).toBe('CommonError');
    expect(outcome.message).toContain(MONTH);
    expect(outcome.message).toContain('finalized');
    expect(await taxAmountOf(MONTH)).toBe(before);
  });

  it('refuses insertOrUpdateSalaryRecords with the lock message', async () => {
    const outcome = await salaryMutation(
      OWNER_USER,
      `mutation {
        insertOrUpdateSalaryRecords(salaryRecords: [{ employeeId: "${WORKER_A}", employer: "${OWNER_ID}", month: "${MONTH}", directPaymentAmount: 1, taxAmount: 999999 }]) {
          __typename
          ... on CommonError { message }
        }
      }`,
    );
    expect(outcome.__typename).toBe('CommonError');
    expect(outcome.message).toContain('finalized');
  });

  it('refuses insertSalaryRecords for the month', async () => {
    const outcome = await salaryMutation(
      OWNER_USER,
      `mutation {
        insertSalaryRecords(salaryRecords: [{ employeeId: "${WORKER_B}", employer: "${OWNER_ID}", month: "${MONTH}-01", directPaymentAmount: 1, chargeId: "${CHARGE_ID}" }]) {
          __typename
          ... on CommonError { message }
        }
      }`,
    );
    expect(outcome.__typename).toBe('CommonError');
    expect(outcome.message).toContain(MONTH);
    expect(outcome.message).toContain('finalized');
  });

  it('still edits a month that has no finalized run', async () => {
    const outcome = await salaryMutation(
      OWNER_USER,
      `mutation {
        updateSalaryRecord(salaryRecord: { employeeId: "${WORKER_A}", month: "2026-02", taxAmount: 1234 }) {
          __typename
          ... on CommonError { message }
        }
      }`,
    );
    expect(outcome.__typename).toBe('UpdateSalaryRecordSuccessfulResult');
    expect(await taxAmountOf('2026-02')).toBe(1234);
  });
});

describe('salary records typed by hand', () => {
  type SalaryRecord = {
    month: string;
    directAmount: { raw: number };
    jobPercentage: number;
    hours: number | null;
    hourlyRate: { raw: number } | null;
  };
  type Outcome = {
    __typename: string;
    message?: string;
    salaryRecords?: SalaryRecord[];
    salaryRecord?: SalaryRecord;
  };

  const FULL_TIME_MONTH = '2024-05';
  const HOURLY_MONTH = '2024-06';
  const FIELDS = `
    __typename
    ... on CommonError { message }
    ... on InsertSalaryRecordsSuccessfulResult { salaryRecords { ...Typed } }
    ... on UpdateSalaryRecordSuccessfulResult { salaryRecord { ...Typed } }
  `;

  async function salaryMutation(field: string, argument: string): Promise<Outcome> {
    const onOutcome =
      field === 'updateSalaryRecord'
        ? FIELDS.replace(/.*InsertSalaryRecordsSuccessfulResult.*\n/, '')
        : FIELDS.replace(/.*UpdateSalaryRecordSuccessfulResult.*\n/, '');
    const data = await execute<Record<string, Outcome>>(
      OWNER_USER,
      `mutation { ${field}(${argument}) { ${onOutcome} } }
       fragment Typed on Salary { month directAmount { raw } jobPercentage hours hourlyRate { raw } }`,
    );
    return data[field];
  }

  afterAll(async () => {
    await withSuperuserClient(client =>
      client.query(`DELETE FROM ${qualifyTable('salaries')} WHERE month = ANY($1) AND employee_id = $2`, [
        [FULL_TIME_MONTH, HOURLY_MONTH],
        WORKER_B,
      ]),
    );
  });

  it('adds a month with no pay from the required fields alone, as a full-time job', async () => {
    expect(
      await salaryMutation(
        'insertSalaryRecords',
        `salaryRecords: [{ employeeId: "${WORKER_B}", employer: "${OWNER_ID}", month: "${FULL_TIME_MONTH}-01", directPaymentAmount: 0 }]`,
      ),
    ).toEqual({
      __typename: 'InsertSalaryRecordsSuccessfulResult',
      salaryRecords: [
        {
          month: FULL_TIME_MONTH,
          directAmount: { raw: 0 },
          jobPercentage: 100,
          hours: null,
          hourlyRate: null,
        },
      ],
    });
  });

  it('adds the month of a worker paid by the hour, and corrects its job percentage', async () => {
    const hourly = {
      month: HOURLY_MONTH,
      directAmount: { raw: 4000 },
      jobPercentage: 0,
      hours: 80,
      hourlyRate: { raw: 55.5 },
    };
    expect(
      await salaryMutation(
        'insertOrUpdateSalaryRecords',
        `salaryRecords: [{ employeeId: "${WORKER_B}", employer: "${OWNER_ID}", month: "${HOURLY_MONTH}", directPaymentAmount: 4000, jobPercentage: 0, hours: 80, hourlyRate: 55.5 }]`,
      ),
    ).toEqual({ __typename: 'InsertSalaryRecordsSuccessfulResult', salaryRecords: [hourly] });

    expect(
      await salaryMutation(
        'updateSalaryRecord',
        `salaryRecord: { employeeId: "${WORKER_B}", month: "${HOURLY_MONTH}", jobPercentage: 45 }`,
      ),
    ).toEqual({
      __typename: 'UpdateSalaryRecordSuccessfulResult',
      salaryRecord: { ...hourly, jobPercentage: 45 },
    });

    // left out of an update it keeps its value, the default is for a new record
    expect(
      await salaryMutation(
        'insertOrUpdateSalaryRecords',
        `salaryRecords: [{ employeeId: "${WORKER_B}", employer: "${OWNER_ID}", month: "${HOURLY_MONTH}", directPaymentAmount: 4100 }]`,
      ),
    ).toEqual({
      __typename: 'InsertSalaryRecordsSuccessfulResult',
      salaryRecords: [{ ...hourly, directAmount: { raw: 4100 }, jobPercentage: 45 }],
    });
  });
});

describe('leave fields and opening balances', () => {
  type Outcome = { __typename: string; message?: string };

  it('shows insertOrUpdateSalaryRecords the hint for a negative balance, not a generic failure', async () => {
    const data = await execute<{ insertOrUpdateSalaryRecords: Outcome }>(
      OWNER_USER,
      `mutation {
        insertOrUpdateSalaryRecords(salaryRecords: [{ employeeId: "${WORKER_A}", employer: "${OWNER_ID}", month: "2026-03", directPaymentAmount: 1, vacationDaysBalance: -2 }]) {
          __typename
          ... on CommonError { message }
        }
      }`,
    );
    expect(data.insertOrUpdateSalaryRecords.__typename).toBe('CommonError');
    expect(data.insertOrUpdateSalaryRecords.message).toContain('vacationDaysTaken');
  });

  async function setBalance(fields: string) {
    const data = await execute<{
      setEmployeeLeaveBalance: {
        vacationDays: number | null;
        sicknessDays: number | null;
        note: string | null;
      };
    }>(
      OWNER_USER,
      `mutation {
        setEmployeeLeaveBalance(input: { employeeId: "${WORKER_A}", asOfMonth: "2025-12", ${fields} }) {
          vacationDays
          sicknessDays
          note
        }
      }`,
    );
    return data.setEmployeeLeaveBalance;
  }

  it('keeps a field left out of setEmployeeLeaveBalance, clears one sent as null, and records who set it', async () => {
    expect(await setBalance('vacationDays: 10, sicknessDays: 20, note: "payslip"')).toEqual({
      vacationDays: 10,
      sicknessDays: 20,
      note: 'payslip',
    });
    expect(await setBalance('vacationDays: 11')).toEqual({
      vacationDays: 11,
      sicknessDays: 20,
      note: 'payslip',
    });
    expect(await setBalance('vacationDays: 12, sicknessDays: null, note: null')).toEqual({
      vacationDays: 12,
      sicknessDays: null,
      note: null,
    });
    const createdBy = await withSuperuserClient(async client => {
      const { rows } = await client.query(
        `SELECT created_by FROM ${qualifyTable('employee_leave_balances')}
         WHERE employee_id = $1 AND as_of_month = '2025-12'`,
        [WORKER_A],
      );
      return rows[0].created_by;
    });
    expect(createdBy).toBe(OWNER_USER);
  });
});

describe('requests that declare an agent client', () => {
  async function asAgent(query: string, variables = {}) {
    const response = await apps.get(OWNER_USER)!.fetch('http://localhost/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-client': 'mcp/test; client=vitest' },
      body: JSON.stringify({ query, variables }),
    });
    return (await response.json()) as GraphQLResponse<Record<string, unknown>>;
  }

  it('can set up a worker: terms, funds and tax profile', async () => {
    const result = await asAgent(
      /* GraphQL */ `
        mutation ($workerId: UUID!) {
          addEmployeeTerms(
            workerId: $workerId
            input: { effectiveFrom: "2027-01", baseSalary: 16000 }
          ) {
            effectiveFrom
            baseSalary
          }
        }
      `,
      { workerId: WORKER_A },
    );

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      addEmployeeTerms: { effectiveFrom: '2027-01', baseSalary: 16_000 },
    });
  });

  it('can record a refund of an expense on a salary charge', async () => {
    const result = await asAgent(
      /* GraphQL */ `
        mutation Refund($salaryChargeId: UUID!, $employeeId: UUID!, $reimbursedChargeId: UUID!)
        @dryRun {
          reimburseExpenseWithSalary(
            salaryChargeId: $salaryChargeId
            employeeId: $employeeId
            reimbursedChargeId: $reimbursedChargeId
          ) {
            ... on SalaryCharge {
              reimbursements {
                employee {
                  id
                }
                amount {
                  raw
                }
              }
            }
          }
        }
      `,
      { salaryChargeId: MAY_CHARGE, employeeId: WORKER_A, reimbursedChargeId: EXPENSE_CHARGE },
    );

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      reimburseExpenseWithSalary: {
        reimbursements: [{ employee: { id: WORKER_A }, amount: { raw: 300 } }],
      },
    });
  });

  it('must confirm removing a refund', async () => {
    const result = await asAgent(
      `mutation { removeSalaryReimbursement(id: "${makeUUID('salary-reimbursement', 'none')}") { id } }`,
    );

    expect(result.errors?.[0]?.extensions?.code).not.toBe('AGENT_FORBIDDEN');
  });

  it.each([
    ['createPayrollRun', `createPayrollRun(month: "2027-01") { id }`],
    ['approvePayrollRun', `approvePayrollRun(month: "${MONTH}") { id }`],
    ['finalizePayrollRun', `finalizePayrollRun(month: "${MONTH}", chargeId: "${CHARGE_ID}") { id }`],
    ['updatePayrollEmployerSettings', `updatePayrollEmployerSettings(input: {}) { deductionFileNumber }`],
    ['inviteEmployee', `inviteEmployee(workerId: "${WORKER_A}", email: "a@example.com") { worker { id } }`],
    [
      'setUpWorkerSelfService',
      `setUpWorkerSelfService(workerId: "${WORKER_A}", email: "a@example.com") { worker { id } }`,
    ],
  ])('are refused %s, which stays with a person', async (field, selection) => {
    const result = await asAgent(`mutation { ${selection} }`);

    expect(result.errors?.[0]?.extensions?.code).toBe('AGENT_FORBIDDEN');
    expect(result.errors?.[0]?.message).toContain(`Mutation.${field}`);
  });
});

describe('the facts of an employee', () => {
  async function asOwner(query: string, variables = {}) {
    const response = await apps.get(OWNER_USER)!.fetch('http://localhost/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    return (await response.json()) as GraphQLResponse<Record<string, unknown>>;
  }

  it('keep the parent, child cost and combat reserve facts of a tax profile', async () => {
    const add = (input: string) =>
      asOwner(`mutation {
        addEmployeeTaxProfile(
          workerId: "${WORKER_A}"
          input: { taxYear: 2027, effectiveFrom: "2027-01", ${input} }
        ) { soleParent childMaintenancePercent combatReserveDaysPreviousYear }
      }`);

    const facts = { soleParent: true, childMaintenancePercent: 37.5, combatReserveDaysPreviousYear: 62 };
    const added = await add(
      'soleParent: true, childMaintenancePercent: 37.5, combatReserveDaysPreviousYear: 62',
    );
    expect(added.errors).toBeUndefined();
    expect(added.data).toEqual({ addEmployeeTaxProfile: facts });

    // the same month again replaces it, and a fact left out is not stated
    const replaced = await add('maritalStatus: SINGLE');
    expect(replaced.data).toEqual({
      addEmployeeTaxProfile: {
        soleParent: false,
        childMaintenancePercent: null,
        combatReserveDaysPreviousYear: null,
      },
    });

    for (const input of ['childMaintenancePercent: 101', 'combatReserveDaysPreviousYear: 367']) {
      expect((await add(input)).errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    }
  });

  it('keep a health fund once it is stated', async () => {
    const update = async (input: string) => {
      const { data, errors } = await asOwner(
        `mutation { updateWorker(id: "${WORKER_A}", input: { ${input} }) { healthFund } }`,
      );
      expect(errors).toBeUndefined();
      return data;
    };
    const store = (healthFund: string | null) =>
      withSuperuserClient(client =>
        client.query(
          `UPDATE ${qualifyTable('employees')} SET kupat_holim = $2 WHERE business_id = $1`,
          [WORKER_A, healthFund],
        ),
      );

    await store(null);
    expect(await update('phone: "0522222222"')).toEqual({ updateWorker: { healthFund: null } });
    expect(await update('healthFund: MEUHEDET')).toEqual({
      updateWorker: { healthFund: 'MEUHEDET' },
    });
    expect(await update('phone: "0533333333"')).toEqual({
      updateWorker: { healthFund: 'MEUHEDET' },
    });

    // free text from before there was a list: read when it names a fund, and never an error
    await store('כללית');
    expect(await update('healthFund: null')).toEqual({ updateWorker: { healthFund: 'CLALIT' } });
    await store('Example Fund');
    expect(await update('healthFund: null')).toEqual({ updateWorker: { healthFund: null } });
  });

  it('need an Israeli ID number with a valid check digit', async () => {
    const update = (id: string, nationalId: string, more = '') =>
      asOwner(
        `mutation { updateWorker(id: "${id}", input: { nationalId: "${nationalId}" ${more} }) { nationalId } }`,
      );
    const valid = validIsraeliId('12345678');
    const mistyped = `${valid.slice(0, 8)}${(Number(valid[8]) + 1) % 10}`;

    const refused = await update(WORKER_A, mistyped);
    expect(refused.errors?.[0]).toMatchObject({
      message: expect.stringContaining('not a valid Israeli ID number'),
      extensions: { code: 'BAD_USER_INPUT' },
    });
    const spaced = await update(WORKER_A, `${valid.slice(0, 3)} ${valid.slice(3, 8)}-${valid[8]}`);
    expect(spaced.data).toEqual({ updateWorker: { nationalId: valid } });

    // a new employee is checked too, before anything is stored
    const created = await asOwner(`mutation {
      createWorker(input: {
        name: "Mistyped Example", employmentType: ISRAELI_EMPLOYEE, startDate: "2026-01-01",
        nationalId: "${mistyped}"
      }) { id }
    }`);
    expect(created.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');

    // an ID stored before the check stays, so that another detail can still be changed
    await withSuperuserClient(client =>
      client.query(
        `UPDATE ${qualifyTable('employees')} SET national_id = $2 WHERE business_id = $1`,
        [WORKER_A, mistyped],
      ),
    );
    const kept = await update(WORKER_A, mistyped, 'phone: "0522222222"');
    expect(kept.errors).toBeUndefined();
    expect(kept.data).toEqual({ updateWorker: { nationalId: mistyped } });

    // a worker who is not an Israeli employee may have a foreign ID
    const foreign = await update(WORKER_A, 'AB-1234 X', 'employmentType: FOREIGN_CONTRACTOR');
    expect(foreign.data).toEqual({ updateWorker: { nationalId: 'AB-1234 X' } });
  });
});
