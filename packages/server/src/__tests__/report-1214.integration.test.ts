import { createHash } from 'node:crypto';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse1214 } from '@accounter/opcn1214-generator';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';

/**
 * Form 1214 report end to end: business identity in the books, profile and shareholders set
 * through the mutations, then `report1214` → validation and the file to upload, through the real
 * application (`createGraphQLApp`) with dev-bypass identities.
 *
 * The report owner and the second tenant are companies of their own (each with its own user), so
 * the suite can use a real tax year (2024) and never touches the shared admin business.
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
                throw new Error(`${String(key)} is stubbed in the 1214 report test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'report-1214-owner');
const OWNER_USER_ID = makeUUID('user', 'report-1214-owner-user');
/** Another tenant, whose user must not see the owner's report */
const OTHER_OWNER_ID = makeUUID('business', 'report-1214-other-owner');
/** The business `db.seedAdmin()` creates: its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OTHER_USER_ID = makeUUID('user', 'report-1214-other-user');

const YEAR = 2024;
/** A valid company number and its withholding file number (9 + first 7 digits + check digit) */
const COMPANY_NUMBER = '514000009';
const WITHHOLDING_FILE_NUMBER = '951400001';

/** The owner's identity in the books */
const OWNER_BUSINESS = {
  vat_number: COMPANY_NUMBER,
  hebrew_name: 'חברה לדוגמה בע"מ',
  address_hebrew: 'רחוב הרצל 1',
  city: 'תל אביב',
  zip_code: '6100000',
  phone_number: '+972-3-1234567',
  email: 'office@example.com',
};
const BOOKS_ADDRESS = 'רחוב הרצל 1, תל אביב 6100000';

const ISSUE_FIELDS = /* GraphQL */ `
  ruleId
  path
  severity
  code
`;

const REPORT_QUERY = /* GraphQL */ `
  query Report1214Test($ownerId: UUID, $year: Int!) {
    report1214(ownerId: $ownerId, year: $year) {
      id
      year
      owner {
        id
      }
      profile {
        id
      }
      shareholders {
        idNumber
      }
      validation {
        isValid
        errors {
          ${ISSUE_FIELDS}
        }
        warnings {
          ${ISSUE_FIELDS}
        }
      }
      file {
        fileName
        encodedContent
        warnings {
          ${ISSUE_FIELDS}
        }
        omittedZeroCodes {
          record
          recordIndex
          code
        }
      }
    }
  }
`;

const VALIDATION_QUERY = /* GraphQL */ `
  query Report1214ValidationTest($ownerId: UUID, $year: Int!) {
    report1214(ownerId: $ownerId, year: $year) {
      validation {
        isValid
        errors {
          ruleId
          path
          severity
        }
      }
    }
  }
`;

const AMOUNTS_QUERY = /* GraphQL */ `
  query Report1214AmountsTest($ownerId: UUID, $year: Int!) {
    report1214(ownerId: $ownerId, year: $year) {
      amounts {
        code
        amount
        source
        computedAmount
        defaultAmount
        label
      }
      validation {
        isValid
        errors {
          ruleId
          path
          severity
        }
        warnings {
          ruleId
        }
      }
      file {
        encodedContent
      }
    }
  }
`;

const UPDATE_PROFILE_MUTATION = /* GraphQL */ `
  mutation Report1214ReportUpdateProfile(
    $ownerId: UUID
    $year: Int!
    $input: Report1214ProfileInput!
  ) {
    updateReport1214Profile(ownerId: $ownerId, year: $year, input: $input) {
      id
    }
  }
`;

const SET_SHAREHOLDERS_MUTATION = /* GraphQL */ `
  mutation Report1214ReportSetShareholders(
    $ownerId: UUID
    $year: Int!
    $shareholders: [ShareholderInput!]!
  ) {
    setShareholders(ownerId: $ownerId, year: $year, shareholders: $shareholders) {
      id
    }
  }
`;

type Issue = {
  ruleId: string;
  path: string | null;
  severity: 'ERROR' | 'WARNING' | 'INFO';
  code?: string | null;
};
type Report = {
  id: string;
  year: number;
  owner: { id: string };
  profile: { id: string };
  shareholders: Array<{ idNumber: string }>;
  validation: { isValid: boolean; errors: Issue[]; warnings: Issue[] };
  file: {
    fileName: string;
    encodedContent: string;
    warnings: Issue[];
    omittedZeroCodes: Array<{ record: string; recordIndex: number; code: string }>;
  } | null;
};

type AmountRow = {
  code: string;
  amount: number;
  source: 'COMPUTED' | 'OVERRIDE' | 'REGIME' | 'DEFAULT';
  computedAmount: number | null;
  defaultAmount: number | null;
  label: string | null;
};
type AmountsReport = Pick<Report, 'validation'> & {
  amounts: AmountRow[];
  file: { encodedContent: string } | null;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; path?: string[]; extensions?: { code?: string } }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let otherYoga: typeof yoga;

