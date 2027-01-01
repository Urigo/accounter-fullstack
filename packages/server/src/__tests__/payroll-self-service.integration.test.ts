import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { TestDatabase } from './helpers/db-setup.js';
import { withReadOnlyAccess } from './helpers/read-only-access.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Payroll self-service end to end, through the real application with dev-bypass identities.
 *
 * Inside one business every member reads under the same tenant, so row-level security does not
 * separate one employee from another: these tests check that the payroll API does. An employee
 * sees and changes only their own worker record, cannot reach the owner's payroll queries, and
 * cannot change a month whose payroll is finalized. All names and ids are synthetic.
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
                throw new Error(`${String(key)} is stubbed in the payroll self-service test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'payroll-self-service-owner');
const OTHER_OWNER_ID = makeUUID('business', 'payroll-self-service-other-owner');
const WORKER_A = makeUUID('business', 'payroll-self-service-worker-a');
const WORKER_B = makeUUID('business', 'payroll-self-service-worker-b');
const WORKER_C = makeUUID('business', 'payroll-self-service-worker-c');
const OTHER_WORKER = makeUUID('business', 'payroll-self-service-other-worker');
const CHARGE_ID = makeUUID('charge', 'payroll-self-service-charge');
const INVITATION_C = makeUUID('invitation', 'payroll-self-service-invitation-c');

const OWNER_USER = makeUUID('user', 'payroll-self-service-owner');
const ACCOUNTANT_USER = makeUUID('user', 'payroll-self-service-accountant');
const EMPLOYEE_A_USER = makeUUID('user', 'payroll-self-service-employee-a');
const EMPLOYEE_B_USER = makeUUID('user', 'payroll-self-service-employee-b');
const EMPLOYEE_C_USER = makeUUID('user', 'payroll-self-service-employee-c');
/** owner of the other business: the same API there must not show this business's workers */
const OTHER_OWNER_USER = makeUUID('user', 'payroll-self-service-other-owner');

const ALL_USERS = [
  OWNER_USER,
  ACCOUNTANT_USER,
  EMPLOYEE_A_USER,
  EMPLOYEE_B_USER,
  EMPLOYEE_C_USER,
  OTHER_OWNER_USER,
];
const ALL_BUSINESSES = [OWNER_ID, OTHER_OWNER_ID];
const ALL_WORKERS = [WORKER_A, WORKER_B, WORKER_C, OTHER_WORKER];

const OPEN_MONTH = '2026-02';

/**
 * Logging days goes by the real calendar: this month and the ones around it, as YYYY-MM. In UTC,
 * as the server reads it: at the start of a month, the computer's own month can be a different one.
 */
const NOW = new Date();
const monthFromNow = (months: number) =>
  new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + months, 1)).toISOString().slice(0, 7);
const LAST_MONTH = monthFromNow(-1);
const THIS_MONTH = monthFromNow(0);
const NEXT_MONTH = monthFromNow(1);
/** the first Sunday (a working day in Israel) of a month, YYYY-MM-DD */
function firstSundayOf(month: string, plusDays = 0) {
  const [year, monthNumber] = month.split('-').map(Number);
  const day = new Date(Date.UTC(year, monthNumber - 1, 1));
  while (day.getUTCDay() !== 0) day.setUTCDate(day.getUTCDate() + 1);
  day.setUTCDate(day.getUTCDate() + plusDays);
  return day.toISOString().slice(0, 10);
}
const FINALIZED_MONTH = '2026-01';

const MY_PAYROLL = /* GraphQL */ `
  query MyPayroll {
    myPayroll {
      worker {
        id
        name
        notes
        hasLogin
        payslipConsent {
          method
        }
      }
      monthInputs {
        workerId
        month
        status
        vacationDays
        sickDays
        employeeNote
      }
    }
  }
`;
const SUBMIT = /* GraphQL */ `
  mutation SubmitMyMonthInputs($month: String!, $vacationDays: Float!, $sickDays: Float!, $note: String) {
    submitMyMonthInputs(month: $month, vacationDays: $vacationDays, sickDays: $sickDays, note: $note) {
      workerId
      month
      status
      vacationDays
      sickDays
      employeeNote
    }
  }
`;
const LOG_DAYS = /* GraphQL */ `
  mutation LogMyLeaveDays(
    $from: TimelessDate!
    $to: TimelessDate
    $kind: PayrollLeaveKind!
    $portion: Float
  ) {
    logMyLeaveDays(from: $from, to: $to, kind: $kind, portion: $portion) {
      id
      date
      kind
      portion
    }
  }
`;
const REMOVE_DAY = /* GraphQL */ `
  mutation RemoveMyLeaveDay($id: UUID!) {
    removeMyLeaveDay(id: $id)
  }
`;
const MY_LEAVE = /* GraphQL */ `
  query MyLeave {
    myPayroll {
      openMonth
      leaveDays {
        id
        date
        kind
        portion
      }
      monthInputs {
        month
        status
        vacationDays
        sickDays
        reserveDays
      }
    }
  }
`;
const ENTER_DAYS = /* GraphQL */ `
  mutation EnterDays($workerId: UUID!, $month: String!, $vacationDays: Float) {
    setPayrollMonthInputs(
      workerId: $workerId
      month: $month
      input: { vacationDays: $vacationDays, payItems: [{ code: "bonus", label: "Bonus", amount: 500 }] }
    ) {
      id
    }
  }
`;
const REPORTS = /* GraphQL */ `
  query Reports($month: String!) {
    payrollPreview(month: $month) {
      unreportedWorkers {
        id
      }
      unapprovedInputs {
        workerId
        vacationDays
        submittedAt
      }
      payslips {
        workerId
        vacationBalance
        warnings
      }
    }
  }
`;
const CONSENT = /* GraphQL */ `
  mutation GiveMyPayslipConsent {
    giveMyPayslipConsent {
      id
      payslipConsent {
        method
      }
    }
  }
`;
const WORKERS = /* GraphQL */ `
  query Workers {
    workers {
      id
      name
      notes
    }
  }
`;
const WORKER = /* GraphQL */ `
  query Worker($id: UUID!) {
    worker(id: $id) {
      id
    }
  }
`;
const PAYROLL_RUN = /* GraphQL */ `
  query PayrollRun($month: String!) {
    payrollRun(month: $month) {
      id
      status
    }
  }
`;
const PAYROLL_FORM = /* GraphQL */ `
  query PayrollForm($workerId: UUID, $year: Int!, $month: Int) {
    payrollForm(workerId: $workerId, form: PAYSLIP, year: $year, month: $month) {
      fileName
    }
  }
`;
const YEAR_FORM = /* GraphQL */ `
  query YearForm($workerId: UUID, $form: PayrollFormKind!, $year: Int!) {
    payrollForm(workerId: $workerId, form: $form, year: $year) {
      fileName
      encodedContent
      warnings
    }
  }
`;
const UPDATE_WORKER = /* GraphQL */ `
  mutation UpdateWorker($id: UUID!) {
    updateWorker(id: $id, input: { notes: "changed" }) {
      id
    }
  }
`;

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type App = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
const apps = new Map<string, App>();

async function executeRaw<T>(userId: string, query: string, variables = {}) {
  const response = await apps.get(userId)!.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(userId: string, query: string, variables = {}): Promise<T> {
  const json = await executeRaw<T>(userId, query, variables);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

async function errorCode(userId: string, query: string, variables = {}) {
  const json = await executeRaw(userId, query, variables);
  expect(json.errors?.length).toBeGreaterThan(0);
  return json.errors![0].extensions?.code;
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

async function ensureBusiness(client: PoolClient, id: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL) ON CONFLICT (id) DO NOTHING`,
    [id, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id)
     VALUES ($1, 'ISR', $1) ON CONFLICT (id) DO NOTHING`,
    [id],
  );
  await client.query(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`, [
    id,
  ]);
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
     ON CONFLICT DO NOTHING`,
    [id],
  );
}

async function ensureWorker(
  client: PoolClient,
  params: { id: string; ownerId: string; firstName: string; userId: string | null },
) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', $3) ON CONFLICT (id) DO NOTHING`,
    [params.id, `${params.firstName} Example`, params.ownerId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id)
     VALUES ($1, 'ISR', $2) ON CONFLICT (id) DO NOTHING`,
    [params.id, params.ownerId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('employees')}
       (business_id, owner_id, employer, start_work_date, first_name, last_name, user_id, notes)
     VALUES ($1, $2, $2, '2025-01-01', $3, 'Example', $4, 'owner note about ' || $3)
     ON CONFLICT (business_id) DO NOTHING`,
    [params.id, params.ownerId, params.firstName, params.userId],
  );
}

