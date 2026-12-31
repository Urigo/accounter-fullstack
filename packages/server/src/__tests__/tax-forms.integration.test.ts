import { createHash } from 'node:crypto';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse1214 } from '@accounter/opcn1214-generator';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import * as defaults from '../modules/report-1214/helpers/report-1214-defaults.helper.js';
import * as turnover from '../modules/report-1214/helpers/report-1214-securities-turnover.helper.js';
import { report1214TaxForm } from '../modules/report-1214/helpers/report-1214-tax-form.helper.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The drafts and the final copies of the tax forms through the real application, with form 1214:
 * the two marks, what a final form refuses, the stored file and official form, and the storage
 * itself (no change to a final copy, row-level security). The companies and figures are made up.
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
                throw new Error(`${String(key)} is stubbed in the tax forms test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'tax-forms-owner');
const OWNER_USER_ID = makeUUID('user', 'tax-forms-owner-user');
const OTHER_OWNER_ID = makeUUID('business', 'tax-forms-other-owner');
const OTHER_USER_ID = makeUUID('user', 'tax-forms-other-user');
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const BUSINESS_IDS = [OWNER_ID, OTHER_OWNER_ID];

const YEAR = 2024;
const TABLES = ['tax_form_drafts', 'tax_form_finals'];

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

/** Typed because checks of form 1323 fail, so nothing says that there was no income from abroad */
const noForeignIncome = [
  { code: '290', amount: 0 },
  { code: '299', amount: 0 },
];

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

type Response<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type Cell = {
  cellId: string;
  value: string | null;
  computedValue: string | null;
  overridden: boolean;
  draftComputedValue: string | null;
  changedSinceDraft: boolean;
};
type Report = {
  id: string;
  version: 'DRAFT' | 'FINAL';
  savedDraft: { savedAt: string } | null;
  final: { finalizedAt: string; reason: string | null; fileHash: string } | null;
  profile: { id: string; company: { email: string | null } | null };
  shareholders: Array<{ fullName: string; payrollSalaryMonths1To9: number | null }>;
  companyDbValues: { email: string | null };
  amounts: Array<{ code: string; amount: number }>;
  cells: Cell[];
  validation: { isValid: boolean };
  file: { encodedContent: string; contentHash: string; date: string } | null;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => globalThis.Response | Promise<globalThis.Response> };
let otherYoga: typeof yoga;

async function send<T>(
  query: string,
  variables: Record<string, unknown>,
  app: typeof yoga = yoga,
): Promise<Response<T>> {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { ownerId: OWNER_ID, year: YEAR, ...variables } }),
  });
  return (await response.json()) as Response<T>;
}

async function ok<T>(sent: Promise<Response<T>>): Promise<T> {
  const { data, errors } = await sent;
  expect(errors).toBeUndefined();
  return data!;
}

/** The code and the message of the one error of a refused call */
async function refusal(sent: Promise<Response<unknown>>) {
  const { errors } = await sent;
  expect(errors).toHaveLength(1);
  return { code: errors![0].extensions?.code, message: errors![0].message };
}

const REPORT = /* GraphQL */ `
  query TaxFormReport($ownerId: UUID, $year: Int!, $version: TaxFormVersion!) {
    report1214(ownerId: $ownerId, year: $year, version: $version) {
      id
      version
      savedDraft {
        savedAt
      }
      final {
        finalizedAt
        reason
        fileHash
      }
      profile {
        id
        company {
          email
        }
      }
      shareholders {
        fullName
        payrollSalaryMonths1To9
      }
      companyDbValues {
        email
      }
      amounts {
        code
        amount
      }
      cells {
        cellId
        value
        computedValue
        overridden
        draftComputedValue
        changedSinceDraft
      }
      validation {
        isValid
      }
      file {
        encodedContent
        contentHash
        date
      }
    }
  }
`;
const SIGNED_FORM = /* GraphQL */ `
  query TaxFormSigned($ownerId: UUID, $year: Int!) {
    report1214(ownerId: $ownerId, year: $year, version: FINAL) {
      file {
        formForSignature {
          encodedContent
        }
      }
    }
  }
`;
const UPDATE_PROFILE = /* GraphQL */ `
  mutation TaxFormUpdateProfile($ownerId: UUID, $year: Int!, $input: Report1214ProfileInput!) {
    updateReport1214Profile(ownerId: $ownerId, year: $year, input: $input) {
      id
    }
  }
`;
const SET_SHAREHOLDERS = /* GraphQL */ `
  mutation TaxFormSetShareholders($ownerId: UUID, $year: Int!, $shareholders: [ShareholderInput!]!) {
    setShareholders(ownerId: $ownerId, year: $year, shareholders: $shareholders) {
      id
    }
  }
`;
const COPY_SHAREHOLDERS = /* GraphQL */ `
  mutation TaxFormCopyShareholders($ownerId: UUID, $fromYear: Int!, $toYear: Int!) {
    copyShareholdersFromYear(ownerId: $ownerId, fromYear: $fromYear, toYear: $toYear) {
      id
    }
  }
`;
const SAVE_DRAFT = /* GraphQL */ `
  mutation TaxFormSaveDraft($ownerId: UUID, $year: Int!) {
    saveTaxFormDraft(form: FORM_1214, ownerId: $ownerId, year: $year) {
      id
      savedAt
    }
  }
`;
const FINALIZE = /* GraphQL */ `
  mutation TaxFormFinalize($ownerId: UUID, $year: Int!, $fileDate: TimelessDate!, $fileHash: String!, $reason: String) {
    finalizeTaxForm(
      form: FORM_1214
      ownerId: $ownerId
      year: $year
      fileDate: $fileDate
      fileHash: $fileHash
      reason: $reason
    ) {
      id
      reason
      fileHash
    }
  }
`;

const getReport = async (version: 'DRAFT' | 'FINAL' = 'DRAFT') =>
  (await send<{ report1214: Report }>(REPORT, { version })).data!.report1214;
const updateProfile = (input: Record<string, unknown>, year = YEAR) =>
  send(UPDATE_PROFILE, { input, year });
const setShareholders = (shareholders: Array<Record<string, unknown>>, year = YEAR) =>
  send(SET_SHAREHOLDERS, { shareholders, year });
const saveDraft = (app?: typeof yoga) => send(SAVE_DRAFT, {}, app);
const finalize = (
  file: { contentHash: string; date: string } | null,
  reason?: string,
  app?: typeof yoga,
) =>
  send<{ finalizeTaxForm: { reason: string | null } }>(
    FINALIZE,
    { fileHash: file!.contentHash, fileDate: file!.date, reason },
    app,
  );

async function completeForm() {
  await ok(updateProfile(completeProfile));
  await ok(setShareholders(shareholdersInput));
  return getReport();
}
async function finalForm() {
  const report = await completeForm();
  await ok(finalize(report.file));
  return report;
}
const cellOf = ({ cells }: Report, cellId: string) => cells.find(cell => cell.cellId === cellId);
const isFinal = {
  code: 'REPORT_FINALIZED',
  message: `The form 1214 of ${YEAR} is final, so it can't be changed`,
};

