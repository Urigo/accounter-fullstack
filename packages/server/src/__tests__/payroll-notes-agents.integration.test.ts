import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { payrollBusiness } from './helpers/payroll-business.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The notes and comments in payroll records are written by the owner, the accountant and the
 * employees, and an AI agent would read them as if they were instructions. They are closed to
 * agents wherever the records come back, not only on the queries that are closed as a whole.
 *
 * Three made-up workers in the payroll of August 2026: Alpha, whose July was finalized before June
 * was stored; Bravo, whose June is missing; and Charlie, who has no employment terms.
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
                throw new Error(`${String(key)} is stubbed in the payroll notes test`);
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
  OWNER,
  ASSISTANT,
  start,
  stop,
  request,
  execute,
  rows,
  setSalaries,
} = payrollBusiness('payroll-notes-agents');

const TRAINING_FUND = uuid('business', 'training-fund');
const JULY_CHARGE = uuid('charge', 'july');

const ON_ALPHA = 'Note on the worker Alpha';
const ON_BRAVO = 'Note on the worker Bravo';
const ON_CHARLIE = 'Note on the worker Charlie';
const ON_TERMS = 'Note on the terms';
const ON_PENSION = 'Note on the pension account';
const ON_TRAINING_FUND = 'Note on the training fund account';
const ON_TAX_PROFILE = 'Note on the tax profile';
const ON_CERTIFICATE = 'Note on the tax coordination certificate';
const OF_EMPLOYEE = 'Note of the employee on the month';
const OF_OWNER = 'Note of the owner on the month';
const ON_LEAVE = 'Note on the leave balance';
const COMMENT = 'Comment on the payroll of July';