async function resetPayrollState() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('payroll_runs')} WHERE owner_id = ANY($1)`, [
      ALL_BUSINESSES,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('payroll_month_inputs')} WHERE owner_id = ANY($1)`,
      [ALL_BUSINESSES],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('payroll_leave_days')} WHERE owner_id = ANY($1)`,
      [ALL_BUSINESSES],
    );
    await client.query(`DELETE FROM ${qualifyTable('salaries')} WHERE owner_id = ANY($1)`, [
      ALL_BUSINESSES,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('payroll_employer_settings')} WHERE owner_id = ANY($1)`,
      [ALL_BUSINESSES],
    );
    await client.query(
      `UPDATE ${qualifyTable('employees')}
       SET payslip_consent_at = NULL, payslip_consent_method = NULL
       WHERE business_id = ANY($1)`,
      [ALL_WORKERS],
    );
    await client.query(
      `UPDATE ${qualifyTable('employees')} SET user_id = NULL WHERE business_id = $1`,
      [WORKER_C],
    );
    // the finalized month: a run whose charge is the month's salary charge
    await client.query(
      `INSERT INTO ${qualifyTable('payroll_runs')}
         (owner_id, month, status, charge_id, finalized_at)
       VALUES ($1, $2, 'FINALIZED', $3, now())`,
      [OWNER_ID, FINALIZED_MONTH, CHARGE_ID],
    );
  });
}