async function withClient<T>(
  fn: (client: PoolClient) => Promise<T>,
  businessId = OWNER_ID,
): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [businessId]);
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

const setBusiness = (columns: Record<string, string | null>) =>
  withClient(async client => {
    for (const [column, value] of Object.entries(columns)) {
      await client.query(`UPDATE ${qualifyTable('businesses')} SET ${column} = $2 WHERE id = $1`, [
        OWNER_ID,
        value,
      ]);
    }
  });

const setLedgerLock = (date: string | null) =>
  withClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $2 WHERE id = $1`, [
      OWNER_ID,
      date,
    ]),
  );

async function removeForms() {
  await withClient(async client => {
    // a final copy refuses a delete: only a superuser can put its trigger aside, as here
    await client.query("SET LOCAL session_replication_role = 'replica'");
    await client.query(`DELETE FROM ${qualifyTable('tax_form_finals')} WHERE owner_id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
    await client.query("SET LOCAL session_replication_role = 'origin'");
    for (const table of ['tax_form_drafts', 'report_1214_profiles', 'shareholders']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [
        BUSINESS_IDS,
      ]);
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await ensureRlsRole(db.getPool(), {
    grants: TABLES.map(table => ({ table, privileges: 'SELECT, INSERT, UPDATE, DELETE' })),
  });
  await withClient(async client => {
    await createOwner(client, OWNER_ID, OWNER_USER_ID, 'Tax forms Ltd', '951400001');
    await createOwner(client, OTHER_OWNER_ID, OTHER_USER_ID, 'Tax forms other owner', null);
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

beforeEach(async () => {
  await removeForms();
  await setLedgerLock(null);
  await setBusiness({
    vat_number: '514000009',
    hebrew_name: 'חברה לדוגמה בע"מ',
    address_hebrew: 'רחוב הרצל 1',
    city: 'תל אביב',
    zip_code: '6100000',
    phone_number: '+972-3-1234567',
    email: 'office@example.com',
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeForms();
  await withClient(async client => {
    await removeOwner(client, OWNER_ID, OWNER_USER_ID);
    await removeOwner(client, OTHER_OWNER_ID, OTHER_USER_ID);
  });
  await dropRlsRole(db.getPool());
});

/** Moves the clock, and nothing else that waits */
const onDay = (day: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T09:00:00Z`) });

describe('the draft', () => {
  it('is saved also while the form has errors and its ledger is locked', async () => {
    await setLedgerLock(`${YEAR}-12-31`);
    expect(await getReport()).toMatchObject({
      version: 'DRAFT',
      savedDraft: null,
      final: null,
      validation: { isValid: false },
      file: null,
    });
    await ok(saveDraft());
    expect((await getReport()).savedDraft).not.toBeNull();
  });

  it('marks a typed value, a value computed differently since, and both', async () => {
    await ok(updateProfile({ company: { email: 'office@example.com' } }));
    await ok(saveDraft());
    expect((await getReport()).cells.some(cell => cell.changedSinceDraft)).toBe(false);

    await setBusiness({ email: 'new@example.com', phone_number: '03-7654321' });
    const report = await getReport();
    // typed: it stays, though it was equal to the computed one
    expect(cellOf(report, 'company.email')).toMatchObject({
      value: 'office@example.com',
      computedValue: 'new@example.com',
      overridden: true,
      draftComputedValue: 'office@example.com',
      changedSinceDraft: true,
    });
    expect(cellOf(report, 'company.phone')).toMatchObject({
      value: '03-7654321',
      overridden: false,
      draftComputedValue: '03-1234567',
      changedSinceDraft: true,
    });

    await ok(saveDraft());
    expect(cellOf(await getReport(), 'company.email')).toMatchObject({
      overridden: true,
      changedSinceDraft: false,
    });
  });

  it('does not mark the other shareholders when one is removed', async () => {
    await completeForm();
    await ok(saveDraft());
    await ok(setShareholders(shareholdersInput.slice(1)));
    const { cells } = await getReport();
    expect(cells.some(({ cellId }) => cellId.startsWith('shareholders[000000018].'))).toBe(true);
    expect(cells.filter(cell => cell.changedSinceDraft)).toEqual([]);
  });

  it('keeps the file of the draft on a later day, until the form changes', async () => {
    onDay('2025-06-01');
    const { file } = await completeForm();
    onDay('2025-06-02');
    expect((await getReport()).file!.contentHash).not.toBe(file!.contentHash);

    onDay('2025-06-01');
    await ok(saveDraft());
    onDay('2025-06-03');
    expect((await getReport()).file).toEqual(file);
    await ok(saveDraft());
    expect((await getReport()).file).toEqual(file);

    await setBusiness({ phone_number: '03-7654321' });
    expect((await getReport()).file!.contentHash).not.toBe(file!.contentHash);
    await setBusiness({ phone_number: '03-1234567' });
    // the file that was transmitted on the first day
    await ok(finalize(file));
    expect((await getReport('FINAL')).file).toEqual(file);
  });
});

describe('the final copy', () => {
  it('holds the form, its file and the official form, whatever changes later', async () => {
    const draft = await completeForm();
    await ok(finalize(draft.file, 'not needed'));
    await setBusiness({ email: 'new@example.com', phone_number: '03-7654321' });

    const final = await getReport('FINAL');
    expect(final).toMatchObject({
      id: `${OWNER_ID}:${YEAR}:final`,
      version: 'FINAL',
      final: { reason: null, fileHash: draft.file!.contentHash },
      validation: { isValid: true },
    });
    for (const part of ['profile', 'shareholders', 'companyDbValues', 'amounts', 'file'] as const) {
      expect(final[part]).toEqual(draft[part]);
    }
    expect(final.cells).toEqual(draft.cells);

    const bytes = Buffer.from(final.file!.encodedContent, 'base64');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(draft.file!.contentHash);
    expect(parse1214(new Uint8Array(bytes)).report.company.phone).toEqual({
      prefix: '03',
      number: '1234567',
    });
    const signed = async () =>
      (
        await ok(
          send<{ report1214: { file: { formForSignature: { encodedContent: string } } } }>(
            SIGNED_FORM,
            {},
          ),
        )
      ).report1214.file.formForSignature.encodedContent;
    const pdf = await signed();
    expect(Buffer.from(pdf, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
    expect(await signed()).toBe(pdf);
  });

  it('refuses every change of the form, and leaves other years open', async () => {
    const { file } = await finalForm();
    const refused = [
      () => updateProfile({ company: { email: 'other@example.com' } }),
      () => setShareholders([]),
      () => saveDraft(),
      () => finalize(file),
    ];
    for (const change of refused) {
      expect(await refusal(change())).toEqual(isFinal);
    }
    await ok(updateProfile(completeProfile, YEAR - 1));
    await ok(setShareholders(shareholdersInput, YEAR - 1));
    expect(
      await refusal(send(COPY_SHAREHOLDERS, { fromYear: YEAR - 1, toYear: YEAR })),
    ).toEqual(isFinal);
    expect((await getReport()).shareholders).toHaveLength(shareholdersInput.length);
  });

  it('is allowed in a year whose ledger is locked', async () => {
    await setLedgerLock(`${YEAR}-12-31`);
    await finalForm();
    expect((await getReport()).final).not.toBeNull();
  });

  it('is refused with errors, or for another file than the one reviewed', async () => {
    expect(await refusal(finalize({ contentHash: 'any', date: '2025-06-01' }))).toMatchObject({
      code: 'TAX_FORM_HAS_ERRORS',
    });
    const { file } = await completeForm();
    await setBusiness({ phone_number: '03-7654321' });
    expect(await refusal(finalize(file))).toMatchObject({
      code: 'TAX_FORM_FILE_CHANGED',
    });
    expect((await getReport()).final).toBeNull();
  });

  it('is refused while the file lacks an amount that failed to compute, until it is typed', async () => {
    // the turnover of code 029 cannot be read
    const failing = vi
      .spyOn(turnover, 'loadReport1214SecuritiesTurnover')
      .mockResolvedValue({
        turnover: null,
        issues: [
          {
            ruleId: turnover.REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverFailed,
            severity: 'warning',
            path: 'amounts["029"]',
            code: '029',
            message: 'A made-up failure',
          },
        ],
      });
    try {
      const { file } = await completeForm();
      expect(await refusal(finalize(file))).toMatchObject({ code: 'TAX_FORM_INCOMPLETE' });
      expect((await getReport()).final).toBeNull();

      await ok(
        updateProfile({
          amountOverrides: [
            ...completeProfile.amountOverrides,
            { code: '029', amount: 0 },
          ],
        }),
      );
      await ok(finalize((await getReport()).file));
    } finally {
      failing.mockRestore();
    }
  });

  it('is made on a later day from the file of the first one, with no draft or a later one', async () => {
    onDay('2025-06-01');
    const { file } = await completeForm();
    onDay('2025-06-02');
    await ok(saveDraft());
    onDay('2025-06-03');
    expect(await refusal(finalize({ ...file!, date: '2025-06-04' }))).toMatchObject({
      code: 'BAD_USER_INPUT',
    });
    expect(await refusal(finalize({ ...file!, date: '2025-06-02' }))).toMatchObject({
      code: 'TAX_FORM_FILE_CHANGED',
    });
    await ok(finalize(file));
    expect((await getReport('FINAL')).file).toEqual(file);
  });

  it('is refused when the form is changed while it is being finalized', async () => {
    const { file } = await completeForm();
    const fill = report1214TaxForm.fillOfficialForm;
    const changing = vi
      .spyOn(report1214TaxForm, 'fillOfficialForm')
      .mockImplementationOnce(async params => {
        await ok(updateProfile({ company: { email: 'other@example.com' } }));
        return fill(params);
      });
    expect((await refusal(finalize(file))).message).toContain('was changed by someone else');
    changing.mockRestore();
    expect((await getReport()).final).toBeNull();
  });

  it('is refused when its data could not be read back', async () => {
    const { file } = await completeForm();
    const unreadable = vi
      .spyOn(defaults, 'form6111TurnoverThreshold')
      .mockReturnValue('not a number' as never);
    try {
      expect((await refusal(finalize(file))).message).toContain('could not be read back');
    } finally {
      unreadable.mockRestore();
    }
    expect((await getReport()).final).toBeNull();
  });

  it('needs a reason before the year ends, and keeps it', async () => {
    onDay(`${YEAR}-12-31`);
    await completeForm();
    await ok(
      updateProfile({ amountOverrides: [...completeProfile.amountOverrides, ...noForeignIncome] }),
    );
    const { file } = await getReport();
    expect(await refusal(finalize(file, '  '))).toMatchObject({
      code: 'BAD_USER_INPUT',
    });
    const { finalizeTaxForm } = await ok(finalize(file, ' Dissolved in May '));
    expect(finalizeTaxForm.reason).toBe('Dissolved in May');
  });

  it('is made once when two people finalize together, and is written to the audit log', async () => {
    const { file } = await completeForm();
    const fileHash = file!.contentHash;
    const results = await Promise.all([finalize(file), finalize(file)]);
    const errors = results.flatMap(({ errors }) => errors ?? []);
    expect(errors.map(({ extensions }) => extensions?.code)).toEqual(['REPORT_FINALIZED']);

    const { rows } = await withClient(client =>
      client.query(
        `SELECT action, user_id, details FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`,
        [OWNER_ID],
      ),
    );
    expect(rows).toEqual([
      {
        action: 'TAX_FORM_FINALIZED',
        user_id: OWNER_USER_ID,
        details: expect.objectContaining({ form: '1214', year: YEAR, fileHash }),
      },
    ]);
  });

  it('is an error to read in a year that has none', async () => {
    expect(await refusal(send(REPORT, { version: 'FINAL' }))).toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('the storage', () => {
  it('refuses to change or delete a final copy, whoever asks', async () => {
    await finalForm();
    for (const statement of [
      `UPDATE ${qualifyTable('tax_form_finals')} SET finalize_reason = 'x' WHERE owner_id = $1`,
      `DELETE FROM ${qualifyTable('tax_form_finals')} WHERE owner_id = $1`,
    ]) {
      await expect(withClient(client => client.query(statement, [OWNER_ID]))).rejects.toThrow(
        /cannot be changed or deleted/,
      );
    }
  });

  it('is closed to another business', async () => {
    const report = await completeForm();
    await ok(saveDraft());
    expect((await refusal(saveDraft(otherYoga))).code).toBe('FORBIDDEN');
    expect((await refusal(finalize(report.file, undefined, otherYoga))).code).toBe('FORBIDDEN');
    await ok(finalize(report.file));

    const countAs = (businessId: string, table: string) =>
      withClient(
        client =>
          runAsRlsRole(client, async () => {
            const { rows } = await client.query<{ count: number }>(
              `SELECT count(*)::int AS count FROM ${qualifyTable(table)}`,
            );
            return rows[0].count;
          }),
        businessId,
      );
    for (const table of TABLES) {
      expect(await countAs(OWNER_ID, table)).toBe(1);
      expect(await countAs(OTHER_OWNER_ID, table)).toBe(0);
    }
    await expect(
      withClient(
        client =>
          runAsRlsRole(client, () =>
            client.query(
              `INSERT INTO ${qualifyTable('tax_form_drafts')} (owner_id, form, year, cells)
               VALUES ($1, '1214', 2023, '{}')`,
              [OWNER_ID],
            ),
          ),
        OTHER_OWNER_ID,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