async function seedMore(client: PoolClient) {
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type, user_description)
     VALUES ($1, $2, 'PAYROLL', 'Salaries of 07/2026')`,
    [JULY_CHARGE, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, 'Example Training Fund', 'business', $2)`,
    [TRAINING_FUND, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
    [TRAINING_FUND, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('pension_funds')} (id, name, type, owner_id)
     VALUES ($1, 'Example Training Fund', 'training_fund', $2)`,
    [TRAINING_FUND, OWNER_ID],
  );
}

/** The facts of Alpha as the owner enters them, a note with each. */
const WITH_NOTES = {
  terms: `addEmployeeTerms(
    workerId: "${WORKER_A}"
    input: { effectiveFrom: "2026-06", baseSalary: 15000, notes: "${ON_TERMS}" }
  )`,
  pension: `addEmployeeFundAccount(
    workerId: "${WORKER_A}"
    input: {
      kind: PENSION, fundId: "${PENSION_FUND}", effectiveFrom: "2026-06"
      employeeRate: 6, employerRate: 6.5, severanceRate: 8.33, section14: true
      notes: "${ON_PENSION}"
    }
  )`,
  trainingFund: `addEmployeeFundAccount(
    workerId: "${WORKER_A}"
    input: {
      kind: TRAINING_FUND, fundId: "${TRAINING_FUND}", effectiveFrom: "2026-06"
      employeeRate: 2.5, employerRate: 7.5
      notes: "${ON_TRAINING_FUND}"
    }
  )`,
  taxProfile: `addEmployeeTaxProfile(
    workerId: "${WORKER_A}"
    input: {
      taxYear: 2026, maritalStatus: SINGLE
      coordinationCertificates: [
        { validFrom: "2026-01-01", validTo: "2026-12-31", taxRate: 20, notes: "${ON_CERTIFICATE}" }
      ]
      notes: "${ON_TAX_PROFILE}"
    }
  )`,
};

beforeAll(async () => {
  await start(seedMore);
  await setSalaries(15_000, 24_000);
  await execute(
    OWNER,
    /* GraphQL */ `
      mutation {
        alpha: updateWorker(id: "${WORKER_A}", input: { notes: "${ON_ALPHA}" }) { id }
        bravo: updateWorker(id: "${WORKER_B}", input: { notes: "${ON_BRAVO}" }) { id }
        charlie: createWorker(
          input: {
            name: "Charlie Example"
            employmentType: ISRAELI_EMPLOYEE
            startDate: "2026-08-01"
            notes: "${ON_CHARLIE}"
          }
        ) { id }
        terms: ${WITH_NOTES.terms} { id }
        pension: ${WITH_NOTES.pension} { id }
        trainingFund: ${WITH_NOTES.trainingFund} { id }
        taxProfile: ${WITH_NOTES.taxProfile} { id }
        setEmployeeLeaveBalance(
          input: { employeeId: "${WORKER_A}", asOfMonth: "2026-05", vacationDays: 4, note: "${ON_LEAVE}" }
        ) { id }
      }
    `,
  );
  // As if Alpha submitted the days of a month that the owner had entered something for.
  await rows(
    `INSERT INTO ${qualifyTable('payroll_month_inputs')}
       (owner_id, employee_id, month, status, vacation_days, sick_days, reserve_days, employee_note,
        owner_note, submitted_at)
     VALUES ($1, $2, '2026-08', 'SUBMITTED', 2, 0, 0, $3, $4, now())`,
    [OWNER_ID, WORKER_A, OF_EMPLOYEE, OF_OWNER],
  );
  await execute(
    OWNER,
    /* GraphQL */ `
      mutation {
        createPayrollRun(month: "2026-07") { id }
        commentOnPayrollRun(month: "2026-07", text: "${COMMENT}") { id }
        approvePayrollRun(month: "2026-07") { id }
        finalizePayrollRun(month: "2026-07", chargeId: "${JULY_CHARGE}") { id }
        insertOrUpdateSalaryRecords(
          salaryRecords: [
            {
              employeeId: "${WORKER_A}", employer: "${OWNER_ID}", month: "2026-06"
              jobPercentage: 100, baseSalary: 15000, directPaymentAmount: 15000
            }
          ]
        ) { __typename }
      }
    `,
  );
});
afterAll(stop);

/** `charge(…) > payrollRun > id` as a selection. */
const selectionOf = (path: string) =>
  path.split(' > ').reduceRight((inner, field) => `${field} { ${inner} }`);

/** The whole answer to an agent: nothing ran, and the only text is the refusal. */
const refusedFor = (...coordinates: string[]) => ({
  errors: coordinates.map(coordinate => ({
    message: `${coordinate} is not available to agents. Nothing was run: leave the field out and send the operation again. If the task needs it, say so with submitAgentFeedback and ask the user to do this step in Accounter.`,
    extensions: { code: 'AGENT_FORBIDDEN', coordinate },
  })),
});

const PREVIEW = 'payrollPreview(month: "2026-08")';
const ALPHA = `${PREVIEW} > payslips > worker`;
const PENSIONS = 'pensionOverview(year: 2026) > workers';
const PAYROLL_OF_CHARGE = '... on SalaryCharge > payrollRun > comments > text';

describe('a query that leads to a note', () => {
  it.each([
    // everyone whom the payroll of a month names
    [`${PREVIEW} > payslips > worker > notes`, 'Worker.notes', ON_ALPHA],
    [`${PREVIEW} > skippedWorkers > worker > notes`, 'Worker.notes', ON_CHARLIE],
    [`${PREVIEW} > missingMonths > workers > notes`, 'Worker.notes', ON_BRAVO],
    [`${PREVIEW} > lateMonths > workers > notes`, 'Worker.notes', ON_ALPHA],
    [`${PREVIEW} > unreportedWorkers > notes`, 'Worker.notes', ON_BRAVO],
    [`${PREVIEW} > previousMonthDiff > worker > notes`, 'Worker.notes', ON_ALPHA],
    [`${PREVIEW} > unapprovedInputs > worker > notes`, 'Worker.notes', ON_ALPHA],
    ['payrollAudit(fromMonth: "2026-07", toMonth: "2026-07") > findings > worker > notes', 'Worker.notes', ON_BRAVO],
    [`${PENSIONS} > worker > notes`, 'Worker.notes', ON_ALPHA],
    // what is recorded about them
    [`${PREVIEW} > unapprovedInputs > employeeNote`, 'PayrollMonthInputs.employeeNote', OF_EMPLOYEE],
    [`${PREVIEW} > unapprovedInputs > ownerNote`, 'PayrollMonthInputs.ownerNote', OF_OWNER],
    [`${ALPHA} > monthInputs > employeeNote`, 'PayrollMonthInputs.employeeNote', OF_EMPLOYEE],
    [`${ALPHA} > monthInputs > ownerNote`, 'PayrollMonthInputs.ownerNote', OF_OWNER],
    [`${ALPHA} > terms(month: "2026-08") > notes`, 'EmployeeTerms.notes', ON_TERMS],
    [`${ALPHA} > termsHistory > notes`, 'EmployeeTerms.notes', ON_TERMS],
    [`${ALPHA} > fundAccounts(month: "2026-08") > notes`, 'EmployeeFundAccount.notes', ON_PENSION],
    [`${ALPHA} > fundAccountsHistory > notes`, 'EmployeeFundAccount.notes', ON_TRAINING_FUND],
    [`${PENSIONS} > pensionAccount > notes`, 'EmployeeFundAccount.notes', ON_PENSION],
    [`${PENSIONS} > trainingFundAccount > notes`, 'EmployeeFundAccount.notes', ON_TRAINING_FUND],
    [`${ALPHA} > taxProfile(month: "2026-08") > notes`, 'EmployeeTaxProfile.notes', ON_TAX_PROFILE],
    [`${ALPHA} > taxProfiles > notes`, 'EmployeeTaxProfile.notes', ON_TAX_PROFILE],
    [`${ALPHA} > taxProfiles > coordinationCertificates > notes`, 'TaxCoordinationCertificate.notes', ON_CERTIFICATE],
    [`employeeLeaveBalances(employeeId: "${WORKER_A}") > note`, 'EmployeeLeaveBalance.note', ON_LEAVE],
    // the payroll run that a salary charge paid
    [`charge(chargeId: "${JULY_CHARGE}") > ${PAYROLL_OF_CHARGE}`, 'PayrollRun.comments', COMMENT],
    [`payrollMonthSalaryCharges(month: "2026-07") > ${PAYROLL_OF_CHARGE}`, 'PayrollRun.comments', COMMENT],
  ])('%s', async (path, coordinate, text) => {
    const query = `{ ${selectionOf(path)} }`;

    expect(JSON.stringify(await execute(OWNER, query))).toContain(text);
    expect(await request(ASSISTANT, query)).toEqual(refusedFor(coordinate));
  });
});

/** What the mutations below could change. */
const storedFacts = async () =>
  Object.fromEntries(
    await Promise.all(
      [
        'employees',
        'employee_terms',
        'employee_fund_accounts',
        'employee_tax_profiles',
        'employee_leave_balances',
        'charges',
      ].map(async table => [
        table,
        await rows(`SELECT * FROM ${qualifyTable(table)} WHERE owner_id = $1 ORDER BY 1, 2`, [
          OWNER_ID,
        ]),
      ]),
    ),
  );

describe('a mutation that would return a note', () => {
  const mutations: Array<[name: string, coordinate: string, call: string, returned: string]> = [
    [
      'createWorker',
      'Worker.notes',
      'createWorker(input: { name: "Delta Example", employmentType: ISRAELI_EMPLOYEE, startDate: "2026-09-01", notes: "Note on the worker Delta" })',
      '{ notes }',
    ],
    [
      'updateWorker',
      'Worker.notes',
      `updateWorker(id: "${WORKER_A}", input: { phone: "0500000000" })`,
      '{ notes }',
    ],
    ['addEmployeeTerms', 'EmployeeTerms.notes', WITH_NOTES.terms, '{ notes }'],
    ['addEmployeeFundAccount', 'EmployeeFundAccount.notes', WITH_NOTES.pension, '{ notes }'],
    ['addEmployeeTaxProfile', 'EmployeeTaxProfile.notes', WITH_NOTES.taxProfile, '{ notes }'],
    [
      'addEmployeeTaxProfile, of its certificates',
      'TaxCoordinationCertificate.notes',
      WITH_NOTES.taxProfile,
      '{ coordinationCertificates { notes } }',
    ],
    [
      'setEmployeeLeaveBalance',
      'EmployeeLeaveBalance.note',
      `setEmployeeLeaveBalance(input: { employeeId: "${WORKER_A}", asOfMonth: "2026-05", vacationDays: 9 })`,
      '{ note }',
    ],
    [
      'updateCharge, of the payroll it paid',
      'PayrollRun.comments',
      `updateCharge(chargeId: "${JULY_CHARGE}", fields: { userDescription: "Salaries of July" })`,
      `{ ... on UpdateChargeSuccessfulResult { charge { ${selectionOf(PAYROLL_OF_CHARGE)} } } }`,
    ],
  ];

  it.each(mutations)('%s', async (_, coordinate, call, returned) => {
    // A dry run returns what the change would, and leaves the records as they are.
    const asPerson = await execute(OWNER, `mutation @dryRun { ${call} ${returned} }`);
    expect(JSON.stringify(asPerson)).toMatch(/Note on|Comment on/);

    const before = await storedFacts();
    expect(await request(ASSISTANT, `mutation { ${call} ${returned} }`)).toEqual(
      refusedFor(coordinate),
    );
    expect(await storedFacts()).toEqual(before);
  });

  it.each(mutations)('%s: runs for an agent that does not ask for it', async (_, __, call) => {
    const { data, errors } = await request<Record<string, unknown>>(
      ASSISTANT,
      `mutation @dryRun { result: ${call} { __typename } }`,
    );

    expect(errors).toBeUndefined();
    expect(data?.result).toEqual({ __typename: expect.not.stringContaining('Error') });
  });
});

describe('a version that replaces the one of the same month', () => {
  it.each<[name: string, stored: string, version: (notes: string) => string]>([
    [
      'addEmployeeTerms',
      ON_TERMS,
      notes => `addEmployeeTerms(
        workerId: "${WORKER_A}"
        input: { effectiveFrom: "2026-06", baseSalary: 16000 ${notes} }
      )`,
    ],
    [
      'addEmployeeFundAccount',
      ON_PENSION,
      notes => `addEmployeeFundAccount(
        workerId: "${WORKER_A}"
        input: {
          kind: PENSION, fundId: "${PENSION_FUND}", effectiveFrom: "2026-06"
          employeeRate: 7, employerRate: 7.5 ${notes}
        }
      )`,
    ],
    [
      'addEmployeeTaxProfile',
      ON_TAX_PROFILE,
      notes => `addEmployeeTaxProfile(
        workerId: "${WORKER_A}"
        input: { taxYear: 2026, maritalStatus: MARRIED ${notes} }
      )`,
    ],
  ])('%s keeps the note that it does not mention', async (_, stored, version) => {
    const noteAfter = async (notes: string) => {
      const { result } = await execute<{ result: { notes: string | null } }>(
        OWNER,
        `mutation @dryRun { result: ${version(notes)} { notes } }`,
      );
      return result.notes;
    };

    expect(await noteAfter('')).toBe(stored);
    expect(await noteAfter('notes: "Another note"')).toBe('Another note');
    expect(await noteAfter('notes: null')).toBeNull();
    expect(await noteAfter('notes: ""')).toBeNull();
  });

  it('keeps the note of a tax coordination certificate that is still in it', async () => {
    const certificatesAfter = async (...certificates: string[]) => {
      const { result } = await execute<{
        result: { coordinationCertificates: Array<{ taxRate: number; notes: string | null }> };
      }>(
        OWNER,
        `mutation @dryRun {
          result: addEmployeeTaxProfile(
            workerId: "${WORKER_A}"
            input: { taxYear: 2026, coordinationCertificates: [${certificates.join(' ')}] }
          ) { coordinationCertificates { taxRate notes } }
        }`,
      );
      return result.coordinationCertificates;
    };
    const wholeYear = 'validFrom: "2026-01-01", validTo: "2026-12-31"';

    expect(
      await certificatesAfter(
        `{ ${wholeYear}, taxRate: 25 }`,
        '{ validFrom: "2026-07-01", validTo: "2026-12-31", taxRate: 30 }',
        `{ ${wholeYear}, taxRate: 35, reference: "12-34" }`,
      ),
    ).toEqual([
      { taxRate: 25, notes: ON_CERTIFICATE },
      { taxRate: 30, notes: null },
      { taxRate: 35, notes: null },
    ]);
    expect(await certificatesAfter(`{ ${wholeYear}, taxRate: 25, notes: null }`)).toEqual([
      { taxRate: 25, notes: null },
    ]);
  });

  it('keeps what a person wrote when an agent, who may not read it, makes the change', async () => {
    const termsOfBravo = (input: string) => `mutation {
      addEmployeeTerms(
        workerId: "${WORKER_B}"
        input: { effectiveFrom: "2026-09", ${input} }
      ) { baseSalary }
    }`;
    await execute(OWNER, termsOfBravo(`baseSalary: 25000, notes: "${ON_TERMS}"`));

    expect(await execute(ASSISTANT, termsOfBravo('baseSalary: 26000'))).toEqual({
      addEmployeeTerms: { baseSalary: 26_000 },
    });
    expect(
      await rows(
        `SELECT base_salary::float8 AS salary, notes FROM ${qualifyTable('employee_terms')}
         WHERE employee_id = $1 AND effective_from = '2026-09'`,
        [WORKER_B],
      ),
    ).toEqual([{ salary: 26_000, notes: ON_TERMS }]);
  });
});

describe('the rest of the payroll of a month', () => {
  const NAMES_DATES_AND_AMOUNTS = /* GraphQL */ `
    {
      ${PREVIEW} {
        month
        payslips {
          worker {
            name startDate nationalId
            terms(month: "2026-08") { effectiveFrom baseSalary jobPercentage }
            fundAccounts(month: "2026-08") { kind employeeRate employerRate }
            taxProfile(month: "2026-08") {
              taxYear maritalStatus coordinationCertificates { validFrom validTo taxRate }
            }
          }
          gross net incomeTax netToPay warnings
          earnings { label amount }
        }
        skippedWorkers { worker { name } reason }
        missingMonths { month allWorkers workers { name } }
        lateMonths { month allWorkers workers { name } }
        unreportedWorkers { name }
        unapprovedInputs { worker { name } status vacationDays submittedAt }
        previousMonthDiff { worker { name } gross previousGross }
        totals { workerCount gross net }
      }
    }
  `;

  it('is the same for an agent as for the person it works for', async () => {
    const { payrollPreview } = await execute<{ payrollPreview: Record<string, unknown> }>(
      ASSISTANT,
      NAMES_DATES_AND_AMOUNTS,
    );

    expect({ payrollPreview }).toEqual(await execute(OWNER, NAMES_DATES_AND_AMOUNTS));
    const alpha = { name: 'Alpha Example' };
    const bravo = { name: 'Bravo Example' };
    expect(payrollPreview).toMatchObject({
      month: '2026-08',
      payslips: expect.arrayContaining([
        expect.objectContaining({ worker: expect.objectContaining(alpha), gross: 15_000 }),
        expect.objectContaining({ worker: expect.objectContaining(bravo), gross: 24_000 }),
      ]),
      skippedWorkers: [{ worker: { name: 'Charlie Example' } }],
      missingMonths: [{ month: '2026-06', workers: [bravo] }],
      lateMonths: [{ month: '2026-06', workers: [alpha] }],
      unreportedWorkers: [bravo],
      unapprovedInputs: [{ worker: alpha, vacationDays: 2 }],
      totals: { workerCount: 2, gross: 39_000 },
    });
  });

  it('says what an agent may not read, once for each field', async () => {
    const { data, errors } = await request(
      ASSISTANT,
      /* GraphQL */ `
        {
          ${PREVIEW} {
            payslips { worker { ...Facts terms { notes } } }
            skippedWorkers { worker { ...Facts } }
          }
        }
        fragment Facts on Worker { name notes }
      `,
    );

    expect({ data, errors }).toEqual(refusedFor('Worker.notes', 'EmployeeTerms.notes'));
  });
});

describe('the queries that are closed as a whole', () => {
  it.each([
    'worker(id: "00000000-0000-0000-0000-000000000000") { id }',
    'workers { id }',
    'payrollRun(month: "2026-07") { id }',
    'payrollRuns { id }',
    'myPayroll { worker { id } }',
  ])('%s', async query => {
    const { data, errors } = await request(ASSISTANT, `{ ${query} }`);

    expect(data).toBeUndefined();
    expect(errors).toEqual([
      {
        message: expect.stringMatching(/^Query\.\w+ is not available to agents\. If the task/),
        extensions: { code: 'AGENT_FORBIDDEN', coordinate: `Query.${query.match(/^\w+/)![0]}` },
      },
    ]);
  });
});
