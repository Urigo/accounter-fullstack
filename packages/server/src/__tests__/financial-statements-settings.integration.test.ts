import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import type {
  StatementItemRow,
  StatementsSettings,
} from '../modules/financial-statements/helpers/settings.helper.js';
import { starterStatementsSettings } from '../modules/financial-statements/helpers/starter-settings.helper.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The settings of the annual financial statements through the real application: saving and reading
 * them, starting a year from the standard layout linked to the year's dynamic report templates,
 * starting the next year from the first, and who may do any of it. The suite brings its own
 * business and users; the company and its templates are made up.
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
                throw new Error(`${String(key)} is stubbed in the financial statements test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'financial-statements-settings-owner');
const USER_ID = makeUUID('user', 'financial-statements-settings-user');
/** Belongs to no business of the suite's owner: outside its read scope */
const OUTSIDER_ID = makeUUID('user', 'financial-statements-settings-outsider');
const OUTSIDER_BUSINESS_ID = makeUUID('business', 'financial-statements-settings-outsider-business');

const FIRST_YEAR = 2023;
const SECOND_YEAR = 2024;
const BALANCE_SHEET_TEMPLATE = 'Example balance sheet';
const PROFIT_AND_LOSS_TEMPLATE = 'Example profit and loss';

const FIELDS = /* GraphQL */ `
  id
  ownerId
  year
  settings
  inheritFromYear
  balanceSheetTemplateName
  profitAndLossTemplateName
  finalizedAt
  updatedAt
`;

const QUERY = /* GraphQL */ `
  query FinancialStatementsSettingsIntegration($year: Int!, $ownerId: UUID) {
    financialStatementsSettings(year: $year, ownerId: $ownerId) {
      ${FIELDS}
    }
  }
`;

const SAVE = /* GraphQL */ `
  mutation SaveFinancialStatementsSettingsIntegration(
    $year: Int!
    $ownerId: UUID
    $settings: String!
  ) {
    saveFinancialStatementsSettings(year: $year, ownerId: $ownerId, settings: $settings) {
      ${FIELDS}
    }
  }
`;

const INITIALIZE = /* GraphQL */ `
  mutation InitializeFinancialStatementsSettingsIntegration(
    $year: Int!
    $ownerId: UUID
    $fromYear: Int
    $fromStandardLayout: Boolean
  ) {
    initializeFinancialStatementsSettings(
      year: $year
      ownerId: $ownerId
      fromYear: $fromYear
      fromStandardLayout: $fromStandardLayout
    ) {
      ${FIELDS}
    }
  }
`;

const INSERT_TEMPLATE = /* GraphQL */ `
  mutation FinancialStatementsSettingsTemplate($name: String!, $template: String!) {
    insertDynamicReportTemplate(name: $name, template: $template) {
      id
    }
  }
`;

const SET_WORKING_TEMPLATE = /* GraphQL */ `
  mutation FinancialStatementsSettingsWorkingTemplate($input: SetAnnualAuditWorkingTemplateInput!) {
    setAnnualAuditWorkingTemplate(input: $input) {
      id
    }
  }
`;

type SettingsInfo = {
  id: string;
  ownerId: string;
  year: number;
  settings: string | null;
  inheritFromYear: number | null;
  balanceSheetTemplateName: string | null;
  profitAndLossTemplateName: string | null;
  finalizedAt: string | null;
  updatedAt: string | null;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let db: TestDatabase;
let yoga: Yoga;
let outsiderYoga: Yoga;

async function executeRaw<T>(query: string, variables: Record<string, unknown>, app: Yoga = yoga) {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const json = await executeRaw<T>(query, variables);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const read = (year: number, app: Yoga = yoga, ownerId: string | null = OWNER_ID) =>
  executeRaw<{ financialStatementsSettings: SettingsInfo }>(QUERY, { year, ownerId }, app);

const save = (year: number, settings: unknown, app: Yoga = yoga) =>
  executeRaw<{ saveFinancialStatementsSettings: SettingsInfo }>(
    SAVE,
    { year, ownerId: OWNER_ID, settings: JSON.stringify(settings) },
    app,
  );

const initialize = (
  year: number,
  fromYear?: number,
  app: Yoga = yoga,
  fromStandardLayout?: boolean,
) =>
  executeRaw<{ initializeFinancialStatementsSettings: SettingsInfo }>(
    INITIALIZE,
    { year, ownerId: OWNER_ID, fromYear, fromStandardLayout },
    app,
  );

const settingsOf = (info: SettingsInfo | undefined): StatementsSettings =>
  JSON.parse(info!.settings!) as StatementsSettings;

/** The template node ids of every item and note row of a statement, by key. */
function links(rows: StatementsSettings['statements']['balanceSheet']): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const row of rows) {
    if (row.kind === 'item') {
      result[row.key] = row.nodeIds;
      for (const noteRow of row.noteRows ?? []) {
        result[noteRow.key] = noteRow.nodeIds;
      }
    }
  }
  return result;
}

/** The keys of `all` that are linked, with their nodes. */
const linked = (all: Record<string, string[]>): Record<string, string[]> =>
  Object.fromEntries(Object.entries(all).filter(([, nodeIds]) => nodeIds.length > 0));

const heading = (id: string, parent: string | number, hebrewText: string, text = id) => ({
  id,
  parent,
  text,
  droppable: true,
  data: { nodeType: 'synthetic-branch', isOpen: true, hebrewText },
});

/** A small balance sheet tree: the government institutions heading appears under two parents. */
const BALANCE_SHEET_NODES = [
  heading('bs-assets', 0, 'נכסים שוטפים'),
  heading('bs-cash', 'bs-assets', 'מזומנים  ושווי מזומנים '),
  heading('bs-debtors', 'bs-assets', 'חייבים ויתרות חובה'),
  heading('bs-debtors-government', 'bs-debtors', 'מוסדות ממשלתיים'),
  heading('bs-debtors-prepaid', 'bs-debtors', 'הוצאות מראש'),
  heading('bs-liabilities', 0, 'התחייבויות שוטפות'),
  heading('bs-creditors', 'bs-liabilities', 'זכאים ויתרות זכות'),
  heading('bs-creditors-government', 'bs-creditors', 'מוסדות ממשלתיים'),
  heading('bs-equity', 0, 'הון'),
  // two headings of one name: the share capital item is left for a person to link
  heading('bs-share-capital', 'bs-equity', 'הון מניות'),
  heading('bs-share-capital-premium', 'bs-equity', 'הון מניות'),
];

/** A small profit and loss tree, named in the template's own text where it has no Hebrew text. */
const PROFIT_AND_LOSS_NODES = [
  { ...heading('pl-revenues', 0, 'הכנסות'), text: 'Revenues' },
  {
    id: 'pl-research',
    parent: 0,
    text: 'הוצאות מחקר ופיתוח',
    droppable: true,
    data: { nodeType: 'synthetic-branch', isOpen: true },
  },
  heading('pl-research-depreciation', 'pl-research', 'פחת'),
  heading('pl-general', 0, 'הוצאות הנהלה וכלליות'),
  heading('pl-general-depreciation', 'pl-general', 'פחת'),
  heading('pl-general-rent', 'pl-general', 'שכר דירה'),
];

async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [OWNER_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

async function removeOwner() {
  const ids = [OWNER_ID, OUTSIDER_BUSINESS_ID];
  await withOwnerClient(async client => {
    for (const table of [
      'financial_statements',
      'annual_audit_step_status',
      'dynamic_report_templates',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [ids]);
    }
    await client.query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE business_id = ANY($1) OR user_id = ANY($2)`,
      [ids, [USER_ID, OUTSIDER_ID]],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [ids]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [ids],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      ids,
    ]);
  });
}