async function removeEverything() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('payroll_runs')} WHERE owner_id = ANY($1)`, [
      ALL_BUSINESSES,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('payroll_month_inputs')} WHERE owner_id = ANY($1)`,
      [ALL_BUSINESSES],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('payroll_leave_days')} WHERE owner_id = ANY($1)`,
      [ALL_BUSINESSES],
    );
    await client.query(`DELETE FROM ${qualifyTable('salaries')} WHERE owner_id = ANY($1)`, [
      ALL_BUSINESSES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [CHARGE_ID]);
    await client.query(`DELETE FROM ${qualifyTable('employees')} WHERE business_id = ANY($1)`, [
      ALL_WORKERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('invitations')} WHERE id = $1`, [INVITATION_C]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      ALL_USERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      ALL_WORKERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      ALL_WORKERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      ALL_BUSINESSES,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [ALL_BUSINESSES],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      ALL_BUSINESSES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      ALL_BUSINESSES,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await removeEverything();

  await withSuperuserClient(async client => {
    await ensureBusiness(client, OWNER_ID, 'Payroll self-service business');
    await ensureBusiness(client, OTHER_OWNER_ID, 'Payroll self-service other business');
    for (const [userId, businessId, role] of [
      [OWNER_USER, OWNER_ID, 'business_owner'],
      [ACCOUNTANT_USER, OWNER_ID, 'accountant'],
      [EMPLOYEE_A_USER, OWNER_ID, 'employee'],
      [EMPLOYEE_B_USER, OWNER_ID, 'employee'],
      [EMPLOYEE_C_USER, OWNER_ID, 'employee'],
      [OTHER_OWNER_USER, OTHER_OWNER_ID, 'business_owner'],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [userId, businessId, role],
      );
    }
    await ensureWorker(client, {
      id: WORKER_A,
      ownerId: OWNER_ID,
      firstName: 'Alpha',
      userId: EMPLOYEE_A_USER,
    });
    await ensureWorker(client, {
      id: WORKER_B,
      ownerId: OWNER_ID,
      firstName: 'Bravo',
      userId: EMPLOYEE_B_USER,
    });
    // C was invited: the accepted invitation links the login on first use
    await ensureWorker(client, { id: WORKER_C, ownerId: OWNER_ID, firstName: 'Charlie', userId: null });
    await client.query(
      `INSERT INTO ${qualifyTable('invitations')}
         (id, business_id, email, role_id, expires_at, token_hash, user_id, accepted_at)
       VALUES ($1, $2, 'charlie@example.com', 'employee', now() + interval '7 days',
               'payroll-self-service-token-hash', $3, now())`,
      [INVITATION_C, OWNER_ID, EMPLOYEE_C_USER],
    );
    await client.query(
      `UPDATE ${qualifyTable('employees')} SET invitation_id = $1 WHERE business_id = $2`,
      [INVITATION_C, WORKER_C],
    );
    await ensureWorker(client, {
      id: OTHER_WORKER,
      ownerId: OTHER_OWNER_ID,
      firstName: 'Delta',
      userId: null,
    });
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
        plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
        context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: userId } }),
      }),
    );
  }
});

