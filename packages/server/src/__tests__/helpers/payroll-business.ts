import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { expect } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { makeUUID } from '../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../environment.js';
import { createGraphQLApp } from '../../modules-app.js';
import { agentPlugins } from '../../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../../plugins/db-cleanup-plugin.js';
import { CountryCode, Currency } from '../../shared/enums.js';
import { createBusiness, createFinancialAccount, createTaxCategory } from '../factories/index.js';
import { copyAdminContext } from './admin-context-builder.js';
import { TestDatabase } from './db-setup.js';
import { insertFixture } from './fixture-loader.js';
import { ensureUserAccount } from './seed-helpers.js';
import { qualifyTable } from './test-db-config.js';

/** Who sends a request: a member by their id, or a program by the `x-api-key` among its headers. */
export type Reader = { name: string; userId: string; headers?: Record<string, string> };

export type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string; chargeIds?: string[] } }>;
};

/** A GraphQL request with files (https://github.com/jaydenseric/graphql-multipart-request-spec). */
function multipartBody(
  query: string,
  variables: Record<string, unknown>,
  files: ReadonlyArray<[name: string, file: unknown]>,
): FormData {
  const body = new FormData();
  const withoutFiles = { ...variables, ...Object.fromEntries(files.map(([name]) => [name, null])) };
  body.append('operations', JSON.stringify({ query, variables: withoutFiles }));
  body.append(
    'map',
    JSON.stringify(Object.fromEntries(files.map(([name]) => [name, [`variables.${name}`]]))),
  );
  for (const [name, file] of files) {
    body.append(name, file as File);
  }
  return body;
}

/** The business `db.seedAdmin()` creates; its admin context is the template for the suite's. */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');

/**
 * A made-up business with two workers who started in June 2026, for suites that run salary charges
 * through the whole application. Each suite has its own (the ids come from its name), so its salary
 * settings are complete, its books can be closed, and suites running at once do not meet.
 *
 * `start` creates it and `stop` removes it, with everything the suite added to it.
 */
