import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PayslipResult } from '../modules/payroll/helpers/payroll-engine.js';
import { payrollBusiness, type Reader } from './helpers/payroll-business.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * A month's payroll is attached to the charge that paid it only after the earlier months of its tax
 * year: its year-to-date is calculated from them, and attaching it finalizes it. When a month was
 * finalized without an earlier one, the next month makes up for it once the earlier one is stored.
 *
 * Two made-up workers who started in June 2026. June and July are both paid, each with its own
 * income tax, and neither charge has salary records.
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
                throw new Error(`${String(key)} is stubbed in the payroll months test`);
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
  OWNER,
  ACCOUNTANT,
  ASSISTANT,
  EMPLOYEE,
  start,
  stop,
  execute,
  rows,
  setSalaries,
  payMonth,
  removePayments,
} = payrollBusiness('payroll-months-in-order');

const JUNE = '2026-06';
const JULY = '2026-07';
const AUGUST = '2026-08';
const JUNE_CHARGE = uuid('charge', 'june');
const JULY_CHARGE = uuid('charge', 'july');
const AUGUST_CHARGE = uuid('charge', 'august');
const UNKNOWN_CHARGE = uuid('charge', 'unknown');

const juneMissing = (what = JUNE) =>
  `The payroll of 2026-07 cannot be attached yet, because its year-to-date amounts count the earlier months of the year and there is no payslip or salary record of ${what}. Generate the ledgers of the salary charges oldest month first, or enter the missing salary records. If the missing month is already finalized, finalize the payroll run of 2026-07 by hand.`;
const notGenerated = (reason: string, chargeId = JULY_CHARGE) =>
  `Failed to generate ledger records for charge ID="${chargeId}"\nError: ${reason}`;
const NO_RECORDS = `No salary records found for charge ${JULY_CHARGE}`;

async function seedCharges(client: PoolClient) {
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type, user_description)
     VALUES ($1, $4, 'PAYROLL', 'Salaries of 06/2026'), ($2, $4, 'PAYROLL', 'Salaries of 07/2026'),
            ($3, $4, 'PAYROLL', 'Salaries of 08/2026')`,
    [JUNE_CHARGE, JULY_CHARGE, AUGUST_CHARGE, OWNER_ID],
  );
}

/** Both months as paid: no payroll, no salary records and no ledger. */
async function reset() {
  for (const table of ['salaries', 'payroll_runs', 'ledger_records']) {
    await rows(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
  }
}

/** The payroll runs, oldest month first, with what each payslip's year-to-date counts. */
const storedMonths = () =>
  rows(
    `SELECT run.month, run.status, run.charge_id,
            array_agg((payslip.ytd ->> 'payslips')::int ORDER BY payslip.gross) AS months_counted,
            array_agg((payslip.ytd ->> 'gross')::float8 ORDER BY payslip.gross) AS gross_so_far
     FROM ${qualifyTable('payroll_runs')} run
     JOIN ${qualifyTable('payslips')} payslip ON payslip.run_id = run.id
     WHERE run.owner_id = $1
     GROUP BY run.id ORDER BY run.month`,
    [OWNER_ID],
  );

const ledgerRecordsOf = async (chargeId: string) =>
  (await rows(`SELECT id FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [chargeId]))
    .length;

const finalized = (
  month: string,
  chargeId: string,
  monthsCounted: number,
  salaries: readonly [number, number],
) => ({
  month,
  status: 'FINALIZED',
  charge_id: chargeId,
  months_counted: [monthsCounted, monthsCounted],
  gross_so_far: salaries.map(salary => salary * monthsCounted),
});

type Regenerated =
  | { __typename: 'Ledger'; records: Array<{ chargeId: string }> }
  | { __typename: 'CommonError'; message: string };

async function regenerate(chargeIds: string[], reader: Reader = OWNER): Promise<Regenerated[]> {
  const { regenerateLedgerRecords } = await execute<{ regenerateLedgerRecords: Regenerated[] }>(
    reader,
    /* GraphQL */ `
      mutation {
        regenerateLedgerRecords(chargeIds: ${JSON.stringify(chargeIds)}) {
          __typename
          ... on Ledger { records { chargeId } }
          ... on CommonError { message }
        }
      }
    `,
  );
  return regenerateLedgerRecords;
}

const ledgerOf = (chargeId: string) => ({
  __typename: 'Ledger',
  records: expect.arrayContaining([{ chargeId }]),
});

