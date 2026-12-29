import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { payrollBusiness, type Reader } from './helpers/payroll-business.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * A month's payroll is attached to the charge that paid it only after the earlier months of its tax
 * year: its year-to-date is calculated from them, and attaching it finalizes it.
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

async function calculatedPayrollOfJuly(reader: Reader = OWNER): Promise<CalculatedPayroll> {
  const { charge } = await execute<{ charge: { calculatedPayroll: CalculatedPayroll } }>(
    reader,
    /* GraphQL */ `
      {
        charge(chargeId: "${JULY_CHARGE}") {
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
  incompletePayslips: EarlierMonth[];
  payslips: Array<{ ytd: { months: number } }>;
};

/** What the payroll run page warns with, before a month is approved or finalized. */
async function previewOf(month: string, reader: Reader = OWNER): Promise<Preview> {
  const { payrollPreview } = await execute<{ payrollPreview: Preview }>(
    reader,
    /* GraphQL */ `
      {
        payrollPreview(month: "${month}") {
          missingMonths { month allWorkers workers { name } }
          incompletePayslips { month allWorkers workers { name } }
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
      expect(await calculatedPayrollOfJuly(reader)).toEqual({
        month: JULY,
        status: 'EARLIER_MONTH_MISSING',
        source: 'CALCULATED',
        reason: juneMissing(),
        reconciliation: { balanced: matchesWithoutJune },
      });
    }

    await regenerate([JUNE_CHARGE]);
    expect(await calculatedPayrollOfJuly()).toMatchObject({ status: 'MATCHES', reason: null });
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
      expect((await calculatedPayrollOfJuly()).reason).toBe(juneMissing());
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
    expect(await calculatedPayrollOfJuly()).toEqual({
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
    type Finding = { workerId: string; month: string; severity: string; message: string };
    const incompleteMonths = async () => {
      const { payrollAudit } = await execute<{
        payrollAudit: { findings: Array<Finding & { code: string }> };
      }>(
        ACCOUNTANT,
        `{ payrollAudit(fromMonth: "${JUNE}", toMonth: "${JULY}") { findings { workerId month code severity message } } }`,
      );
      return payrollAudit.findings.filter(({ code }) => code === 'YTD_MONTH_MISSING');
    };

    await finalizeByHand(JULY, JULY_CHARGE);
    expect(await regenerate([JULY_CHARGE])).toEqual([ledgerOf(JULY_CHARGE)]);
    expect(await readLedger(JULY_CHARGE)).toEqual(COMPLETE);
    const found = [WORKER_A, WORKER_B].map(workerId => ({
      workerId,
      month: JULY,
      code: 'YTD_MONTH_MISSING',
      severity: 'WARNING',
      message:
        'The year-to-date amounts of the finalized payslip of 2026-07 count 1 of the 2 months of employment in the tax year until then. An earlier month was missing when it was finalized, and later payslips continue from these amounts.',
    }));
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

  it('holds back the months after it, which continue from its amounts', async () => {
    const monthsCounted = async () =>
      (await storedMonths()).map(({ month, months_counted }) => [month, months_counted]);

    // July is finalized with June of one worker, and June of the other is entered too late
    await enterJuneRecords([[WORKER_A, 5_000]]);
    await finalizeByHand(JULY, JULY_CHARGE);
    await enterJuneRecords([[WORKER_B, 5_500]]);
    await payMonth(AUGUST, { chargeId: AUGUST_CHARGE, paidOn: '2026-09-09', payIncomeTax: true });

    expect(await regenerate([AUGUST_CHARGE])).toEqual([
      {
        __typename: 'CommonError',
        message: notGenerated(
          'The payroll of 2026-08 cannot be attached, because its year-to-date amounts continue from the finalized payslips of 2026-07 (Bravo Example), which leave out an earlier month of the year. Check the amounts and finalize the payroll run of 2026-08 by hand.',
          AUGUST_CHARGE,
        ),
      },
    ]);
    expect(await monthsCounted()).toEqual([[JULY, [2, 1]]]);

    await finalizeByHand(AUGUST, AUGUST_CHARGE);
    expect(await regenerate([AUGUST_CHARGE])).toEqual([ledgerOf(AUGUST_CHARGE)]);
    expect(await monthsCounted()).toEqual([
      [JULY, [2, 1]],
      [AUGUST, [3, 2]],
    ]);
  });

  describe('on the payroll run page', () => {
    const everyonesJune: Array<[string, number]> = [
      [WORKER_A, 5_000],
      [WORKER_B, 5_500],
    ];

    it('is said to leave June out, before the run is made and until it is finalized', async () => {
      const withoutJune = {
        missingMonths: [ofEveryone(JUNE)],
        incompletePayslips: [],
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
        incompletePayslips: [],
      });
    });

    it('is complete with all of June, and starts the year in June', async () => {
      await enterJuneRecords(everyonesJune);
      for (const month of [JUNE, JULY]) {
        expect(await previewOf(month)).toMatchObject({ missingMonths: [], incompletePayslips: [] });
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
      expect(await previewOf(JULY, ACCOUNTANT)).toEqual({
        missingMonths: [],
        incompletePayslips: [],
        payslips: [{ ytd: { months: 2 } }, { ytd: { months: 2 } }],
      });
      expect(await monthsOfRun()).toEqual([1, 1]);

      await approveRun(JULY);
      expect(await monthsOfRun()).toEqual([2, 2]);
    });

    it('goes on from payslips of July that leave June out, whether June is entered or not', async () => {
      await enterJuneRecords([[WORKER_A, 5_000]]);
      await finalizeByHand(JULY, JULY_CHARGE);
      expect(await previewOf(AUGUST)).toEqual({
        missingMonths: [ofBravo(JUNE)],
        incompletePayslips: [ofBravo(JULY)],
        payslips: [{ ytd: { months: 3 } }, { ytd: { months: 2 } }],
      });

      await enterJuneRecords([[WORKER_B, 5_500]]);
      expect(await previewOf(AUGUST)).toEqual({
        missingMonths: [],
        incompletePayslips: [ofBravo(JULY)],
        payslips: [{ ytd: { months: 3 } }, { ytd: { months: 2 } }],
      });
    });
  });
});