beforeEach(resetPayrollState);

afterAll(async () => {
  if (db) {
    await removeEverything();
  }
});

type MyPayrollData = {
  myPayroll: {
    worker: {
      id: string;
      name: string;
      notes: string | null;
      hasLogin: boolean;
      payslipConsent: { method: string } | null;
    };
    monthInputs: Array<{ workerId: string; month: string; status: string; vacationDays: number }>;
  } | null;
};

describe('payroll self-service', () => {
  it("shows an employee their own worker record only, without the owner's notes", async () => {
    const a = await execute<MyPayrollData>(EMPLOYEE_A_USER, MY_PAYROLL);
    expect(a.myPayroll?.worker).toEqual({
      id: WORKER_A,
      name: 'Alpha Example',
      notes: null,
      hasLogin: true,
      payslipConsent: null,
    });
    const b = await execute<MyPayrollData>(EMPLOYEE_B_USER, MY_PAYROLL);
    expect(b.myPayroll?.worker.id).toBe(WORKER_B);
  });

  it('has no payroll for a member without a worker record', async () => {
    const data = await execute<MyPayrollData>(ACCOUNTANT_USER, MY_PAYROLL);
    expect(data.myPayroll).toBeNull();
  });

  it('links an invited employee to their worker record on first use', async () => {
    const linkedUser = () =>
      withSuperuserClient(async client => {
        const { rows } = await client.query<{ user_id: string | null }>(
          `SELECT user_id FROM ${qualifyTable('employees')} WHERE business_id = $1`,
          [WORKER_C],
        );
        return rows[0].user_id;
      });
    const readMyPayroll = () => execute<MyPayrollData>(EMPLOYEE_C_USER, MY_PAYROLL);

    // Access that only reads finds the record as well, and leaves the link for later.
    const read = await withReadOnlyAccess(readMyPayroll);
    expect(read.myPayroll?.worker).toMatchObject({ id: WORKER_C, hasLogin: true });
    expect(await linkedUser()).toBeNull();

    const data = await readMyPayroll();
    expect(data.myPayroll?.worker).toMatchObject({ id: WORKER_C, hasLogin: true });
    expect(await linkedUser()).toBe(EMPLOYEE_C_USER);
  });

  it("stores submitted days on the caller's own record, awaiting approval", async () => {
    // A month of the real calendar, because employees see the last twelve months only.
    const data = await execute<{ submitMyMonthInputs: Record<string, unknown> }>(
      EMPLOYEE_A_USER,
      SUBMIT,
      { month: LAST_MONTH, vacationDays: 2, sickDays: 1, note: 'two days off' },
    );
    expect(data.submitMyMonthInputs).toEqual({
      workerId: WORKER_A,
      month: LAST_MONTH,
      status: 'SUBMITTED',
      vacationDays: 2,
      sickDays: 1,
      employeeNote: 'two days off',
    });

    const a = await execute<MyPayrollData>(EMPLOYEE_A_USER, MY_PAYROLL);
    expect(a.myPayroll?.monthInputs.map(row => row.workerId)).toEqual([WORKER_A]);
    // the colleague does not see them
    const b = await execute<MyPayrollData>(EMPLOYEE_B_USER, MY_PAYROLL);
    expect(b.myPayroll?.monthInputs).toEqual([]);
  });

  it('refuses days for a finalized month', async () => {
    expect(
      await errorCode(EMPLOYEE_A_USER, SUBMIT, {
        month: FINALIZED_MONTH,
        vacationDays: 1,
        sickDays: 0,
      }),
    ).toBe('PAYROLL_MONTH_FINALIZED');
  });

  it('refuses a member who has no worker record', async () => {
    expect(
      await errorCode(ACCOUNTANT_USER, SUBMIT, { month: OPEN_MONTH, vacationDays: 1, sickDays: 0 }),
    ).toBe('FORBIDDEN');
  });

  it('adds up logged days into the month, for the owner to approve', async () => {
    const sunday = firstSundayOf(THIS_MONTH);
    // Sunday to the next Sunday: Friday and Saturday are skipped
    const logged = await execute<{ logMyLeaveDays: Array<{ date: string }> }>(
      EMPLOYEE_A_USER,
      LOG_DAYS,
      { from: sunday, to: firstSundayOf(THIS_MONTH, 7), kind: 'VACATION' },
    );
    expect(logged.logMyLeaveDays).toHaveLength(6);
    await execute(EMPLOYEE_A_USER, LOG_DAYS, {
      from: firstSundayOf(THIS_MONTH, 8),
      kind: 'SICK',
      portion: 0.5,
    });

    type Leave = {
      myPayroll: {
        leaveDays: Array<{ id: string; date: string; kind: string }>;
        monthInputs: Array<{ month: string; status: string; vacationDays: number; sickDays: number }>;
      };
    };
    const after = await execute<Leave>(EMPLOYEE_A_USER, MY_LEAVE);
    expect(after.myPayroll.monthInputs.find(row => row.month === THIS_MONTH)).toMatchObject({
      status: 'SUBMITTED',
      vacationDays: 6,
      sickDays: 0.5,
    });

    // logging a date again replaces it; removing a day adds the month up again
    await execute(EMPLOYEE_A_USER, LOG_DAYS, { from: sunday, kind: 'SICK' });
    const sick = after.myPayroll.leaveDays.find(day => day.date === firstSundayOf(THIS_MONTH, 8))!;
    expect(await execute(EMPLOYEE_A_USER, REMOVE_DAY, { id: sick.id })).toEqual({
      removeMyLeaveDay: true,
    });
    const final = await execute<Leave>(EMPLOYEE_A_USER, MY_LEAVE);
    expect(final.myPayroll.monthInputs.find(row => row.month === THIS_MONTH)).toMatchObject({
      vacationDays: 5,
      sickDays: 1,
    });

    // a colleague neither sees nor removes them
    const b = await execute<Leave>(EMPLOYEE_B_USER, MY_LEAVE);
    expect(b.myPayroll.leaveDays).toEqual([]);
    expect(
      await errorCode(EMPLOYEE_B_USER, REMOVE_DAY, { id: final.myPayroll.leaveDays[0].id }),
    ).toBe('NOT_FOUND');
  });

  it('moves on from last month once it is paid through salary records', async () => {
    const before = await execute<{ myPayroll: { openMonth: string } }>(EMPLOYEE_A_USER, MY_LEAVE);
    expect(before.myPayroll.openMonth).toBe(LAST_MONTH);
    await execute(EMPLOYEE_A_USER, LOG_DAYS, { from: firstSundayOf(LAST_MONTH), kind: 'SICK' });

    await withSuperuserClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('salaries')}
           (owner_id, employer, employee_id, month, direct_payment_amount)
         VALUES ($1, $1, $2, $3, 1000)`,
        [OWNER_ID, WORKER_A, LAST_MONTH],
      ),
    );
    const after = await execute<{
      myPayroll: { openMonth: string; leaveDays: Array<{ date: string }> };
    }>(EMPLOYEE_A_USER, MY_LEAVE);
    expect(after.myPayroll.openMonth).toBe(THIS_MONTH);
    expect(after.myPayroll.leaveDays).toEqual([]);
    expect(
      await errorCode(EMPLOYEE_A_USER, LOG_DAYS, { from: firstSundayOf(LAST_MONTH, 1), kind: 'SICK' }),
    ).toBe('PAYROLL_MONTH_FINALIZED');
    expect(
      await errorCode(EMPLOYEE_A_USER, SUBMIT, { month: LAST_MONTH, vacationDays: 1, sickDays: 0 }),
    ).toBe('PAYROLL_MONTH_FINALIZED');
    // a colleague without salary records for last month can still log it
    const b = await execute<{ myPayroll: { openMonth: string } }>(EMPLOYEE_B_USER, MY_LEAVE);
    expect(b.myPayroll.openMonth).toBe(LAST_MONTH);
  });

  describe('reporting that there were no days off', () => {
    type Reports = {
      payrollPreview: {
        unreportedWorkers: Array<{ id: string }>;
        unapprovedInputs: Array<{
          workerId: string;
          vacationDays: number;
          submittedAt: string | null;
        }>;
      };
    };
    type Inputs = { month: string; status: string; vacationDays: number; submittedAt: string | null };

    /** Who has not reported a month, and what waits for the owner's approval in it. */
    async function reportsOf(month: string) {
      const { payrollPreview } = await execute<Reports>(OWNER_USER, REPORTS, { month });
      return {
        unreported: payrollPreview.unreportedWorkers.map(worker => worker.id).sort(),
        unapproved: payrollPreview.unapprovedInputs,
      };
    }
    const report = (userId: string, month: string, vacationDays: number) =>
      execute<{ submitMyMonthInputs: { status: string } }>(userId, SUBMIT, {
        month,
        vacationDays,
        sickDays: 0,
      }).then(data => data.submitMyMonthInputs.status);
    async function inputsOf(workerId: string, month: string): Promise<Inputs & { pay_items: unknown[] }> {
      return withSuperuserClient(async client => {
        const { rows } = await client.query(
          `SELECT month, status, vacation_days::float AS "vacationDays", submitted_at AS "submittedAt",
                  approved_at AS "approvedAt", pay_items
           FROM ${qualifyTable('payroll_month_inputs')} WHERE employee_id = $1 AND month = $2`,
          [workerId, month],
        );
        return rows[0];
      });
    }

    // A and B are on the payroll; C has no employment terms, so nothing is expected of them
    beforeEach(() =>
      withSuperuserClient(async client => {
        await client.query(`DELETE FROM ${qualifyTable('employee_terms')} WHERE owner_id = $1`, [
          OWNER_ID,
        ]);
        await client.query(
          `INSERT INTO ${qualifyTable('employee_terms')}
             (owner_id, employee_id, effective_from, base_salary)
           VALUES ($1, $2, '2025-01', 10000), ($1, $3, '2025-01', 12000)`,
          [OWNER_ID, WORKER_A, WORKER_B],
        );
      }),
    );

    it('tells the owner who has reported, with zero days as a report of its own', async () => {
      const both = [WORKER_A, WORKER_B].sort();
      expect(await reportsOf(OPEN_MONTH)).toEqual({ unreported: both, unapproved: [] });

      expect(await report(EMPLOYEE_A_USER, OPEN_MONTH, 0)).toBe('SUBMITTED');
      expect(await reportsOf(OPEN_MONTH)).toEqual({
        unreported: [WORKER_B],
        unapproved: [{ workerId: WORKER_A, vacationDays: 0, submittedAt: expect.any(String) }],
      });
    });

    it('does not take what the owner entered for the report of the employee', async () => {
      await execute(OWNER_USER, ENTER_DAYS, {
        workerId: WORKER_B,
        month: OPEN_MONTH,
        vacationDays: 1,
      });
      expect((await reportsOf(OPEN_MONTH)).unreported).toContain(WORKER_B);

      // confirming the same days keeps the approval, and what else the owner entered
      expect(await report(EMPLOYEE_B_USER, OPEN_MONTH, 1)).toBe('APPROVED');
      expect((await reportsOf(OPEN_MONTH)).unreported).toEqual([WORKER_A]);
      expect(await inputsOf(WORKER_B, OPEN_MONTH)).toMatchObject({
        submittedAt: expect.any(Date),
        approvedAt: expect.any(Date),
        pay_items: [expect.objectContaining({ amount: 500 })],
      });

      // other days are for the owner to approve
      expect(await report(EMPLOYEE_B_USER, OPEN_MONTH, 0)).toBe('SUBMITTED');
      expect(await inputsOf(WORKER_B, OPEN_MONTH)).toMatchObject({
        vacationDays: 0,
        approvedAt: null,
        pay_items: [expect.objectContaining({ amount: 500 })],
      });
      expect((await reportsOf(OPEN_MONTH)).unapproved).toHaveLength(1);
    });

    it('does not take the removal of the last logged day for a report', async () => {
      const { logMyLeaveDays } = await execute<{ logMyLeaveDays: Array<{ id: string }> }>(
        EMPLOYEE_A_USER,
        LOG_DAYS,
        { from: firstSundayOf(THIS_MONTH), kind: 'VACATION' },
      );
      expect((await reportsOf(THIS_MONTH)).unreported).toEqual([WORKER_B]);

      await execute(EMPLOYEE_A_USER, REMOVE_DAY, { id: logMyLeaveDays[0].id });
      expect(await reportsOf(THIS_MONTH)).toEqual({
        unreported: [WORKER_A, WORKER_B].sort(),
        unapproved: [{ workerId: WORKER_A, vacationDays: 0, submittedAt: null }],
      });

      expect(await report(EMPLOYEE_A_USER, THIS_MONTH, 0)).toBe('SUBMITTED');
      expect((await reportsOf(THIS_MONTH)).unreported).toEqual([WORKER_B]);
    });

    it('expects no report of a month to come, or of one that is paid', async () => {
      expect((await reportsOf(NEXT_MONTH)).unreported).toEqual([]);

      await withSuperuserClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable('salaries')}
             (owner_id, employer, employee_id, month, direct_payment_amount)
           VALUES ($1, $1, $2, $3, 1000)`,
          [OWNER_ID, WORKER_A, OPEN_MONTH],
        ),
      );
      expect((await reportsOf(OPEN_MONTH)).unreported).toEqual([WORKER_B]);
      expect((await reportsOf(FINALIZED_MONTH)).unreported).toEqual([]);
    });

    it('counts reported days in the preview before they are approved, and says so', async () => {
      await withSuperuserClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable('employee_leave_balances')}
             (owner_id, employee_id, as_of_month, vacation_days)
           VALUES ($1, $2, $3, 10)`,
          [OWNER_ID, WORKER_A, FINALIZED_MONTH],
        ),
      );
      const payslipOfA = async () => {
        const { payrollPreview } = await execute<{
          payrollPreview: {
            payslips: Array<{ workerId: string; vacationBalance: number; warnings: string[] }>;
          };
        }>(OWNER_USER, REPORTS, { month: OPEN_MONTH });
        return payrollPreview.payslips.find(payslip => payslip.workerId === WORKER_A)!;
      };
      const waiting = 'The month inputs are submitted but not approved yet';

      const before = await payslipOfA();
      expect(before.warnings).not.toContain(waiting);
      expect(await report(EMPLOYEE_A_USER, OPEN_MONTH, 2)).toBe('SUBMITTED');
      const after = await payslipOfA();
      expect(after.warnings).toContain(waiting);
      expect(after.vacationBalance).toBeCloseTo(before.vacationBalance - 2, 4);
    });
  });

  it("records the employee's own digital payslip consent", async () => {
    const data = await execute<{
      giveMyPayslipConsent: { id: string; payslipConsent: { method: string } };
    }>(EMPLOYEE_B_USER, CONSENT);
    expect(data.giveMyPayslipConsent).toEqual({
      id: WORKER_B,
      payslipConsent: { method: 'SELF_SERVICE' },
    });
    const a = await execute<MyPayrollData>(EMPLOYEE_A_USER, MY_PAYROLL);
    expect(a.myPayroll?.worker.payslipConsent).toBeNull();
  });

  it("keeps the owner's payroll queries and mutations from an employee", async () => {
    expect(await errorCode(EMPLOYEE_A_USER, WORKERS)).toBe('FORBIDDEN');
    expect(await errorCode(EMPLOYEE_A_USER, WORKER, { id: WORKER_B })).toBe('FORBIDDEN');
    expect(await errorCode(EMPLOYEE_A_USER, PAYROLL_RUN, { month: FINALIZED_MONTH })).toBe(
      'FORBIDDEN',
    );
    expect(await errorCode(EMPLOYEE_A_USER, UPDATE_WORKER, { id: WORKER_A })).toBe('FORBIDDEN');
  });

  it("refuses an employee a colleague's payslip, before any form is rendered", async () => {
    expect(
      await errorCode(EMPLOYEE_A_USER, PAYROLL_FORM, { workerId: WORKER_B, year: 2026, month: 1 }),
    ).toBe('FORBIDDEN');
  });

  it('gives an employee their yearly forms once the deduction file number is set', async () => {
    // the year was paid outside payroll runs: Form 106 has only salary records to go by
    await withSuperuserClient(async client => {
      await client.query(
        `UPDATE ${qualifyTable('employees')}
         SET national_id = '000000018', birth_date = '1990-05-10', gender = 'female'
         WHERE business_id = $1`,
        [WORKER_A],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('employee_tax_profiles')}
           (owner_id, employee_id, tax_year, effective_from, marital_status, has_other_income)
         VALUES ($1, $2, 2025, '2025-01', 'SINGLE', true)`,
        [OWNER_ID, WORKER_A],
      );
      for (const month of ['2025-01', '2025-02']) {
        await client.query(
          `INSERT INTO ${qualifyTable('salaries')}
             (owner_id, employer, employee_id, month, direct_payment_amount, base_salary, tax_amount,
              pension_employee_amount, pension_employee_percentage)
           VALUES ($1, $1, $2, $3, 8000, 10000, 500, 600, 6)`,
          [OWNER_ID, WORKER_A, month],
        );
      }
    });
    const forms = ['FORM_101', 'FORM_106'].map(form => ({ workerId: WORKER_A, form, year: 2025 }));
    for (const variables of forms) {
      expect(await errorCode(EMPLOYEE_A_USER, YEAR_FORM, variables)).toBe(
        'PAYROLL_EMPLOYER_SETTINGS_MISSING',
      );
    }

    await withSuperuserClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('payroll_employer_settings')} (owner_id, deduction_file_number)
         VALUES ($1, '912345678')`,
        [OWNER_ID],
      ),
    );
    for (const variables of forms) {
      const { payrollForm } = await execute<{
        payrollForm: { encodedContent: string; warnings: string[] };
      }>(EMPLOYEE_A_USER, YEAR_FORM, variables);
      expect(Buffer.from(payrollForm.encodedContent, 'base64').subarray(0, 5).toString()).toBe(
        '%PDF-',
      );
      // nothing is recorded of the worker's other months of 2025
      expect(payrollForm.warnings).toEqual(
        variables.form === 'FORM_106'
          ? [
              'Form 106 for 2025 leaves out months with no recorded pay: 2025-03, 2025-04, 2025-05, 2025-06, 2025-07, 2025-08, 2025-09, 2025-10, 2025-11, 2025-12.',
            ]
          : [],
      );
    }
    // a year without a tax profile of its own has a Form 101 too, from the facts of 2025
    const { payrollForm: nextYear } = await execute<{ payrollForm: { encodedContent: string } }>(
      EMPLOYEE_A_USER,
      YEAR_FORM,
      { ...forms[0], year: 2026 },
    );
    expect(Buffer.from(nextYear.encodedContent, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
    // the worker started in 2025
    const { errors } = await executeRaw(EMPLOYEE_A_USER, YEAR_FORM, { ...forms[1], year: 2024 });
    expect(errors?.[0].message).toBe(
      'There is no Form 106 for 2024: no pay is recorded in that year.',
    );
    expect(await errorCode(EMPLOYEE_A_USER, YEAR_FORM, { ...forms[1], workerId: WORKER_B })).toBe(
      'FORBIDDEN',
    );
  });

  it('lets the accountant read workers but not change them', async () => {
    const data = await execute<{ workers: Array<{ id: string; notes: string | null }> }>(
      ACCOUNTANT_USER,
      WORKERS,
    );
    expect(data.workers.map(worker => worker.id).sort()).toEqual(
      [WORKER_A, WORKER_B, WORKER_C].sort(),
    );
    expect(data.workers.find(worker => worker.id === WORKER_A)?.notes).toBe(
      'owner note about Alpha',
    );
    expect(await errorCode(ACCOUNTANT_USER, UPDATE_WORKER, { id: WORKER_A })).toBe('FORBIDDEN');
  });

  it("keeps each business's workers to itself", async () => {
    const data = await execute<{ workers: Array<{ id: string }> }>(OTHER_OWNER_USER, WORKERS);
    expect(data.workers.map(worker => worker.id)).toEqual([OTHER_WORKER]);
    const other = await executeRaw<{ worker: { id: string } | null }>(OTHER_OWNER_USER, WORKER, {
      id: WORKER_A,
    });
    expect(other.data?.worker ?? null).toBeNull();
  });

  it('shows the owner the finalized run', async () => {
    const data = await execute<{ payrollRun: { status: string } | null }>(
      OWNER_USER,
      PAYROLL_RUN,
      { month: FINALIZED_MONTH },
    );
    expect(data.payrollRun?.status).toBe('FINALIZED');
  });
});