async function executeRaw<T>(
  query: string,
  variables: Record<string, unknown> = {},
  app: typeof yoga = yoga,
) {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const json = await executeRaw<T>(query, variables);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const updateProfile = (input: Record<string, unknown>) =>
  execute(UPDATE_PROFILE_MUTATION, { ownerId: OWNER_ID, year: YEAR, input });

const setShareholders = (shareholders: Array<Record<string, unknown>>) =>
  execute(SET_SHAREHOLDERS_MUTATION, { ownerId: OWNER_ID, year: YEAR, shareholders });

/** The full report, with the errors of the call (the `file` error, when withheld) */
async function getReport(year = YEAR) {
  const json = await executeRaw<{ report1214: Report }>(REPORT_QUERY, { ownerId: OWNER_ID, year });
  return { report: json.data!.report1214, errors: json.errors ?? [] };
}

/** The report's file, decoded and parsed */
function parseFile(file: NonNullable<Report['file']>) {
  const bytes = Buffer.from(file.encodedContent, 'base64');
  return { text: new TextDecoder('windows-1255').decode(bytes), parsed: parse1214(new Uint8Array(bytes)) };
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);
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

/** Sets the owner's identity columns in the books (`businesses`) */
const setOwnerBusiness = (columns: Partial<Record<keyof typeof OWNER_BUSINESS, string | null>>) =>
  withSuperuserClient(async client => {
    for (const [column, value] of Object.entries(columns)) {
      await client.query(`UPDATE ${qualifyTable('businesses')} SET ${column} = $2 WHERE id = $1`, [
        OWNER_ID,
        value,
      ]);
    }
  });

/** The owner's admin business company details: none set, the withholding file guessed as 6111 does */
const NO_ADMIN_COMPANY_DETAILS = {
  company_tax_id: WITHHOLDING_FILE_NUMBER as string | null,
  fax: null,
  occupation_description: null,
  mailing_address: null,
  books_address: null,
};

/** Sets the owner's company detail columns on `businesses_admin` and its withholding annual IDs */
const setOwnerAdminBusiness = (
  columns: Partial<Record<keyof typeof NO_ADMIN_COMPANY_DETAILS, string | null>>,
  withholdingAnnualIds: Array<{ year: number; id: string }> = [],
) =>
  withSuperuserClient(async client => {
    for (const [column, value] of Object.entries(columns)) {
      await client.query(
        `UPDATE ${qualifyTable('businesses_admin')} SET ${column} = $2 WHERE id = $1`,
        [OWNER_ID, value],
      );
    }
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')} SET withholding_tax_annual_ids = $2::jsonb[]
       WHERE id = $1`,
      [OWNER_ID, withholdingAnnualIds.map(entry => JSON.stringify(entry))],
    );
  });

async function removeReportData() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('report_1214_profiles')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('shareholders')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
  });
  await setOwnerBusiness(OWNER_BUSINESS);
  await setOwnerAdminBusiness(NO_ADMIN_COMPANY_DETAILS);
}

/** Creates a company owner of its own, with a user who owns it */
async function createOwner(
  client: PoolClient,
  ownerId: string,
  userId: string,
  name: string,
  companyTaxId: string | null,
) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL) ON CONFLICT (id) DO NOTHING`,
    [ownerId, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)
     ON CONFLICT (id) DO NOTHING`,
    [ownerId],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [ownerId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id, company_tax_id)
     VALUES ($1, $1, $2) ON CONFLICT DO NOTHING`,
    [ownerId, companyTaxId],
  );
  await ensureUserAccount(client, userId);
  await client.query(
    `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
     VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
    [userId, ownerId],
  );
}

async function removeOwner(client: PoolClient, ownerId: string, userId: string) {
  await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [userId]);
  await client.query(
    `DELETE FROM ${qualifyTable('corporate_tax_variables')} WHERE corporate_id = $1`,
    [ownerId],
  );
  await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [ownerId]);
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
    [ownerId],
  );
  await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [ownerId]);
  await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [ownerId]);
}

const completeDeclarations = {
  hasTaxPlanningAction: false,
  hadRelatedPartyTransactions: true,
  controlsBodyOfPersons: false,
  holdsRightsInBodyOfPersons: false,
  appliesAccountingStandards: false,
  directorsReceivedOpinion: false,
  tookReportablePosition: false,
  // agrees with the turnover the books give (094 = 0), so no 834 issue is raised
  form6111Obligation: 'NOT_OBLIGED',
};

/** `completeDeclarations` as the file carries them (the generator's value of 834) */
const parsedCompleteDeclarations = {
  ...completeDeclarations,
  form6111Obligation: 'notObliged',
};

/**
 * The required amounts the report cannot fill in by itself: 094 is computed from the books, and
 * 072 / 081 take their default of 0
 */
/**
 * The note naming the amounts that took their defaults (072, 081, 122 and 162 here), which the
 * accountant has yet to confirm. It is listed with the warnings and never blocks the file.
 */
const DEFAULTS_NOTE: Issue = {
  ruleId: 'accounter.amounts.defaultUsed',
  path: 'amounts',
  severity: 'INFO',
  code: null,
};

const requiredAmounts = [
  { code: '018', amount: 4 },
  { code: '263', amount: 1 },
];

const completeProfile = {
  company: {
    occupationDescription: 'פיתוח תוכנה',
    email: 'tax@example.com',
  },
  declarations: completeDeclarations,
  // 070 (donations) is not zero-allowed: its 0 is left out of the file
  amountOverrides: [...requiredAmounts, { code: '070', amount: 0 }],
};

const shareholdersInput = [
  {
    idNumber: '123456782',
    fullName: 'ישראל ישראלי',
    isControllingShareholder: true,
    dividendRightsPercent: 60,
    votingRightsPercent: 60,
  },
  {
    idNumber: '18',
    fullName: 'שרה כהן',
    isControllingShareholder: false,
    dividendRightsPercent: 40,
    votingRightsPercent: 40,
  },
];

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();

  await withSuperuserClient(async client => {
    await createOwner(client, OWNER_ID, OWNER_USER_ID, 'Report 1214 Ltd', WITHHOLDING_FILE_NUMBER);
    await createOwner(client, OTHER_OWNER_ID, OTHER_USER_ID, 'Report 1214 other owner', null);
    // a complete admin context and a tax rate, so the tax computation (code 094) runs on the books
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, '2000-01-01', 23, 23, $1) ON CONFLICT DO NOTHING`,
      [OWNER_ID],
    );
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  const yogaFor = (userId: string) =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: userId } }),
    });
  yoga = yogaFor(OWNER_USER_ID);
  otherYoga = yogaFor(OTHER_USER_ID);
});

beforeEach(removeReportData);