type StoredLedger = {
  balance: { isBalanced: boolean };
  validate: { isValid: boolean; errors: string[] };
};

/** The stored ledger of a charge against a fresh generation of it, as its page shows it. */
async function readLedger(
  chargeId: string,
  { reader = OWNER, generateIfMissing = false } = {},
): Promise<StoredLedger> {
  const { charge } = await execute<{ charge: { ledger: StoredLedger } }>(
    reader,
    /* GraphQL */ `
      {
        charge(chargeId: "${chargeId}") {
          ledger(generateIfMissing: ${generateIfMissing}) {
            balance { isBalanced }
            validate { isValid errors }
          }
        }
      }
    `,
  );
  return charge.ledger;
}

/** The ledger with the salaries on it, stored as it is generated. */
const COMPLETE: StoredLedger = { balance: { isBalanced: true }, validate: { isValid: true, errors: [] } };

type CalculatedPayroll = {
  month: string;
  status: string;
  source: string;
  reason: string | null;
  reconciliation: { balanced: boolean } | null;
};

async function calculatedPayrollOf(
  chargeId: string,
  reader: Reader = OWNER,
): Promise<CalculatedPayroll> {
  const { charge } = await execute<{ charge: { calculatedPayroll: CalculatedPayroll } }>(
    reader,
    /* GraphQL */ `
      {
        charge(chargeId: "${chargeId}") {
          ... on SalaryCharge {
            calculatedPayroll { month status source reason reconciliation { balanced } }
          }
        }
      }
    `,
  );
  return charge.calculatedPayroll;
}

type EarlierMonth = { month: string; allWorkers: boolean; workers: Array<{ name: string }> };
type Preview = {
  missingMonths: EarlierMonth[];
  lateMonths: EarlierMonth[];
  payslips: Array<{ ytd: { months: number } }>;
};

/** What the payroll run page says of the earlier months, before a month is approved or finalized. */
async function previewOf(month: string, reader: Reader = OWNER): Promise<Preview> {
  const { payrollPreview } = await execute<{ payrollPreview: Preview }>(
    reader,
    /* GraphQL */ `
      {
        payrollPreview(month: "${month}") {
          missingMonths { month allWorkers workers { name } }
          lateMonths { month allWorkers workers { name } }
          payslips { ytd { months } }
        }
      }
    `,
  );
  return payrollPreview;
}

const ofEveryone = (month: string): EarlierMonth => ({
  month,
  allWorkers: true,
  workers: [{ name: 'Alpha Example' }, { name: 'Bravo Example' }],
});
const ofBravo = (month: string): EarlierMonth => ({
  month,
  allWorkers: false,
  workers: [{ name: 'Bravo Example' }],
});

/** A month's payroll run, calculated and approved by a person. */
const approveRun = (month: string) =>
  execute(
    OWNER,
    `mutation { createPayrollRun(month: "${month}") { id } approvePayrollRun(month: "${month}") { id } }`,
  );

/** The same, finalized onto the charge that paid it: nothing holds a person back. */
async function finalizeByHand(month: string, chargeId: string) {
  await approveRun(month);
  await execute(
    OWNER,
    `mutation { finalizePayrollRun(month: "${month}", chargeId: "${chargeId}") { id } }`,
  );
}

/** June's salaries entered by hand, as for a business that starts to use Accounter in July. */
async function enterJuneRecords(salaries: ReadonlyArray<[workerId: string, salary: number]>) {
  const { insertOrUpdateSalaryRecords } = await execute<{
    insertOrUpdateSalaryRecords: { __typename: string; message?: string };
  }>(
    OWNER,
    /* GraphQL */ `
      mutation {
        insertOrUpdateSalaryRecords(
          salaryRecords: [
            ${salaries
              .map(
                ([workerId, salary]) =>
                  `{ employeeId: "${workerId}", employer: "${OWNER_ID}", month: "${JUNE}", jobPercentage: 100, baseSalary: ${salary}, directPaymentAmount: ${salary} }`,
              )
              .join('\n')}
          ]
        ) {
          __typename
          ... on CommonError { message }
        }
      }
    `,
  );
  expect(insertOrUpdateSalaryRecords).toEqual({
    __typename: 'InsertSalaryRecordsSuccessfulResult',
  });
}

type Finding = {
  workerId: string;
  month: string;
  code: string;
  severity: string;
  message: string;
};