export function payrollBusiness(suite: string) {
  const uuid = (kind: string, name: string) => makeUUID(kind, `${suite}-${name}`);

  const OWNER_ID = uuid('business', 'owner');
  const OWNER_USER = uuid('user', 'owner');
  const ACCOUNTANT_USER = uuid('user', 'accountant');
  const EMPLOYEE_USER = uuid('user', 'employee');
  const SCRAPER_USER = uuid('user', 'scraper');

  const WORKER_A = uuid('business', 'worker-a');
  const WORKER_B = uuid('business', 'worker-b');
  const PENSION_FUND = uuid('business', 'pension-fund');
  const SOCIAL_SECURITY = uuid('business', 'social-security');
  const TAX_DEDUCTIONS = uuid('business', 'tax-deductions');
  const EMPLOYEES_BATCH = uuid('business', 'employees-batch');

  const BANK = uuid('tax-category', 'bank');
  const BALANCE_CANCELLATION = uuid('tax-category', 'balance-cancellation');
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
  const ACCOUNT_NUMBER = `${suite}-1`;

  const OWNER: Reader = { name: 'the business owner', userId: OWNER_USER };
  const ACCOUNTANT: Reader = { name: 'the accountant', userId: ACCOUNTANT_USER };
  const ASSISTANT: Reader = {
    name: "the owner's AI assistant",
    userId: OWNER_USER,
    headers: { 'x-agent-client': 'mcp/test; client=vitest' },
  };
  const EMPLOYEE: Reader = { name: 'an employee', userId: EMPLOYEE_USER };
  /** Opens a charge, as every member but an employee does, and may not read payroll. */
  const SCRAPER: Reader = { name: 'the scraper', userId: SCRAPER_USER };

  let db: TestDatabase;
  let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

  /** Sends a request. A file goes as the variable of its name, in a multipart request. */
  async function request<T>(
    reader: Reader,
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<GraphQLResponse<T>> {
    const headers = { 'x-test-user': reader.userId, ...reader.headers };
    const files = Object.entries(variables).filter(([, value]) => value instanceof File);
    const response = await yoga.fetch(
      'http://localhost/graphql',
      files.length > 0
        ? { method: 'POST', headers, body: multipartBody(query, variables, files) }
        : {
            method: 'POST',
            headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify({ query, variables }),
          },
    );
    return (await response.json()) as GraphQLResponse<T>;
  }

  async function execute<T>(
    reader: Reader,
    query: string,
    variables?: Record<string, unknown>,
  ): Promise<T> {
    const { data, errors } = await request<T>(reader, query, variables);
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

  /** Deletes the payments of every month, with the raw rows behind them. */
  async function removePayments() {
    const payments = await rows<{ source_id: string }>(
      `DELETE FROM ${qualifyTable('transactions')} WHERE owner_id = $1 RETURNING source_id`,
      [OWNER_ID],
    );
    await rows(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [
      payments.map(payment => payment.source_id),
    ]);
  }

  /** Deletes the business and everything in it; safe to run when nothing exists. */
  async function remove() {
    await removePayments();
    await withSuperuserClient(async client => {
      for (const table of [
        'employee_expenses',
        'netsuite_expense_documents',
        'employee_expense_types',
        'expense_employees',
        'business_trips_employee_payments',
        'business_trips_transactions_match',
        'business_trips_transactions_accommodations',
        'business_trips_transactions_car_rental',
        'business_trips_transactions_flights',
        'business_trips_transactions_other',
        'business_trips_transactions_tns',
        'business_trips_transactions',
        'business_trip_charges',
        'business_trips_attendees',
        'business_trips',
        'documents',
        'files',
        'salary_reimbursements',
        'salaries',
        'payroll_runs',
        'payroll_month_inputs',
        'employee_terms',
        'employee_fund_accounts',
        'employee_tax_profiles',
        'payroll_employer_settings',
        'ledger_records',
        'charge_balance_cancellation',
        'charge_unbalanced_ledger_businesses',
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
        const column = ['business_users', 'audit_logs'].includes(table)
          ? 'business_id'
          : 'owner_id';
        await client.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = $1`, [OWNER_ID]);
      }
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

  async function seed(client: PoolClient) {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, $2, 'business', NULL)`,
      [OWNER_ID, `${suite} owner`],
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
            createBusiness({ id: OWNER_ID, name: `${suite} owner` }),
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
            createTaxCategory({
              id: BALANCE_CANCELLATION,
              name: 'Example balance cancellation',
              ownerId: OWNER_ID,
            }),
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
      balance_cancellation_tax_category_id: BALANCE_CANCELLATION,
    });
    for (const [userId, role] of [
      [OWNER_USER, 'business_owner'],
      [ACCOUNTANT_USER, 'accountant'],
      [EMPLOYEE_USER, 'employee'],
      [SCRAPER_USER, 'scraper'],
    ]) {
      await ensureUserAccount(client, userId);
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
  }

  /** Creates the business, what `seedMore` adds to it in the same transaction, and the application. */
  async function start(seedMore: (client: PoolClient) => Promise<void>) {
    db = new TestDatabase();
    await db.connect();
    await db.ensureLatestSchema();
    await db.seedAdmin();
    await remove();
    await withSuperuserClient(async client => {
      await client.query('BEGIN');
      try {
        await seed(client);
        await seedMore(client);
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
        ...agentPlugins(transformedSchema, { confirmationSecret: `${suite}-secret` }),
        useGraphQLModules(application),
        useSchema(transformedSchema),
      ],
      context: ({ request: { headers } }) => ({
        env,
        pool,
        rawAuth: headers.has('x-api-key')
          ? { authType: 'apiKey', token: headers.get('x-api-key') }
          : { authType: 'devBypass', token: headers.get('x-test-user') },
      }),
    });
  }

  async function stop() {
    if (!db) {
      return;
    }
    await remove();
    await db.close();
  }

  /** The workers' salaries, pension and tax facts from June 2026, through the API. */
  async function setSalaries(salaryOfA: number, salaryOfB: number) {
    for (const [workerId, baseSalary] of [
      [WORKER_A, salaryOfA],
      [WORKER_B, salaryOfB],
    ]) {
      await execute(
        OWNER,
        /* GraphQL */ `
          mutation {
            addEmployeeTerms(
              workerId: "${workerId}"
              input: { effectiveFrom: "2026-06", baseSalary: ${baseSalary} }
            ) { id }
            addEmployeeFundAccount(
              workerId: "${workerId}"
              input: {
                kind: PENSION
                fundId: "${PENSION_FUND}"
                effectiveFrom: "2026-06"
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
  }

  /** Pays each amount to its business from the bank account, on the charge. */
  async function pay(
    chargeId: string,
    paidOn: string,
    payments: ReadonlyArray<[businessId: string, amount: number]>,
  ) {
    await withSuperuserClient(async client => {
      for (const [index, [businessId, amount]] of payments.entries()) {
        const originKey = uuid('raw-transaction', `${chargeId}-${paidOn}-${index}`);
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
            chargeId,
            source.rows[0].id,
            paidOn,
            -Math.round(amount * 100) / 100,
            businessId,
            originKey,
          ],
        );
      }
    });
  }

  /**
   * Pays a month from `chargeId` as `payrollPreview` calculates it now: the employees in one batch,
   * the pension fund, Bituach Leumi and, with `payIncomeTax`, the income tax. Returns the tax.
   */
  async function payMonth(
    month: string,
    {
      chargeId,
      paidOn,
      payIncomeTax,
    }: { chargeId: string; paidOn: string; payIncomeTax: boolean },
  ): Promise<number> {
    const { payrollPreview } = await execute<{
      payrollPreview: { payslips: Array<Record<string, number>> };
    }>(
      OWNER,
      /* GraphQL */ `
        {
          payrollPreview(month: "${month}") {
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
    const incomeTax = total('incomeTax');
    const payments: Array<[businessId: string, amount: number]> = [
      [EMPLOYEES_BATCH, total('netToPay')],
      [PENSION_FUND, total('pensionEmployee', 'pensionEmployer', 'severance')],
      [
        SOCIAL_SECURITY,
        total('nationalInsuranceEmployee', 'nationalInsuranceEmployer', 'healthInsurance'),
      ],
    ];
    if (payIncomeTax && incomeTax > 0) {
      payments.push([TAX_DEDUCTIONS, incomeTax]);
    }
    await pay(chargeId, paidOn, payments);
    return incomeTax;
  }

  return {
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
    SALARY_TAX_CATEGORIES,
    OWNER,
    OWNER_USER,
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
    pay,
    payMonth,
    removePayments,
  };
}