async function createBusiness(client: PoolClient, businessId: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [businessId, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number, address, city)
     VALUES ($1, 'ISR', $1, '514000009', '1 Example St', 'Exampleville')`,
    [businessId],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [businessId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id, tax_assessing_office)
     VALUES ($1, $1, 'Example office')`,
    [businessId],
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, businessId);
}

async function createOwner() {
  await removeOwner();
  await withOwnerClient(async client => {
    await createBusiness(client, OWNER_ID, 'Example Software Ltd');
    await createBusiness(client, OUTSIDER_BUSINESS_ID, 'Example Outsider Ltd');
    for (const [userId, businessId] of [
      [USER_ID, OWNER_ID],
      [OUTSIDER_ID, OUTSIDER_BUSINESS_ID],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, 'business_owner')`,
        [userId, businessId],
      );
    }
  });
}

/** The two templates, chosen as the first year's working templates (annual audit step 5). */
async function createTemplates() {
  for (const [name, nodes, reportType] of [
    [BALANCE_SHEET_TEMPLATE, BALANCE_SHEET_NODES, 'BALANCE_SHEET'],
    [PROFIT_AND_LOSS_TEMPLATE, PROFIT_AND_LOSS_NODES, 'PROFIT_AND_LOSS'],
  ] as const) {
    await execute(INSERT_TEMPLATE, { name, template: JSON.stringify(nodes) });
    await execute(SET_WORKING_TEMPLATE, {
      input: { ownerId: OWNER_ID, year: FIRST_YEAR, templateName: name, reportType },
    });
  }
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await createOwner();

  const { application, transformedSchema } = await createGraphQLApp(env, db.getPool());
  const yogaFor = (userId: string) =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({
        env,
        pool: db.getPool(),
        rawAuth: { authType: 'devBypass', token: userId },
      }),
    });
  yoga = yogaFor(USER_ID);
  outsiderYoga = yogaFor(OUTSIDER_ID);
  await createTemplates();
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwner();
});

// The tests build on each other, in order: a first year from the standard layout, then the next.
describe('financial statements settings', () => {
  it('reads a year with nothing saved, with the templates it would be built from', async () => {
    const { data, errors } = await read(FIRST_YEAR);
    expect(errors).toBeUndefined();
    expect(data?.financialStatementsSettings).toEqual({
      id: `${OWNER_ID}:${FIRST_YEAR}`,
      ownerId: OWNER_ID,
      year: FIRST_YEAR,
      settings: null,
      inheritFromYear: null,
      balanceSheetTemplateName: BALANCE_SHEET_TEMPLATE,
      profitAndLossTemplateName: PROFIT_AND_LOSS_TEMPLATE,
      finalizedAt: null,
      updatedAt: null,
    });
  });

  it('starts the first year from the standard layout, linked to the templates by name', async () => {
    const { data, errors } = await initialize(FIRST_YEAR);
    expect(errors).toBeUndefined();
    const info = data?.initializeFinancialStatementsSettings;
    expect(info).toMatchObject({
      id: `${OWNER_ID}:${FIRST_YEAR}`,
      inheritFromYear: null,
      balanceSheetTemplateName: BALANCE_SHEET_TEMPLATE,
      profitAndLossTemplateName: PROFIT_AND_LOSS_TEMPLATE,
      finalizedAt: null,
    });
    expect(info?.updatedAt).toEqual(expect.any(String));

    const settings = settingsOf(info);
    expect(linked(links(settings.statements.balanceSheet))).toEqual({
      cash: ['bs-cash'],
      debtors: ['bs-debtors'],
      // one heading of that name under each item: each note row takes its own
      'debtors.government': ['bs-debtors-government'],
      'debtors.prepaidExpenses': ['bs-debtors-prepaid'],
      creditors: ['bs-creditors'],
      'creditors.government': ['bs-creditors-government'],
    });
    expect(linked(links(settings.statements.profitAndLoss))).toEqual({
      revenues: ['pl-revenues'],
      researchAndDevelopment: ['pl-research'],
      'researchAndDevelopment.depreciation': ['pl-research-depreciation'],
      generalAndAdministrative: ['pl-general'],
      'generalAndAdministrative.depreciation': ['pl-general-depreciation'],
      'generalAndAdministrative.rent': ['pl-general-rent'],
    });

    // apart from the links, it is the standard layout
    const unlinked = structuredClone(settings);
    for (const rows of Object.values(unlinked.statements)) {
      for (const row of rows) {
        if (row.kind === 'item') {
          row.nodeIds = [];
          row.noteRows?.forEach(noteRow => (noteRow.nodeIds = []));
        }
      }
    }
    expect(unlinked).toEqual(starterStatementsSettings());

    const saved = await read(FIRST_YEAR);
    expect(saved.data?.financialStatementsSettings).toEqual(info);
  });

  it('refuses to initialize a year that already has settings', async () => {
    const { data, errors } = await initialize(FIRST_YEAR);
    expect(data ?? null).toBeNull();
    expect(errors?.map(error => error.message)).toEqual([
      `The financial statements of ${FIRST_YEAR} already have settings; save changes to them instead of initializing the year again.`,
    ]);
  });

  it('saves changed settings and reads them back', async () => {
    const before = settingsOf((await read(FIRST_YEAR)).data?.financialStatementsSettings);
    const changed: StatementsSettings = {
      ...before,
      templates: { balanceSheet: BALANCE_SHEET_TEMPLATE, profitAndLoss: null },
      notes: before.notes.map(note => ({
        ...note,
        reviewed: true,
        blocks: note.blocks.map(block =>
          block.type === 'text' ? { ...block, body: 'About {{company}} in {{year}}.' } : block,
        ),
      })),
      company: { nameOverride: 'Example Software Ltd' },
      approval: {
        date: '2024-03-31',
        signatories: [{ name: 'Dana Example', title: 'Director' }],
      },
      auditorReport: {
        title: 'Auditor report',
        body: 'We have audited the statements.',
        signerName: 'Example & Co',
        signerTitle: 'Certified public accountants',
        date: '2024-03-31',
      },
      priorOverrides: { cash: { amount: 120_000, remark: 'As signed last year' } },
    };
    (
      changed.statements.balanceSheet.find(row => row.key === 'shareCapital') as StatementItemRow
    ).nodeIds = ['bs-share-capital', 'bs-share-capital-premium'];

    const { data, errors } = await save(FIRST_YEAR, changed);
    expect(errors).toBeUndefined();
    expect(settingsOf(data?.saveFinancialStatementsSettings)).toEqual(changed);
    expect(data?.saveFinancialStatementsSettings.finalizedAt).toBeNull();

    const saved = await read(FIRST_YEAR);
    expect(saved.errors).toBeUndefined();
    expect(saved.data?.financialStatementsSettings).toEqual(data?.saveFinancialStatementsSettings);
    expect(settingsOf(saved.data?.financialStatementsSettings)).toEqual(changed);
  });

  it('saves a year that had no row, without touching the other years', async () => {
    const earlierYear = FIRST_YEAR - 3;
    const { data, errors } = await save(earlierYear, starterStatementsSettings());
    expect(errors).toBeUndefined();
    expect(data?.saveFinancialStatementsSettings).toMatchObject({
      id: `${OWNER_ID}:${earlierYear}`,
      inheritFromYear: null,
      // that year has no annual audit templates
      balanceSheetTemplateName: null,
      profitAndLossTemplateName: null,
    });
    const first = await read(FIRST_YEAR);
    expect(first.data?.financialStatementsSettings.inheritFromYear).toBe(earlierYear);
    expect(settingsOf(first.data?.financialStatementsSettings).company.nameOverride).toBe(
      'Example Software Ltd',
    );
  });

  it("starts the next year from the latest earlier year's settings", async () => {
    const before = await read(SECOND_YEAR);
    expect(before.data?.financialStatementsSettings).toMatchObject({
      settings: null,
      inheritFromYear: FIRST_YEAR,
      // nothing is chosen for the second year in the annual audit
      balanceSheetTemplateName: null,
      profitAndLossTemplateName: null,
    });

    const { data, errors } = await initialize(SECOND_YEAR);
    expect(errors).toBeUndefined();
    const source = settingsOf((await read(FIRST_YEAR)).data?.financialStatementsSettings);
    const copy = settingsOf(data?.initializeFinancialStatementsSettings);

    // the layout, the links, the texts and the signatories carry over
    expect(copy.statements).toEqual(source.statements);
    expect(copy.retainedEarnings).toEqual(source.retainedEarnings);
    expect(copy.company).toEqual(source.company);
    expect(copy.approval.signatories).toEqual(source.approval.signatories);
    expect(copy.notes.map(({ reviewed: _, ...note }) => note)).toEqual(
      source.notes.map(({ reviewed: _, ...note }) => note),
    );
    // what belongs to one year does not
    expect(copy.notes.every(note => !note.reviewed)).toBe(true);
    expect(copy.priorOverrides).toEqual({});
    expect(copy.approval.date).toBeNull();
    expect(copy.auditorReport).toEqual({ ...source.auditorReport, date: null });
    expect(copy.templates).toEqual({ balanceSheet: null, profitAndLoss: null });
    expect(data?.initializeFinancialStatementsSettings).toMatchObject({
      id: `${OWNER_ID}:${SECOND_YEAR}`,
      inheritFromYear: FIRST_YEAR,
    });
    // the first year is as it was
    expect(source.priorOverrides).toEqual({
      cash: { amount: 120_000, remark: 'As signed last year' },
    });
  });

  it('starts a year from the year it is told to, and refuses a year with no settings', async () => {
    const missing = await initialize(SECOND_YEAR + 2, SECOND_YEAR + 5);
    expect(missing.data ?? null).toBeNull();
    expect(missing.errors?.map(error => error.message)).toEqual([
      `No financial statements settings are saved for ${SECOND_YEAR + 5}, so ${SECOND_YEAR + 2} cannot start from them.`,
    ]);

    const earlierYear = FIRST_YEAR - 3;
    const { data, errors } = await initialize(SECOND_YEAR + 2, earlierYear);
    expect(errors).toBeUndefined();
    // the standard layout that was saved for that year, not the latest year's
    expect(settingsOf(data?.initializeFinancialStatementsSettings)).toEqual(
      starterStatementsSettings(),
    );
    expect(data?.initializeFinancialStatementsSettings.inheritFromYear).toBe(SECOND_YEAR);
  });

  it('starts a year from the standard layout although an earlier year has settings, when asked to', async () => {
    // an earlier year whose settings are not the standard ones
    const changed = starterStatementsSettings();
    changed.statements.balanceSheet[0]!.label = 'Invented heading';
    expect((await save(SECOND_YEAR + 3, changed)).errors).toBeUndefined();

    const both = await initialize(SECOND_YEAR + 4, SECOND_YEAR + 3, yoga, true);
    expect(both.data ?? null).toBeNull();
    expect(both.errors?.map(error => error.message)).toEqual([
      `The financial statements of ${SECOND_YEAR + 4} can start from the settings of ${SECOND_YEAR + 3} or from the standard layout, not from both; send fromYear or fromStandardLayout.`,
    ]);

    const { data, errors } = await initialize(SECOND_YEAR + 4, undefined, yoga, true);
    expect(errors).toBeUndefined();
    expect(data?.initializeFinancialStatementsSettings.inheritFromYear).toBe(SECOND_YEAR + 3);
    expect(settingsOf(data?.initializeFinancialStatementsSettings)).toEqual(
      starterStatementsSettings(),
    );
  });

  it('refuses invalid settings with a sentence for each problem, and saves nothing', async () => {
    const before = (await read(SECOND_YEAR)).data?.financialStatementsSettings;
    const invalid = settingsOf(before);
    invalid.retainedEarnings!.profitKey = 'cash';
    invalid.priorOverrides = { missingRow: { amount: 500, remark: '' } };

    const refused = await save(SECOND_YEAR, invalid);
    expect(refused.data ?? null).toBeNull();
    expect(refused.errors).toHaveLength(1);
    expect(refused.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(refused.errors?.[0]?.message.split('\n')).toEqual([
      'The retained earnings movement takes the year\'s result from "cash", which is not an item, a subtotal or a total of the profit and loss.',
      'The prior-year override "missingRow" does not name an item, a note row, a subtotal or a total of the statements.',
    ]);

    const misshapen = await save(SECOND_YEAR, { ...settingsOf(before), comparatives: 'always' });
    expect(misshapen.errors?.[0]?.message).toMatch(
      /^The financial statements settings are not valid at "comparatives": /,
    );

    const notJson = await executeRaw(SAVE, {
      year: SECOND_YEAR,
      ownerId: OWNER_ID,
      settings: '{"version": 1',
    });
    expect(notJson.errors?.map(error => error.message)).toEqual([
      'The financial statements settings are not valid JSON.',
    ]);

    const outOfRange = await save(1492, settingsOf(before));
    expect(outOfRange.errors?.map(error => error.message)).toEqual([
      'Invalid year 1492: financial statements are kept for the years 1990 to 2100.',
    ]);

    expect((await read(SECOND_YEAR)).data?.financialStatementsSettings).toEqual(before);
  });

  it('refuses a caller outside the business, to read or to write', async () => {
    const before = (await read(FIRST_YEAR)).data?.financialStatementsSettings;

    const readByOutsider = await read(FIRST_YEAR, outsiderYoga);
    expect(readByOutsider.data ?? null).toBeNull();
    expect(readByOutsider.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const savedByOutsider = await save(FIRST_YEAR, starterStatementsSettings(), outsiderYoga);
    expect(savedByOutsider.data ?? null).toBeNull();
    expect(savedByOutsider.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const startedByOutsider = await initialize(SECOND_YEAR + 1, undefined, outsiderYoga);
    expect(startedByOutsider.data ?? null).toBeNull();
    expect(startedByOutsider.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // with no business named, the outsider reads their own, which has nothing
    const own = await read(FIRST_YEAR, outsiderYoga, null);
    expect(own.errors).toBeUndefined();
    expect(own.data?.financialStatementsSettings).toMatchObject({
      id: `${OUTSIDER_BUSINESS_ID}:${FIRST_YEAR}`,
      settings: null,
      inheritFromYear: null,
    });

    expect((await read(FIRST_YEAR)).data?.financialStatementsSettings).toEqual(before);
    expect((await read(SECOND_YEAR + 1)).data?.financialStatementsSettings.settings).toBeNull();
  });
});