/** What the payroll audit finds in the payslips from June to a month. */
async function auditUntil(month: string): Promise<Finding[]> {
  const { payrollAudit } = await execute<{ payrollAudit: { findings: Finding[] } }>(
    ACCOUNTANT,
    `{ payrollAudit(fromMonth: "${JUNE}", toMonth: "${month}") { findings { workerId month code severity message } } }`,
  );
  return payrollAudit.findings;
}

const withoutRecordOfJune = (what: string) =>
  [WORKER_A, WORKER_B].map(workerId => ({
    workerId,
    month: JULY,
    code: 'YTD_MONTH_MISSING',
    message: `The finalized payslip of 2026-07 was calculated without any record of 2026-06, so its year-to-date amounts are incomplete. ${what}`,
  }));

beforeAll(() => start(seedCharges));
beforeEach(reset);
afterAll(stop);

/**
 * With income tax, July calculated without June comes to another net pay than what was paid. With
 * none, it comes to the same, and only its year-to-date is wrong.
 */
describe.each<{
  workers: string;
  salaries: readonly [number, number];
  matchesWithoutJune: boolean;
}>([
  { workers: 'who pay income tax', salaries: [15_000, 24_000], matchesWithoutJune: false },
  { workers: 'who pay no income tax', salaries: [5_000, 5_500], matchesWithoutJune: true },
])('June and July of workers $workers', ({ salaries, matchesWithoutJune }) => {
  const juneAttached = finalized(JUNE, JUNE_CHARGE, 1, salaries);
  const expectBothAttached = async () => {
    expect(await storedMonths()).toEqual([juneAttached, finalized(JULY, JULY_CHARGE, 2, salaries)]);
    expect(await readLedger(JUNE_CHARGE)).toEqual(COMPLETE);
    expect(await readLedger(JULY_CHARGE)).toEqual(COMPLETE);
  };

  beforeAll(async () => {
    await reset();
    await removePayments();
    await setSalaries(...salaries);
    const taxes = [
      await payMonth(JUNE, { chargeId: JUNE_CHARGE, paidOn: '2026-07-08', payIncomeTax: true }),
    ];
    // what July pays is calculated with June attached, as whoever ran the payroll did
    expect(await regenerate([JUNE_CHARGE])).toEqual([ledgerOf(JUNE_CHARGE)]);
    taxes.push(
      await payMonth(JULY, { chargeId: JULY_CHARGE, paidOn: '2026-08-09', payIncomeTax: true }),
    );
    expect(taxes.map(tax => tax > 0)).toEqual([!matchesWithoutJune, !matchesWithoutJune]);
  });

  it.each([
    ['oldest first', [JUNE_CHARGE, UNKNOWN_CHARGE, JULY_CHARGE]],
    ['newest first', [JULY_CHARGE, UNKNOWN_CHARGE, JUNE_CHARGE]],
  ])('are both attached by one request that names them %s', async (_, chargeIds) => {
    // each answer stands where its charge was asked for
    expect(await regenerate(chargeIds)).toEqual(
      chargeIds.map(chargeId =>
        chargeId === UNKNOWN_CHARGE
          ? { __typename: 'CommonError', message: expect.stringContaining('not found') }
          : ledgerOf(chargeId),
      ),
    );
    await expectBothAttached();
  });

  it('are both attached once by two requests at the same time', async () => {
    const answers = await Promise.all([
      regenerate([JUNE_CHARGE, JULY_CHARGE]),
      regenerate([JULY_CHARGE, JUNE_CHARGE]),
    ]);
    expect(answers.flat().map(answer => answer.__typename)).toEqual(Array(4).fill('Ledger'));
    await expectBothAttached();
  });

  it('are attached in order when July is regenerated alone first', async () => {
    const [answer] = await regenerate([JULY_CHARGE]);
    if (matchesWithoutJune) {
      expect(answer).toEqual({ __typename: 'CommonError', message: notGenerated(juneMissing()) });
      expect(await ledgerRecordsOf(JULY_CHARGE)).toBe(0);
    } else {
      // as with any payroll that pays something else: the ledger of the payments alone
      expect(answer).toEqual(ledgerOf(JULY_CHARGE));
    }
    expect((await readLedger(JULY_CHARGE)).validate.errors).toEqual(
      expect.arrayContaining([NO_RECORDS, juneMissing()]),
    );
    expect(await storedMonths()).toEqual([]);

    await regenerate([JUNE_CHARGE]);
    expect(await storedMonths()).toEqual([juneAttached]);
    await regenerate([JULY_CHARGE]);
    await expectBothAttached();
  });

  it('are attached in order when July is opened first', async () => {
    const open = (chargeId: string) => readLedger(chargeId, { generateIfMissing: true });

    expect((await open(JULY_CHARGE)).validate.errors).toEqual(
      expect.arrayContaining([NO_RECORDS, juneMissing()]),
    );
    expect(await storedMonths()).toEqual([]);

    expect(await open(JUNE_CHARGE)).toEqual(COMPLETE);
    expect(await storedMonths()).toEqual([juneAttached]);
    if (matchesWithoutJune) {
      expect(await open(JULY_CHARGE)).toEqual(COMPLETE);
    } else {
      // it has a ledger, of its payments alone, so opening it does not generate another
      await regenerate([JULY_CHARGE]);
    }
    await expectBothAttached();
  });

  it('say that June is missing on the charge of July', async () => {
    for (const reader of [OWNER, ACCOUNTANT, ASSISTANT]) {
      expect(await calculatedPayrollOf(JULY_CHARGE, reader)).toEqual({
        month: JULY,
        status: 'EARLIER_MONTH_MISSING',
        source: 'CALCULATED',
        reason: juneMissing(),
        reconciliation: { balanced: matchesWithoutJune },
      });
    }

    await regenerate([JUNE_CHARGE]);
    expect(await calculatedPayrollOf(JULY_CHARGE)).toMatchObject({ status: 'MATCHES', reason: null });
  });
});