afterAll(async () => {
  if (!db) {
    return;
  }
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('report_1214_profiles')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('shareholders')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await removeOwner(client, OWNER_ID, OWNER_USER_ID);
    await removeOwner(client, OTHER_OWNER_ID, OTHER_USER_ID);
  });
});

describe('report1214', () => {
  it('lists the supported tax years', async () => {
    const data = await execute<{ report1214SupportedYears: number[] }>(
      /* GraphQL */ `
        query Report1214Years {
          report1214SupportedYears
        }
      `,
    );
    expect(data.report1214SupportedYears).toContain(2024);
  });

  it('returns the file record by record, its hash, and who signs the printed form', async () => {
    await updateProfile(completeProfile);
    await setShareholders(shareholdersInput);
    const query = /* GraphQL */ `
      query Report1214ForSignature($ownerId: UUID, $year: Int!) {
        report1214(ownerId: $ownerId, year: $year) {
          signatories {
            name
            title
          }
          file {
            id
            encodedContent
            contentHash
            generatedAt
            records {
              recordType
              recordIndex
              fields {
                key
                position
                kind
                label
                value
              }
              codes {
                code
                value
              }
              countries {
                country
              }
            }
          }
        }
      }
    `;
    type SignatureReport = {
      signatories: Array<{ name: string; title: string }>;
      file: {
        id: string;
        encodedContent: string;
        contentHash: string;
        generatedAt: string;
        records: Array<{
          recordType: string;
          recordIndex: number;
          fields: Array<{ key: string; kind: string; label: string; value: string | null }>;
          codes: Array<{ code: string; value: number }>;
        }>;
      };
    };
    const read = async () =>
      (await execute<{ report1214: SignatureReport }>(query, { ownerId: OWNER_ID, year: YEAR }))
        .report1214;

    const { signatories, file } = await read();
    // nobody is set in the tax adjustment document or the financial statements
    expect(signatories).toEqual([]);
    const bytes = Buffer.from(file.encodedContent, 'base64');
    expect(file.contentHash).toBe(createHash('sha256').update(bytes).digest('hex'));
    // a client that caches by id keeps the hash and the records with their own bytes
    expect(file.id).toContain(file.contentHash);
    expect(Number.isNaN(Date.parse(file.generatedAt))).toBe(false);

    const parsed = parse1214(new Uint8Array(bytes));
    expect(file.records.map(({ recordType }) => recordType)).toEqual([
      '1000',
      '1020',
      '1020',
      '9999',
    ]);
    const main = file.records[0]!;
    expect(Object.fromEntries(main.codes.map(({ code, value }) => [code, value]))).toMatchObject(
      parsed.report.amounts ?? {},
    );
    const field = (key: string) => main.fields.find(entry => entry.key === key);
    expect(field('company.registeredName')).toMatchObject({
      kind: 'TEXT',
      value: parsed.report.company.registeredName,
    });
    expect(field('declarations.hadRelatedPartyTransactions')).toMatchObject({
      kind: 'YES_NO',
      value: '1',
    });
    expect(field('declarations.dividendDistributed')).toMatchObject({ kind: 'MARK', value: null });

    // the financial statements name the signatories until the tax adjustment document does
    const insert = (table: string, settings: object) =>
      withSuperuserClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable(table)} (owner_id, year, settings) VALUES ($1, $2, $3)`,
          [OWNER_ID, YEAR, JSON.stringify(settings)],
        ),
      );
    try {
      await insert('financial_statements', {
        approval: { signatories: [{ name: ' שרה כהן ', title: 'מנכ"לית' }] },
      });
      expect((await read()).signatories).toEqual([{ name: 'שרה כהן', title: 'מנכ"לית' }]);
      await insert('tax_adjustment_documents', {
        signature: {
          signatories: [
            { name: 'ישראל ישראלי', title: 'דירקטור' },
            { name: ' ', title: '' },
          ],
        },
      });
      expect((await read()).signatories).toEqual([{ name: 'ישראל ישראלי', title: 'דירקטור' }]);
    } finally {
      await withSuperuserClient(async client => {
        for (const table of ['tax_adjustment_documents', 'financial_statements']) {
          await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
        }
      });
    }
  });

  it('generates the file from the books, the profile and the shareholders', async () => {
    await updateProfile(completeProfile);
    await setShareholders(shareholdersInput);

    const { report, errors } = await getReport();
    expect(errors).toEqual([]);
    expect(report).toMatchObject({
      id: `${OWNER_ID}:${YEAR}`,
      year: YEAR,
      owner: { id: OWNER_ID },
      profile: { id: `${OWNER_ID}:${YEAR}` },
      shareholders: [{ idNumber: '123456782' }, { idNumber: '000000018' }],
    });
    expect(report.validation).toEqual({ isValid: true, errors: [], warnings: [DEFAULTS_NOTE] });
    expect(report.file).not.toBeNull();
    expect(report.file!.fileName).toBe(`1214_${COMPANY_NUMBER}_${YEAR}.txt`);
    expect(report.file!.warnings).toEqual([DEFAULTS_NOTE]);
    expect(report.file!.omittedZeroCodes).toEqual([
      { record: '1000', recordIndex: 0, code: '070' },
    ]);

    const { text, parsed } = parseFile(report.file!);
    expect(text).toContain('חברה לדוגמה בע"מ');
    expect(parsed.issues.filter(issue => issue.severity === 'error')).toEqual([]);
    expect(parsed.report.taxYear).toBe(YEAR);
    expect(parsed.report.company).toEqual({
      fileNumber: COMPANY_NUMBER,
      registeredName: 'חברה לדוגמה בע"מ',
      withholdingFileNumber: WITHHOLDING_FILE_NUMBER,
      vatFileNumber: COMPANY_NUMBER,
      occupationDescription: 'פיתוח תוכנה',
      mailingAddress: BOOKS_ADDRESS,
      businessAddress: BOOKS_ADDRESS,
      email: 'tax@example.com',
      phone: { prefix: '03', number: '1234567' },
    });
    expect(parsed.report.declarations).toEqual(parsedCompleteDeclarations);
    // 072, 081 and 094 allow a 0 and keep it; the 0 of 070 is left out. 094 comes from the books,
    // 072, 081, 122 and 162 from their defaults
    expect(parsed.report.amounts).toEqual({
      '018': 4,
      '072': 0,
      '081': 0,
      '094': 0,
      '122': 2,
      '162': 9,
      '263': 1,
    });
    expect(parsed.report.shareholders).toEqual([
      {
        idNumber: '123456782',
        fullName: 'ישראל ישראלי',
        isControllingShareholder: true,
        dividendRightsPercent: 60,
        votingRightsPercent: 60,
      },
      {
        idNumber: '000000018',
        fullName: 'שרה כהן',
        isControllingShareholder: false,
        dividendRightsPercent: 40,
        votingRightsPercent: 40,
      },
    ]);
  });

  it("fills the company details from the admin business, not from the year's withholding annual ID", async () => {
    await updateProfile({ ...completeProfile, company: {} });
    await setShareholders(shareholdersInput);
    await setOwnerAdminBusiness(
      {
        company_tax_id: WITHHOLDING_FILE_NUMBER,
        fax: '03-7654321',
        occupation_description: 'פיתוח תוכנה',
        mailing_address: 'ת.ד. 1, חיפה',
        books_address: 'משרד רואה החשבון',
      },
      // the yearly IDs are payment references: the form does not print them
      [
        { year: YEAR - 1, id: '951400019' },
        { year: YEAR, id: '951400' },
      ],
    );

    const data = await execute<{ report1214: { companyDbValues: Record<string, unknown> } }>(
      /* GraphQL */ `
        query Report1214CompanyDbValues($ownerId: UUID, $year: Int!) {
          report1214(ownerId: $ownerId, year: $year) {
            companyDbValues {
              registeredName
              phone {
                prefix
                number
              }
              fax {
                prefix
                number
              }
              email
              occupationDescription
              mailingAddress
              businessAddress
              booksAddress
              withholdingFileNumber
            }
          }
        }
      `,
      { ownerId: OWNER_ID, year: YEAR },
    );
    const expectedCompany = {
      registeredName: 'חברה לדוגמה בע"מ',
      phone: { prefix: '03', number: '1234567' },
      fax: { prefix: '03', number: '7654321' },
      email: 'office@example.com',
      occupationDescription: 'פיתוח תוכנה',
      mailingAddress: 'ת.ד. 1, חיפה',
      businessAddress: BOOKS_ADDRESS,
      booksAddress: 'משרד רואה החשבון',
      // the admin business's withholding file, not the year's annual ID
      withholdingFileNumber: WITHHOLDING_FILE_NUMBER,
    };
    expect(data.report1214.companyDbValues).toEqual(expectedCompany);

    const { report, errors } = await getReport();
    expect(report.validation).toEqual({ isValid: true, errors: [], warnings: [DEFAULTS_NOTE] });
    expect(errors).toEqual([]);
    expect(parseFile(report.file!).parsed.report.company).toEqual({
      ...expectedCompany,
      fileNumber: COMPANY_NUMBER,
      vatFileNumber: COMPANY_NUMBER,
    });
  });

  it('lists the amounts: overrides, code 072 computed from the books and code 165 from the R&D investments', async () => {
    await updateProfile({
      ...completeProfile,
      rdInvestments: [
        { companyName: 'מחקר בע"מ', investmentAmount: 1000 },
        { companyName: 'פיתוח בע"מ', investmentAmount: 2500 },
      ],
    });
    await setShareholders(shareholdersInput);

    const { report1214: report } = await execute<{ report1214: AmountsReport }>(AMOUNTS_QUERY, {
      ownerId: OWNER_ID,
      year: YEAR,
    });
    const override = (code: string, amount: number, defaultAmount: number | null = null) => ({
      code,
      amount,
      source: 'OVERRIDE',
      computedAmount: null,
      defaultAmount,
      label: null,
    });
    const fixedDefault = (code: string, amount: number): AmountRow => ({
      code,
      amount,
      source: 'DEFAULT',
      computedAmount: null,
      defaultAmount: amount,
      label: null,
    });
    expect(report.amounts).toEqual([
      override('018', 4),
      override('070', 0),
      {
        // the owner's books hold no excess expenses
        code: '072',
        amount: 0,
        source: 'COMPUTED',
        computedAmount: 0,
        defaultAmount: 0,
        label: 'הוצאות עודפות לפי סעיף 181ב',
      },
      fixedDefault('081', 0),
      {
        // the owner's books hold no revenue
        code: '094',
        amount: 0,
        source: 'COMPUTED',
        computedAmount: 0,
        defaultAmount: null,
        label: 'המחזור מכלל העסקים (ללא מע"מ)',
      },
      fixedDefault('122', 2),
      fixedDefault('162', 9),
      {
        code: '165',
        amount: 3500,
        source: 'COMPUTED',
        computedAmount: 3500,
        defaultAmount: null,
        label: 'סך השקעות בחברות מו"פ',
      },
      override('263', 1, 9),
    ]);
    expect(report.validation.errors).toEqual([]);
    // the books of the owner were loaded: nothing was skipped or failed, only the defaults noted
    expect(
      report.validation.warnings.filter(
        ({ ruleId }) => ruleId.startsWith('accounter.amounts.') || ruleId.startsWith('main.rd.'),
      ),
    ).toEqual([{ ruleId: DEFAULTS_NOTE.ruleId }]);

    const parsed = parse1214(new Uint8Array(Buffer.from(report.file!.encodedContent, 'base64')));
    expect(parsed.report.amounts).toMatchObject({ '165': 3500 });
    expect(parsed.report.rdInvestments).toHaveLength(2);
  });

  it('computes code 072 from the excess expenses in the books, warns about a trip that is in no year, and notes an override', async () => {
    const TRIP_NAME = 'Report 1214 undated trip';
    const tripId = makeUUID('business-trip', 'report-1214-undated-trip');
    const excessId = makeUUID('tax-category', 'report-1214-salary-excess');
    const bankId = makeUUID('tax-category', 'report-1214-excess-bank');
    const chargeId = makeUUID('charge', 'report-1214-excess-books');
    const entities: Array<[id: string, name: string, sortCode: number]> = [
      [excessId, 'Report 1214 salary excess expenses', 940],
      [bankId, 'Report 1214 excess bank', 110],
    ];
    const removeBooks = async (client: PoolClient) => {
      await client.query(
        `UPDATE ${qualifyTable('businesses_admin')} admin
            SET salary_excess_expenses_tax_category_id = seeded.salary_excess_expenses_tax_category_id
           FROM ${qualifyTable('businesses_admin')} seeded
          WHERE admin.id = $1 AND seeded.id = $2`,
        [OWNER_ID, SEEDED_ADMIN_ID],
      );
      await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`, [
        OWNER_ID,
      ]);
      await client.query(
        `DELETE FROM ${qualifyTable('business_trip_charges')} WHERE charge_id = $1`,
        [chargeId],
      );
      await client.query(`DELETE FROM ${qualifyTable('business_trips')} WHERE id = $1`, [tripId]);
      await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [chargeId]);
      for (const [id, , sortCode] of entities) {
        await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = $1`, [id]);
        await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [id]);
        await client.query(
          `DELETE FROM ${qualifyTable('sort_codes')} WHERE key = $1 AND owner_id = $2`,
          [sortCode, OWNER_ID],
        );
      }
    };
    await withSuperuserClient(async client => {
      await removeBooks(client);
      for (const [id, name, sortCode] of entities) {
        await client.query(
          `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES ($1, $2, $3)`,
          [sortCode, name, OWNER_ID],
        );
        await client.query(
          `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
           VALUES ($1, $2, 'tax_category', $3, $4)`,
          [id, name, OWNER_ID, sortCode],
        );
        await client.query(
          `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
          [id, OWNER_ID],
        );
      }
      await client.query(
        `UPDATE ${qualifyTable('businesses_admin')}
            SET salary_excess_expenses_tax_category_id = $2 WHERE id = $1`,
        [OWNER_ID, excessId],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
        [chargeId, OWNER_ID, 'Report 1214 excess expenses'],
      );
      // an invented amount: 1,500.40 of salary expenses that are not deductible
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
            credit_local_amount1, currency, invoice_date, value_date)
         VALUES ($1, $2, $3, 1500.40, $4, 1500.40, 'ILS', $5, $5)`,
        [OWNER_ID, chargeId, excessId, bankId, `${YEAR}-06-30`],
      );
      // a trip without attendees, so without dates, whose charge is booked in the year: nothing
      // summarises it, and its excess expenses are in no tax computation
      await client.query(
        `INSERT INTO ${qualifyTable('business_trips')} (id, name, owner_id) VALUES ($1, $2, $3)`,
        [tripId, TRIP_NAME, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('business_trip_charges')} (charge_id, business_trip_id, owner_id)
         VALUES ($1, $2, $3)`,
        [chargeId, tripId, OWNER_ID],
      );
    });

    try {
      const code072 = async () => {
        const { report1214: report } = await execute<{ report1214: AmountsReport }>(
          AMOUNTS_QUERY,
          { ownerId: OWNER_ID, year: YEAR },
        );
        return {
          row: report.amounts.find(row => row.code === '072'),
          notes: report.validation.warnings
            .map(({ ruleId }) => ruleId)
            .filter(ruleId => ruleId.startsWith('accounter.amounts.excess')),
          report,
        };
      };

      // the profile's amount overrides do not name 072: the books fill it
      await updateProfile(completeProfile);
      await setShareholders(shareholdersInput);
      const computed = await code072();
      expect(computed.row).toEqual({
        code: '072',
        amount: 1500,
        source: 'COMPUTED',
        computedAmount: 1500,
        defaultAmount: 0,
        label: 'הוצאות עודפות לפי סעיף 181ב',
      });
      // the trip is named on 072, in the tax report and on line 110 of form 6111
      expect(computed.notes).toEqual([
        'accounter.amounts.excessExpensesIncomplete',
        // an amount in 072 asks to compare it with line 110 of form 6111
        'accounter.amounts.excessExpensesOnForm6111',
      ]);
      expect(computed.report.validation.errors).toEqual([]);
      const { taxReport } = await execute<{ taxReport: { report: { warnings: string[] } } }>(
        /* GraphQL */ `
          query Report1214TaxReportWarningsTest($year: Int!) {
            taxReport(reportYear: $year, referenceYears: []) {
              report {
                warnings
              }
            }
          }
        `,
        { year: YEAR },
      );
      expect(taxReport.report.warnings).toEqual([
        `The excess expenses of ${YEAR} may be too low: these business trips could not be summarised in full, so their excess expenses may be missing: ${TRIP_NAME}. Complete the trips' attendees, dates and expenses`,
      ]);
      const { shaam6111 } = await execute<{
        shaam6111: {
          validation: { issues: Array<{ severity: string; path: string; message: string }> };
        };
      }>(
        /* GraphQL */ `
          query Report1214Shaam6111WarningsTest($year: Int!, $businessId: UUID) {
            shaam6111(year: $year, businessId: $businessId) {
              validation {
                issues {
                  severity
                  path
                  message
                }
              }
            }
          }
        `,
        { year: YEAR, businessId: OWNER_ID },
      );
      expect(shaam6111.validation.issues).toContainEqual({
        severity: 'WARNING',
        path: 'taxAdjustment.110',
        message: taxReport.report.warnings[0],
      });
      // and form 6111 asks to compare its line 110 with form 1214
      expect(shaam6111.validation.issues).toContainEqual({
        severity: 'WARNING',
        path: 'taxAdjustment.110',
        message:
          'Line 110 reports excess expenses of 1,500. Check that code 072 of form 1214 reports the same amount, and code 122 of form 1214 (form 1227).',
      });
      const parsed = parse1214(
        new Uint8Array(Buffer.from(computed.report.file!.encodedContent, 'base64')),
      );
      expect(parsed.report.amounts).toMatchObject({ '072': 1500 });

      // a 0 typed before the books computed the code replaces it, and the report says so
      await updateProfile({
        ...completeProfile,
        amountOverrides: [...completeProfile.amountOverrides, { code: '072', amount: 0 }],
      });
      const overridden = await code072();
      expect(overridden.row).toMatchObject({ amount: 0, source: 'OVERRIDE', computedAmount: 1500 });
      expect(overridden.notes).toEqual([
        'accounter.amounts.excessExpensesIncomplete',
        'accounter.amounts.excessExpensesOverridden',
      ]);
    } finally {
      await withSuperuserClient(removeBooks);
    }
  });

  it('answers 862 and 848 from the books, and lets a stored no replace them', async () => {
    const dividendId = makeUUID('tax-category', 'report-1214-dividends');
    const assetId = makeUUID('tax-category', 'report-1214-deferred-asset');
    const otherId = makeUUID('tax-category', 'report-1214-declarations-other');
    const chargeId = makeUUID('charge', 'report-1214-declarations-books');
    const entityIds = [dividendId, assetId, otherId];
    const SORT_CODE = 111;
    const removeBooks = async (client: PoolClient) => {
      await client.query(
        `UPDATE ${qualifyTable('businesses_admin')} admin
            SET dividend_tax_category_id = seeded.dividend_tax_category_id,
                deferred_tax_asset_tax_category_id = seeded.deferred_tax_asset_tax_category_id
           FROM ${qualifyTable('businesses_admin')} seeded
          WHERE admin.id = $1 AND seeded.id = $2`,
        [OWNER_ID, SEEDED_ADMIN_ID],
      );
      await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`, [
        OWNER_ID,
      ]);
      await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [chargeId]);
      for (const table of ['tax_categories', 'financial_entities']) {
        await client.query(`DELETE FROM ${qualifyTable(table)} WHERE id = ANY($1::uuid[])`, [
          entityIds,
        ]);
      }
      await client.query(
        `DELETE FROM ${qualifyTable('sort_codes')} WHERE key = $1 AND owner_id = $2`,
        [SORT_CODE, OWNER_ID],
      );
    };
    await withSuperuserClient(async client => {
      await removeBooks(client);
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES ($1, $2, $3)`,
        [SORT_CODE, 'Report 1214 declarations', OWNER_ID],
      );
      for (const id of entityIds) {
        await client.query(
          `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
           VALUES ($1, 'Report 1214 declarations', 'tax_category', $2, $3)`,
          [id, OWNER_ID, SORT_CODE],
        );
        await client.query(
          `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
          [id, OWNER_ID],
        );
      }
      await client.query(
        `UPDATE ${qualifyTable('businesses_admin')}
            SET dividend_tax_category_id = $2, deferred_tax_asset_tax_category_id = $3
          WHERE id = $1`,
        [OWNER_ID, dividendId, assetId],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
        [chargeId, OWNER_ID, 'Report 1214 declarations'],
      );
      // invented amounts: a loss year's deferred tax asset, and a dividend in the report's year
      for (const [debit, amount, date] of [
        [assetId, 2300, `${YEAR - 1}-12-31`],
        [dividendId, 5000, `${YEAR}-06-30`],
      ]) {
        await client.query(
          `INSERT INTO ${qualifyTable('ledger_records')}
             (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
              credit_local_amount1, currency, invoice_date, value_date)
           VALUES ($1, $2, $3, $4, $5, $4, 'ILS', $6, $6)`,
          [OWNER_ID, chargeId, debit, amount, otherId, date],
        );
      }
    });

    try {
      const read = async (year: number) => {
        const { report1214: report } = await execute<{
          report1214: {
            declarationDefaults: Record<string, boolean | null>;
            validation: { warnings: Array<{ ruleId: string; path: string }> };
            file: { encodedContent: string } | null;
          };
        }>(
          /* GraphQL */ `
            query Report1214BookDeclarationsTest($ownerId: UUID, $year: Int!) {
              report1214(ownerId: $ownerId, year: $year) {
                id
                declarationDefaults {
                  dividendDistributed
                  form1344Attached
                }
                validation {
                  warnings {
                    ruleId
                    path
                  }
                }
                file {
                  encodedContent
                }
              }
            }
          `,
          { ownerId: OWNER_ID, year },
        );
        return {
          defaults: report.declarationDefaults,
          notes: report.validation.warnings
            .filter(({ ruleId }) => ruleId.startsWith('accounter.declarations.books') || ruleId === 'accounter.declarations.fromBooks')
            .map(({ ruleId, path }) => [ruleId, path]),
          filed: report.file
            ? parse1214(new Uint8Array(Buffer.from(report.file.encodedContent, 'base64'))).report
                .declarations
            : null,
        };
      };
      const {
        dividendDistributed: _862,
        form1344Attached: _848,
        ...unanswered
      } = completeProfile.declarations as Record<string, unknown>;

      await updateProfile({ ...completeProfile, declarations: unanswered });
      await setShareholders(shareholdersInput);
      const fromBooks = await read(YEAR);
      expect(fromBooks.defaults).toEqual({ dividendDistributed: true, form1344Attached: true });
      expect(fromBooks.notes).toEqual([
        ['accounter.declarations.fromBooks', 'declarations.dividendDistributed'],
        ['accounter.declarations.fromBooks', 'declarations.form1344Attached'],
      ]);
      expect(fromBooks.filed).toMatchObject({ dividendDistributed: true, form1344Attached: true });

      await updateProfile({
        ...completeProfile,
        declarations: { ...unanswered, dividendDistributed: false, form1344Attached: false },
      });
      const byHand = await read(YEAR);
      // the books' answer stays visible next to the stored one
      expect(byHand.defaults).toEqual(fromBooks.defaults);
      expect(byHand.notes).toEqual([
        ['accounter.declarations.booksConflict', 'declarations.dividendDistributed'],
        ['accounter.declarations.booksConflict', 'declarations.form1344Attached'],
      ]);
      expect(byHand.filed?.dividendDistributed).toBeFalsy();
      expect(byHand.filed?.form1344Attached).toBeFalsy();
    } finally {
      await withSuperuserClient(removeBooks);
    }
  });

  it('lets an override replace the computed amount, and still shows the computed one', async () => {
    await updateProfile({
      ...completeProfile,
      rdInvestments: [{ companyName: 'מחקר בע"מ', investmentAmount: 1000 }],
      amountOverrides: [...completeProfile.amountOverrides, { code: '165', amount: 1200 }],
    });
    await setShareholders(shareholdersInput);

    const { report1214: report } = await execute<{ report1214: AmountsReport }>(AMOUNTS_QUERY, {
      ownerId: OWNER_ID,
      year: YEAR,
    });
    expect(report.amounts.find(row => row.code === '165')).toEqual({
      code: '165',
      amount: 1200,
      source: 'OVERRIDE',
      computedAmount: 1000,
      defaultAmount: null,
      label: 'סך השקעות בחברות מו"פ',
    });
    // the generator flags the override that disagrees with the investments
    expect(report.validation.warnings.map(issue => issue.ruleId)).toContain('main.rd.total');
  });

  it('reports every stored profile block in the file', async () => {
    await updateProfile({
      company: {
        phone: { prefix: '054', number: '7654321' },
        fax: { prefix: '03', number: '7654322' },
      },
      declarations: {
        ...completeDeclarations,
        controlsBodyOfPersons: true,
        holdsRightsInBodyOfPersons: true,
      },
      preparer: {
        officeName: 'משרד רואי חשבון',
        contactName: 'דנה לוי',
        name: 'דנה לוי',
        profession: 'רואת חשבון',
        licensedDealerNumber: '123456782',
        address: 'רחוב יפו 10, ירושלים',
        phone: { prefix: '02', number: '6543210' },
      },
      attachments: { donationReceiptsCount: 2, withholdingCertificatesCount: 3 },
      bankAccount: { bank: '12', branch: '345', account: '678' },
      otherTaxableIncome: { source: 'ריבית מבנק', amount: 1500, ratePercent: 23 },
      capitalGainsSummary: {
        totalAppendicesCount: 1,
        untransmittedCount: 1,
        reasons: { other: true, otherText: 'סיבה אחרת' },
      },
      qualifyingCompany: {
        purchased: true,
        israeliPurchaseAmount: 50_000,
        amortizationClaimed: true,
        amortizationAmount: 0,
      },
      relatedCompanies: [
        {
          companyName: 'חברת בת בע"מ',
          companyFileNumber: '516123452',
          relationType: 'SUBSIDIARY',
          assessingOfficeCode: 34,
        },
      ],
      rdInvestments: [
        { companyName: 'מחקר ופיתוח בע"מ', companyFileNumber: '510000003', investmentAmount: 7000 },
        { companyName: 'חדשנות בע"מ', investmentAmount: 3000 },
      ],
      amountOverrides: [
        ...requiredAmounts,
        { code: '010', amount: 500 }, // withholding certificates
        { code: '070', amount: 200 }, // donation receipts
        { code: '165', amount: 10_000 }, // total R&D investments
      ],
    });
    await setShareholders([{ ...shareholdersInput[0], dividendRightsPercent: 100 }]);

    const { report, errors } = await getReport();
    expect(errors).toEqual([]);
    expect(report.validation).toEqual({ isValid: true, errors: [], warnings: [DEFAULTS_NOTE] });

    const { parsed } = parseFile(report.file!);
    expect(parsed.issues.filter(issue => issue.severity === 'error')).toEqual([]);
    expect(parsed.report).toMatchObject({
      company: {
        phone: { prefix: '054', number: '7654321' },
        fax: { prefix: '03', number: '7654322' },
      },
      declarations: {
        ...parsedCompleteDeclarations,
        controlsBodyOfPersons: true,
        holdsRightsInBodyOfPersons: true,
      },
      amounts: { '010': 500, '070': 200, '165': 10_000 },
    });
    expect(parsed.report.preparer).toEqual({
      officeName: 'משרד רואי חשבון',
      contactName: 'דנה לוי',
      name: 'דנה לוי',
      profession: 'רואת חשבון',
      licensedDealerNumber: '123456782',
      address: 'רחוב יפו 10, ירושלים',
      phone: { prefix: '02', number: '6543210' },
    });
    expect(parsed.report.attachments).toEqual({
      donationReceiptsCount: 2,
      withholdingCertificatesCount: 3,
    });
    // the account as code 277 holds it, zero-padded to 9 digits
    expect(parsed.report.bankAccount).toEqual({ bank: '12', branch: '345', account: '000000678' });
    expect(parsed.report.otherTaxableIncome).toEqual({
      source: 'ריבית מבנק',
      amount: 1500,
      ratePercent: 23,
    });
    expect(parsed.report.capitalGainsSummary).toEqual({
      totalAppendicesCount: 1,
      untransmittedCount: 1,
      reasons: { other: true, otherText: 'סיבה אחרת' },
    });
    expect(parsed.report.qualifyingCompany).toEqual({
      purchased: true,
      israeliPurchaseAmount: 50_000,
      amortizationClaimed: true,
      amortizationAmount: 0,
    });
    expect(parsed.report.relatedCompanies).toEqual([
      {
        companyName: 'חברת בת בע"מ',
        companyFileNumber: '516123452',
        relationType: 'subsidiary',
        assessingOfficeCode: 34,
      },
    ]);
    expect(parsed.report.rdInvestments).toEqual([
      { companyName: 'מחקר ופיתוח בע"מ', companyFileNumber: '510000003', investmentAmount: 7000 },
      { companyName: 'חדשנות בע"מ', investmentAmount: 3000 },
    ]);
  });

  it('withholds the file while validation has errors', async () => {
    await updateProfile(completeProfile);
    await setShareholders([
      shareholdersInput[0],
      { ...shareholdersInput[1], dividendRightsPercent: 30 },
    ]);

    const { report, errors } = await getReport();
    expect(report.validation.isValid).toBe(false);
    expect(report.validation.errors).toContainEqual(
      expect.objectContaining({ ruleId: 'shareholders.dividendRights.total', severity: 'ERROR' }),
    );
    expect(report.file).toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0].path).toEqual(['report1214', 'file']);
    expect(errors[0].extensions?.code).toBe('REPORT_1214_VALIDATION_FAILED');
  });

  it('withholds the file on a mapping error alone', async () => {
    // unanswered declarations: the generator input (filled with "no") is otherwise valid
    await updateProfile({ ...completeProfile, declarations: { hasTaxPlanningAction: true } });
    await setShareholders(shareholdersInput);

    const { report, errors } = await getReport();
    expect(report.validation.isValid).toBe(false);
    expect(report.validation.errors.map(issue => [issue.ruleId, issue.path])).toEqual([
      ['accounter.declarations.missing', 'declarations.hadRelatedPartyTransactions'],
      ['accounter.declarations.missing', 'declarations.controlsBodyOfPersons'],
      ['accounter.declarations.missing', 'declarations.holdsRightsInBodyOfPersons'],
      ['accounter.declarations.missing', 'declarations.appliesAccountingStandards'],
      ['accounter.declarations.missing', 'declarations.directorsReceivedOpinion'],
      ['accounter.declarations.missing', 'declarations.tookReportablePosition'],
    ]);
    expect(report.file).toBeNull();
    expect(errors.map(error => error.extensions?.code)).toEqual(['REPORT_1214_VALIDATION_FAILED']);
  });

  it('files the report with a mapping warning, carried on the file', async () => {
    await updateProfile(completeProfile);
    await setShareholders(shareholdersInput);
    // A stored override of a derived code (008 = applies accounting standards): the API refuses
    // to write one, but a profile saved against another year's layout can hold it
    await withSuperuserClient(client =>
      client.query(
        `UPDATE ${qualifyTable('report_1214_profiles')}
         SET amount_overrides = amount_overrides || '{"008": 1}'::jsonb
         WHERE owner_id = $1 AND year = $2`,
        [OWNER_ID, YEAR],
      ),
    );

    const { report, errors } = await getReport();
    expect(errors).toEqual([]);
    const dropped = {
      ruleId: 'accounter.amounts.derivedOverrideDropped',
      path: 'amounts["008"]',
      severity: 'WARNING',
      code: '008',
    };
    expect(report.validation).toEqual({
      isValid: true,
      errors: [],
      warnings: [dropped, DEFAULTS_NOTE],
    });
    expect(report.file!.warnings).toEqual([dropped, DEFAULTS_NOTE]);
    expect(parseFile(report.file!).parsed.report.amounts).not.toHaveProperty('008');
  });

  it('reports identity the books lack, once per item', async () => {
    await updateProfile(completeProfile);
    await setShareholders(shareholdersInput);

    await setOwnerBusiness({ phone_number: '+1 212 555 1234' });
    let { report } = await getReport();
    expect(report.validation.errors).toEqual([
      {
        ruleId: 'accounter.company.phone.unparsable',
        path: 'company.phone',
        severity: 'ERROR',
        code: null,
      },
    ]);
    expect(report.file).toBeNull();

    await setOwnerBusiness({ phone_number: null, vat_number: null });
    ({ report } = await getReport());
    expect(report.validation.errors.map(issue => [issue.ruleId, issue.path])).toEqual([
      ['accounter.company.fileNumber.missing', 'company.fileNumber'],
      ['accounter.company.phone.missing', 'company.phone'],
    ]);
    expect(report.file).toBeNull();

    // a profile phone stands in for the missing one
    await updateProfile({ company: { phone: { prefix: '052', number: '1111111' } } });
    ({ report } = await getReport());
    expect(report.validation.errors.map(issue => issue.ruleId)).toEqual([
      'accounter.company.fileNumber.missing',
    ]);
  });

  it('reports a year the generator does not support as a mapping error', async () => {
    const data = await execute<{ report1214: Pick<Report, 'validation'> }>(VALIDATION_QUERY, {
      ownerId: OWNER_ID,
      year: 2023,
    });
    expect(data.report1214.validation).toEqual({
      isValid: false,
      errors: [{ ruleId: 'accounter.taxYear.unsupported', path: 'taxYear', severity: 'ERROR' }],
    });
  });

  it('defaults to the active business', async () => {
    const data = await execute<{ report1214: Pick<Report, 'id'> }>(
      /* GraphQL */ `
        query Report1214Default($year: Int!) {
          report1214(year: $year) {
            id
          }
        }
      `,
      { year: YEAR },
    );
    expect(data.report1214.id).toBe(`${OWNER_ID}:${YEAR}`);
  });

  it("forbids another tenant's user from reading the owner's report", async () => {
    const json = await executeRaw(VALIDATION_QUERY, { ownerId: OWNER_ID, year: YEAR }, otherYoga);
    expect(json.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  it('rejects a year out of range', async () => {
    const json = await executeRaw(VALIDATION_QUERY, { ownerId: OWNER_ID, year: 40_000 });
    expect(json.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });
});
