import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { validIsraeliId } from '../modules/payroll/helpers/__tests__/payroll-fixtures.js';
import { payrollBusiness, type Reader } from './helpers/payroll-business.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The uniform pension file (Hebrew: ממשק אחיד) of a month, from the numbers of the fund to the
 * transfer that paid it. The file names the fund by its approval number and its managing company,
 * and states the date and the bank reference of the transfer: those of the salary charge, unless
 * the owner enters others.
 *
 * June's payroll of two workers, made up, in a business of this suite's own that transfers money at
 * its bank (it has no MASAV codes).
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
                throw new Error(`${String(key)} is stubbed in the payroll pension files test`);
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
  ACCOUNTANT,
  ASSISTANT,
  start,
  stop,
  request,
  execute,
  setSalaries,
  payMonth,
} = payrollBusiness('payroll-pension-files');

const SALARY_CHARGE = uuid('charge', 'salaries');
const MONTH = '2026-06';
const PAID_ON = '2026-07-08';
const COMPANY_NUMBER = validIsraeliId('51555555');
const FUND_COMPANY_NUMBER = validIsraeliId('51000001');

beforeAll(async () => {
  await start(async client => {
    await client.query(`UPDATE ${qualifyTable('businesses')} SET vat_number = $2 WHERE id = $1`, [
      OWNER_ID,
      COMPANY_NUMBER,
    ]);
    for (const [id, nationalId, email] of [
      [WORKER_A, validIsraeliId('12345678'), 'alpha@example.com'],
      [WORKER_B, validIsraeliId('23456789'), 'bravo@example.com'],
    ]) {
      await client.query(
        `UPDATE ${qualifyTable('employees')}
         SET national_id = $2, email = $3, phone_number = '0521111111' WHERE business_id = $1`,
        [id, nationalId, email],
      );
    }
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type) VALUES ($1, $2, 'PAYROLL')`,
      [SALARY_CHARGE, OWNER_ID],
    );
  });
  await setSalaries(15_000, 12_000);
  await execute(
    OWNER,
    /* GraphQL */ `
      mutation {
        updatePayrollEmployerSettings(
          input: {
            deductionFileNumber: "912345678"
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
        }
        createPayrollRun(month: "${MONTH}") {
          id
        }
        approvePayrollRun(month: "${MONTH}") {
          id
        }
      }
    `,
  );
});

afterAll(stop);

type RunFiles = {
  files: Array<{ kind: string; fundId: string | null; fileName: string; encodedContent: string }>;
  skipped: Array<{ kind: string; fundId: string | null; reason: string }>;
};

async function generateFiles(transfer = ''): Promise<RunFiles> {
  const { generatePayrollRunFiles } = await execute<{ generatePayrollRunFiles: RunFiles }>(
    OWNER,
    /* GraphQL */ `
      mutation {
        generatePayrollRunFiles(month: "${MONTH}" ${transfer}) {
          files { kind fundId fileName encodedContent }
          skipped { kind fundId reason }
        }
      }
    `,
  );
  return generatePayrollRunFiles;
}

/** The values of an element in the pension file, in order. */
function pensionFileValues({ files }: RunFiles): (element: string) => string[] {
  const file = files.find(({ kind }) => kind === 'PENSION_UNIFORM_FILE');
  expect(file).toMatchObject({ fundId: PENSION_FUND });
  const xml = Buffer.from(file!.encodedContent, 'base64').toString('utf8');
  return element =>
    [...xml.matchAll(new RegExp(`<${element}>([^<]*)</`, 'g'))].map(([, value]) => value);
}

/** What the pension file says of the fund and of the transfer that paid it. */
function pensionFileOf(files: RunFiles) {
  const valuesOf = pensionFileValues(files);
  return {
    fund: valuesOf('KOD-MEZAHE-KUPA-H-P')[0],
    paidBy: valuesOf('KOD-EMTZAI-TASHLUM')[0],
    paidOn: valuesOf('TAARICH-ERECH-HAFKADA-LEKUPA')[0],
    reference: valuesOf('MISPAR-ASMACHTA-LEAHAVARAT-KSAFIM')[0],
  };
}

const setFundNumbers = (reader: Reader, fundId: string, code: string, company: string) =>
  request<{ updateFundRegistration: Record<string, unknown> }>(
    reader,
    /* GraphQL */ `
      mutation {
        updateFundRegistration(
          fundId: "${fundId}"
          input: { authorityCode: "${code}", managingCompanyNumber: "${company}" }
        ) {
          __typename
          id
          name
          authorityCode
          managingCompanyNumber
        }
      }
    `,
  );

describe('the pension file of a month', () => {
  it('is not produced for a fund without its numbers', async () => {
    const { files, skipped } = await generateFiles();
    expect(files.map(({ kind }) => kind)).not.toContain('PENSION_UNIFORM_FILE');
    expect(skipped).toContainEqual({
      kind: 'PENSION_UNIFORM_FILE',
      fundId: PENSION_FUND,
      reason: expect.stringContaining('needs the approval number and the managing company number'),
    });
  });

  it('takes the numbers from the owner, or their assistant, and checks them', async () => {
    const refused = async (reader: Reader, ...input: [string, string, string]) =>
      (await setFundNumbers(reader, ...input)).errors?.[0]?.extensions?.code;
    expect(await refused(OWNER, PENSION_FUND, 'A512', FUND_COMPANY_NUMBER)).toBe('BAD_USER_INPUT');
    const mistyped = `${FUND_COMPANY_NUMBER.slice(0, 8)}${(Number(FUND_COMPANY_NUMBER[8]) + 1) % 10}`;
    expect(await refused(OWNER, PENSION_FUND, '512', mistyped)).toBe('BAD_USER_INPUT');
    expect(await refused(OWNER, WORKER_A, '512', FUND_COMPANY_NUMBER)).toBe('NOT_FOUND');
    expect(await refused(ACCOUNTANT, PENSION_FUND, '512', FUND_COMPANY_NUMBER)).toBe('FORBIDDEN');

    const spaced = `${FUND_COMPANY_NUMBER.slice(0, 2)}-${FUND_COMPANY_NUMBER.slice(2)}`;
    expect(await setFundNumbers(ASSISTANT, PENSION_FUND, ' 0512', spaced)).toEqual({
      data: {
        updateFundRegistration: {
          __typename: 'PensionFund',
          id: PENSION_FUND,
          name: 'Example Pension Fund',
          authorityCode: '0512',
          managingCompanyNumber: FUND_COMPANY_NUMBER,
        },
      },
    });
    const { allPensionFunds } = await execute<{ allPensionFunds: unknown[] }>(
      ACCOUNTANT,
      '{ allPensionFunds { id authorityCode managingCompanyNumber } }',
    );
    // tests connect as a superuser, who sees the funds of every business
    expect(allPensionFunds).toContainEqual({
      id: PENSION_FUND,
      authorityCode: '0512',
      managingCompanyNumber: FUND_COMPANY_NUMBER,
    });
  });

  it('has the last day to pay before the transfer is known, or what the owner enters', async () => {
    expect(pensionFileOf(await generateFiles())).toEqual({
      fund: `${FUND_COMPANY_NUMBER}000000000000512000000`,
      // a bank transfer: the business has no MASAV codes
      paidBy: '1',
      paidOn: '2026-07-15',
      reference: `0${COMPANY_NUMBER}0512260715`,
    });
    expect(
      pensionFileOf(
        await generateFiles('fundsPaymentDate: "2026-07-07", fundsPaymentReference: " 700100200 "'),
      ),
    ).toMatchObject({ paidOn: '2026-07-07', reference: '700100200' });
  });

  it('states since when section 14 applies to each employee', async () => {
    const setSection14 = (section14: boolean, section14From: string) =>
      request<{ addEmployeeFundAccount: Record<string, unknown> }>(
        OWNER,
        /* GraphQL */ `
          mutation {
            addEmployeeFundAccount(
              workerId: "${WORKER_B}"
              input: {
                kind: PENSION
                fundId: "${PENSION_FUND}"
                effectiveFrom: "${MONTH}"
                employeeRate: 6
                employerRate: 6.5
                severanceRate: 8.33
                section14: ${section14}
                section14From: "${section14From}"
              }
            ) { section14 section14From }
          }
        `,
      );
    const refused = await setSection14(false, '2026-06-15');
    expect(refused.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(await setSection14(true, '2026-06-15')).toEqual({
      data: { addEmployeeFundAccount: { section14: true, section14From: '2026-06-15' } },
    });

    // worker A: from the start of the employment; worker B: from the day it was agreed
    const valuesOf = pensionFileValues(await generateFiles());
    expect(valuesOf('SEIF-ARBA-ESRE-LAOVED').toSorted()).toEqual(['1', '2']);
    expect(valuesOf('SEIF-ARBA-ESRE-TAHRIH-KNISA-LETOKEF')).toEqual(['2026-06-15']);
  });

  it('goes when the month is calculated again, so that nobody sends the earlier amounts', async () => {
    const filesOfRun = async () => {
      const { payrollRun } = await execute<{
        payrollRun: { status: string; files: Array<{ kind: string }> };
      }>(OWNER, `{ payrollRun(month: "${MONTH}") { status files { kind } } }`);
      return payrollRun;
    };
    const approved = await filesOfRun();
    expect(approved.status).toBe('APPROVED');
    expect(approved.files.map(({ kind }) => kind)).toContain('PENSION_UNIFORM_FILE');

    await execute(OWNER, `mutation { createPayrollRun(month: "${MONTH}") { id } }`);
    expect(await filesOfRun()).toEqual({ status: 'DRAFT', files: [] });
    await execute(OWNER, `mutation { approvePayrollRun(month: "${MONTH}") { id } }`);
  });

  it('states the transfer on the salary charge once the month is attached to it', async () => {
    await payMonth(MONTH, { chargeId: SALARY_CHARGE, paidOn: PAID_ON, payIncomeTax: true });
    await execute(
      OWNER,
      `mutation { regenerateLedgerRecords(chargeIds: ["${SALARY_CHARGE}"]) { __typename } }`,
    );
    const { payrollRun } = await execute<{ payrollRun: { status: string } }>(
      OWNER,
      `{ payrollRun(month: "${MONTH}") { status } }`,
    );
    expect(payrollRun.status).toBe('FINALIZED');

    expect(pensionFileOf(await generateFiles())).toMatchObject({
      paidOn: '2026-07-08',
      reference: 'TEST-REF',
    });
    // what the owner enters goes before what the charge says
    expect(
      pensionFileOf(await generateFiles('fundsPaymentReference: "700100200"')),
    ).toMatchObject({ paidOn: '2026-07-08', reference: '700100200' });
  });
});