describe('July without all of June', () => {
  const salaries = [5_000, 5_500] as const;

  beforeAll(async () => {
    await reset();
    await removePayments();
    await setSalaries(...salaries);
    // with no income tax, July pays the same whatever is known of June
    await payMonth(JULY, { chargeId: JULY_CHARGE, paidOn: '2026-08-09', payIncomeTax: true });
  });

  it('is attached to a business that entered June as salary records', async () => {
    await enterJuneRecords([
      [WORKER_A, 5_000],
      [WORKER_B, 5_500],
    ]);
    expect(await regenerate([JULY_CHARGE])).toEqual([ledgerOf(JULY_CHARGE)]);
    expect(await storedMonths()).toEqual([finalized(JULY, JULY_CHARGE, 2, salaries)]);
  });

  it('waits for the one worker whose June is missing, and names them', async () => {
    await enterJuneRecords([[WORKER_A, 5_000]]);
    expect(await regenerate([JULY_CHARGE])).toEqual([
      {
        __typename: 'CommonError',
        message: notGenerated(juneMissing('2026-06 (Bravo Example)')),
      },
    ]);
    expect(await storedMonths()).toEqual([]);
  });

  it('names nobody when June is missing for everyone who worked in it', async () => {
    const setStart = (date: string) =>
      rows(`UPDATE ${qualifyTable('employees')} SET start_work_date = $2 WHERE business_id = $1`, [
        WORKER_B,
        date,
      ]);
    await setStart('2026-07-01');
    try {
      expect((await calculatedPayrollOf(JULY_CHARGE)).reason).toBe(juneMissing());
    } finally {
      await setStart('2026-06-01');
    }
  });

  it('is refused to the accountant and the AI assistant for the same reason', async () => {
    for (const reader of [ACCOUNTANT, ASSISTANT]) {
      expect(await regenerate([JULY_CHARGE], reader)).toEqual([
        { __typename: 'CommonError', message: notGenerated(juneMissing()) },
      ]);
    }
    expect(await storedMonths()).toEqual([]);
  });

  it.each([false, true])(
    'tells nothing about the payroll to a member who may not read it (generateIfMissing: %s)',
    async generateIfMissing => {
      const { validate } = await readLedger(JULY_CHARGE, { reader: EMPLOYEE, generateIfMissing });
      expect(validate.errors).toContain(NO_RECORDS);
      expect(validate.errors.join('\n')).not.toContain(JUNE);
      expect(await ledgerRecordsOf(JULY_CHARGE)).toBe(0);
    },
  );

  it('is not attached from a run that was approved before June was entered', async () => {
    await approveRun(JULY);
    await enterJuneRecords([
      [WORKER_A, 5_000],
      [WORKER_B, 5_500],
    ]);
    const reason =
      'The approved payroll of 2026-07 cannot be attached, because it was calculated before an earlier month of the year was stored and its year-to-date amounts leave that month out. Calculate the payroll run again and approve it.';
    expect(await calculatedPayrollOf(JULY_CHARGE)).toEqual({
      month: JULY,
      status: 'EARLIER_MONTH_MISSING',
      source: 'APPROVED_RUN',
      reason,
      reconciliation: { balanced: true },
    });
    expect(await regenerate([JULY_CHARGE])).toEqual([
      { __typename: 'CommonError', message: notGenerated(reason) },
    ]);
    expect(await storedMonths()).toEqual([
      { ...finalized(JULY, JULY_CHARGE, 1, salaries), status: 'APPROVED', charge_id: null },
    ]);

    await approveRun(JULY);
    expect(await regenerate([JULY_CHARGE])).toEqual([ledgerOf(JULY_CHARGE)]);
    expect(await storedMonths()).toEqual([finalized(JULY, JULY_CHARGE, 2, salaries)]);
  });

  it('can be finalized by hand, and is found by the audit then', async () => {
    const incompleteMonths = async () =>
      (await auditUntil(JULY)).filter(({ code }) => code === 'YTD_MONTH_MISSING');

    await finalizeByHand(JULY, JULY_CHARGE);
    expect(await regenerate([JULY_CHARGE])).toEqual([ledgerOf(JULY_CHARGE)]);
    expect(await readLedger(JULY_CHARGE)).toEqual(COMPLETE);
    const found = withoutRecordOfJune(
      'The next payslip of the tax year makes up for it once the missing payroll is stored.',
    ).map(finding => ({ ...finding, severity: 'WARNING' }));
    expect(await incompleteMonths()).toEqual(expect.arrayContaining(found));
    expect(await incompleteMonths()).toHaveLength(2);

    // June stored afterwards does not change July's payslips
    await enterJuneRecords([
      [WORKER_A, 5_000],
      [WORKER_B, 5_500],
    ]);
    expect(await incompleteMonths()).toHaveLength(2);

    // the same months in order have nothing to find
    await reset();
    await enterJuneRecords([
      [WORKER_A, 5_000],
      [WORKER_B, 5_500],
    ]);
    await regenerate([JULY_CHARGE]);
    expect(await storedMonths()).toHaveLength(1);
    expect(await incompleteMonths()).toEqual([]);
  });

  describe('on the payroll run page', () => {
    const everyonesJune: Array<[string, number]> = [
      [WORKER_A, 5_000],
      [WORKER_B, 5_500],
    ];

    it('is said to leave June out, before the run is made and until it is finalized', async () => {
      const withoutJune = {
        missingMonths: [ofEveryone(JUNE)],
        lateMonths: [],
        payslips: [{ ytd: { months: 1 } }, { ytd: { months: 1 } }],
      };
      for (const reader of [OWNER, ACCOUNTANT, ASSISTANT]) {
        expect(await previewOf(JULY, reader)).toEqual(withoutJune);
      }
      await approveRun(JULY);
      for (const reader of [OWNER, ACCOUNTANT, ASSISTANT]) {
        expect(await previewOf(JULY, reader)).toEqual(withoutJune);
      }
    });

    it('names the worker whose June is missing when the other has it', async () => {
      await enterJuneRecords([[WORKER_A, 5_000]]);
      expect(await previewOf(JULY)).toMatchObject({
        missingMonths: [ofBravo(JUNE)],
        lateMonths: [],
      });
    });

    it('is complete with all of June, and starts the year in June', async () => {
      await enterJuneRecords(everyonesJune);
      for (const month of [JUNE, JULY]) {
        expect(await previewOf(month)).toMatchObject({ missingMonths: [], lateMonths: [] });
      }
    });

    it('counts a June entered late, which the approved run does not', async () => {
      const monthsOfRun = async () => {
        const { payrollRun } = await execute<{ payrollRun: Pick<Preview, 'payslips'> }>(
          ACCOUNTANT,
          `{ payrollRun(month: "${JULY}") { payslips { ytd { months } } } }`,
        );
        return payrollRun.payslips.map(({ ytd }) => ytd.months);
      };
      await approveRun(JULY);
      await enterJuneRecords(everyonesJune);
      // nothing was finalized without it, so there is nothing to make up for
      expect(await previewOf(JULY, ACCOUNTANT)).toEqual({
        missingMonths: [],
        lateMonths: [],
        payslips: [{ ytd: { months: 2 } }, { ytd: { months: 2 } }],
      });
      expect(await monthsOfRun()).toEqual([1, 1]);

      await approveRun(JULY);
      expect(await monthsOfRun()).toEqual([2, 2]);
    });

    it('says that August makes up for a June entered after July was finalized', async () => {
      await enterJuneRecords([[WORKER_A, 5_000]]);
      await finalizeByHand(JULY, JULY_CHARGE);
      expect(await previewOf(AUGUST)).toEqual({
        missingMonths: [ofBravo(JUNE)],
        lateMonths: [],
        payslips: [{ ytd: { months: 3 } }, { ytd: { months: 2 } }],
      });

      await enterJuneRecords([[WORKER_B, 5_500]]);
      for (const reader of [OWNER, ACCOUNTANT, ASSISTANT]) {
        expect(await previewOf(AUGUST, reader)).toEqual({
          missingMonths: [],
          lateMonths: [ofBravo(JUNE)],
          payslips: [{ ytd: { months: 3 } }, { ytd: { months: 3 } }],
        });
      }
      // installed copies of the payroll skill still ask for this one
      expect(
        await execute(
          OWNER,
          `{ payrollPreview(month: "${AUGUST}") { incompletePayslips { month } } }`,
        ),
      ).toEqual({ payrollPreview: { incompletePayslips: [] } });
    });
  });
});

/**
 * Alpha pays income tax. So does Bravo, whose employer deposits 2,600 a month to the pension: just
 * above the 2,582 that the law exempts, so 18 to 19 a month are taxed.
 */
describe('June stored after July was finalized', () => {
  const salaries = [15_000, 40_000] as const;
  const LATE_JUNE =
    "This payslip makes up for 2026-06, which a finalized payslip of a later month was calculated without. Its income tax and taxable benefits can differ from a regular month's.";

  /** The finalized payslips by month, Alpha's first. */
  async function payslipsByMonth() {
    const stored = await rows<{ month: string; result: PayslipResult }>(
      `SELECT run.month, payslip.result
       FROM ${qualifyTable('payroll_runs')} run
       JOIN ${qualifyTable('payslips')} payslip ON payslip.run_id = run.id
       WHERE run.owner_id = $1 ORDER BY run.month, payslip.gross`,
      [OWNER_ID],
    );
    return Map.groupBy(
      stored.map(row => row.result),
      payslip => payslip.month as string,
    );
  }
  type Payslips = Awaited<ReturnType<typeof payslipsByMonth>>;

  /** Of each month, an amount of Alpha's payslip and of Bravo's. */
  const amounts = (payslips: Payslips, amountOf: (payslip: PayslipResult) => number) =>
    Object.fromEntries([...payslips].map(([month, both]) => [month, both.map(amountOf)]));
  const incomeTax = (payslip: PayslipResult) => payslip.incomeTax;
  const taxedDeposit = (payslip: PayslipResult) => payslip.engine.imputed.employerPension;

  /** What the tax year of both workers comes to after August. */
  const yearSoFar = (payslips: Payslips) =>
    payslips.get(AUGUST)!.map(({ ytd }) => ({
      months: ytd.countedMonths,
      gross: ytd.gross,
      taxableIncome: ytd.taxableIncome,
      incomeTax: ytd.incomeTax,
      creditPoints: ytd.creditPointsApplied,
      taxedDeposit: Math.round(ytd.excess.employerPension.booked),
    }));

  let inTime: Payslips;

  beforeAll(async () => {
    await reset();
    await removePayments();
    await setSalaries(...salaries);
    await finalizeByHand(JUNE, JUNE_CHARGE);
    await finalizeByHand(JULY, JULY_CHARGE);
    await finalizeByHand(AUGUST, AUGUST_CHARGE);
    inTime = await payslipsByMonth();
    expect(amounts(inTime, incomeTax)).toEqual({
      [JUNE]: [1333, 9245],
      [JULY]: [1335, 9248],
      [AUGUST]: [1333, 9245],
    });
    expect(amounts(inTime, taxedDeposit)).toEqual({
      [JUNE]: [0, 18],
      [JULY]: [0, 19],
      [AUGUST]: [0, 18],
    });
  });
  /** July is paid as it is calculated without June, and finalized so. */
  beforeEach(async () => {
    await removePayments();
    await payMonth(JULY, { chargeId: JULY_CHARGE, paidOn: '2026-08-09', payIncomeTax: true });
    await finalizeByHand(JULY, JULY_CHARGE);
  });

  /** June's payments, and its payroll, which its charge attaches by itself. */
  async function storeJune() {
    await payMonth(JUNE, { chargeId: JUNE_CHARGE, paidOn: '2026-07-08', payIncomeTax: true });
    expect(await regenerate([JUNE_CHARGE])).toEqual([ledgerOf(JUNE_CHARGE)]);
  }
  const payAugust = () =>
    payMonth(AUGUST, { chargeId: AUGUST_CHARGE, paidOn: '2026-09-09', payIncomeTax: true });
  async function expectAugustAttached() {
    expect(await regenerate([AUGUST_CHARGE])).toEqual([ledgerOf(AUGUST_CHARGE)]);
    expect(await readLedger(AUGUST_CHARGE)).toEqual(COMPLETE);
    expect(await storedMonths()).toEqual([
      finalized(JUNE, JUNE_CHARGE, 1, salaries),
      finalized(JULY, JULY_CHARGE, 1, salaries),
      finalized(AUGUST, AUGUST_CHARGE, 3, salaries),
    ]);
  }

  it('is made up for by August, which is attached by itself', async () => {
    const july = (await payslipsByMonth()).get(JULY);
    await storeJune();
    await payAugust();
    await expectAugustAttached();

    const late = await payslipsByMonth();
    // finalized payslips do not change
    expect(late.get(JULY)).toEqual(july);
    // July has the tax brackets and credit points of two months for the income of one
    expect(amounts(late, incomeTax)).toEqual({
      [JUNE]: [1333, 9245],
      [JULY]: [135, 4888],
      [AUGUST]: [2533, 13_605],
    });
    expect(amounts(late, taxedDeposit)).toEqual({
      [JUNE]: [0, 18],
      [JULY]: [0, 0],
      [AUGUST]: [0, 37],
    });
    expect(yearSoFar(late)).toEqual(yearSoFar(inTime));
    expect(late.get(AUGUST)!.map(payslip => payslip.warnings)).toEqual([
      expect.arrayContaining([LATE_JUNE]),
      expect.arrayContaining([LATE_JUNE]),
    ]);

    // the audit still finds July, and nothing in August that it does not find in a year in order
    const findings = await auditUntil(AUGUST);
    expect(findings.filter(({ code }) => code === 'YTD_MONTH_MISSING')).toEqual(
      withoutRecordOfJune('The payslip of 2026-08 makes up for it.').map(finding => ({
        ...finding,
        severity: 'INFO',
      })),
    );
    expect(findings.filter(({ severity }) => severity !== 'INFO').map(({ month }) => month)).toEqual(
      expect.arrayContaining([JULY]),
    );
    expect(findings.filter(({ month }) => month === AUGUST)).toEqual([]);
  });

  it('is not in an August that was approved before, which is not attached then', async () => {
    await approveRun(AUGUST);
    await storeJune();
    await payAugust();
    expect(await calculatedPayrollOf(AUGUST_CHARGE)).toMatchObject({
      status: 'EARLIER_MONTH_MISSING',
      source: 'APPROVED_RUN',
      reason:
        'The approved payroll of 2026-08 cannot be attached, because it was calculated before an earlier month of the year was stored and its year-to-date amounts leave that month out. Calculate the payroll run again and approve it.',
    });

    await approveRun(AUGUST);
    await expectAugustAttached();
    expect(yearSoFar(await payslipsByMonth())).toEqual(yearSoFar(inTime));
  });

  it('changes nothing in August when June paid nothing', async () => {
    const august = async () => {
      const { payrollPreview } = await execute<{ payrollPreview: Record<string, unknown> }>(
        OWNER,
        /* GraphQL */ `
          {
            payrollPreview(month: "${AUGUST}") {
              missingMonths { month }
              lateMonths { month }
              payslips {
                worker { id } gross taxableIncome incomeTax creditPoints netToPay employerCost
                nationalInsuranceEmployee nationalInsuranceEmployer healthInsurance warnings
              }
            }
          }
        `,
      );
      return payrollPreview;
    };
    const { payslips } = await august();
    await enterJuneRecords([
      [WORKER_A, 0],
      [WORKER_B, 0],
    ]);
    expect(await august()).toEqual({ missingMonths: [], lateMonths: [], payslips });
  });
});
