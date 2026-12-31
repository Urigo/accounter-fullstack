import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { PriceIndexesProvider } from '../modules/price-indexes/providers/price-indexes.provider.js';
import { Report1322Provider } from '../modules/report-1322/providers/report-1322.provider.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Forms 1322 and 1325 through the real application: from the bank's executions in the database to
 * the forms, the typed values and the two rules, the ledger lock, finalizing, and the row-level
 * security of the two tables. The company, the securities and the trades are made up.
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
                throw new Error(`${String(key)} is stubbed in the forms 1322 test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'report-1322-owner');
const USER_ID = makeUUID('user', 'report-1322-user');
const EMPLOYEE_ID = makeUUID('user', 'report-1322-employee');
const OUTSIDER_BUSINESS_ID = makeUUID('business', 'report-1322-outsider-business');
const OUTSIDER_ID = makeUUID('user', 'report-1322-outsider');
const BUSINESS_IDS = [OWNER_ID, OUTSIDER_BUSINESS_ID];
const USER_IDS = [USER_ID, EMPLOYEE_ID, OUTSIDER_ID];
const TABLES = ['report_1322_finals', 'report_1322_profiles'];

const YEAR = 2025;
/** The consumer price index rose by 5% between every purchase and its sale */
const INDEX_RATIO = 1.05;

const LOCAL = { security: '7000001', isin: 'IL0000000001', country: 'IL' };
const FOREIGN = { security: '7000002', isin: 'US0000000001', country: 'US' };

const FIELDS = /* GraphQL */ `
  id
  year
  status
  finalizedAt
  finalizeReason
  differsFromFinal
  companyName
  taxRate
  withholdingRule
  foreignAssetRule
  salesTotal
  annualTurnover
  nonTradedSaleCount
  nonTradedTurnover
  lossesCarriedForward
  taxReportComparison { taxReportResult nonTraded commissions inflation formsResult difference }
  checks { key status message details }
  changedCells { cellId value }
  unusedCells
  forms {
    id
    key
    foreignAsset
    period
    transactionSymbol
    withholdingAccounts { bankNumber branchNumber accountNumber }
    forms867Count
    totalRealGain
    totalLoss
    gain
    currentLossOffset
    carriedLossOffset
    taxableIncome
    salesTotal
    lossesCarriedForward
    overridden
    rows {
      id
      rowId
      saleId
      quantity
      purchaseDate
      originalPrice
      indexRatio
      adjustedPrice
      saleDate
      consideration
      realGain
      loss
      overridden
    }
  }
`;
const QUERY = /* GraphQL */ `
  query Report1322Test($ownerId: UUID, $year: Int!, $version: Report1322Version) {
    report1322(ownerId: $ownerId, year: $year, version: $version) { ${FIELDS} }
  }
`;
const UPDATE = /* GraphQL */ `
  mutation Report1322UpdateTest($ownerId: UUID, $year: Int!, $input: UpdateReport1322Input!) {
    updateReport1322(ownerId: $ownerId, year: $year, input: $input) { ${FIELDS} }
  }
`;
const FORM_1214 = /* GraphQL */ `
  query Report1322Form1214Test($year: Int!) {
    report1214(year: $year) { validation { warnings { ruleId message } } }
  }
`;
const FINALIZE = /* GraphQL */ `
  mutation Report1322FinalizeTest($year: Int!, $reason: String) {
    finalizeReport1322(year: $year, reason: $reason) { ${FIELDS} }
  }
`;

type Row = {
  id: string;
  rowId: string;
  saleId: string;
  purchaseDate: string | null;
  originalPrice: number | null;
  consideration: number | null;
  realGain: number | null;
  loss: number | null;
  overridden: string[];
};
type Form = {
  key: string;
  gain: number;
  currentLossOffset: number;
  carriedLossOffset: number;
  taxableIncome: number;
  salesTotal: number;
  lossesCarriedForward: number;
  overridden: string[];
  rows: Row[];
};
type Report = {
  status: 'DRAFT' | 'FINAL';
  finalizedAt: string | null;
  finalizeReason: string | null;
  differsFromFinal: boolean | null;
  withholdingRule: string;
  salesTotal: number;
  annualTurnover: number;
  nonTradedSaleCount: number;
  nonTradedTurnover: number;
  lossesCarriedForward: number;
  taxReportComparison: Record<string, number> | null;
  changedCells: { cellId: string; value: string }[];
  unusedCells: string[];
  forms: Form[];
  checks: { key: string; status: string; message: string; details: string[] }[];
};
type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let yoga: Yoga;
let employeeYoga: Yoga;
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

async function refusal(query: string, variables: Record<string, unknown>, app: Yoga = yoga) {
  const json = await executeRaw(query, variables, app);
  expect(json.errors?.length).toBeGreaterThan(0);
  return json.errors![0].message;
}

const read = (version: 'DRAFT' | 'FINAL' = 'DRAFT') =>
  execute<{ report1322: Report | null }>(QUERY, { year: YEAR, version }).then(
    data => data.report1322,
  );
const draft = async () => (await read())!;
const update = (input: Record<string, unknown>) =>
  execute<{ updateReport1322: Report }>(UPDATE, { year: YEAR, input }).then(
    data => data.updateReport1322,
  );
const typed = (cellId: string, value: string | null) => update({ cells: [{ cellId, value }] });
const finalize = (reason?: string) =>
  execute<{ finalizeReport1322: Report }>(FINALIZE, { year: YEAR, reason }).then(
    data => data.finalizeReport1322,
  );

const formOf = (report: Report, key: string) => {
  const form = report.forms.find(candidate => candidate.key === key);
  expect(form, `form ${key}`).toBeDefined();
  return form!;
};
const checkOf = (report: Report, key: string) => report.checks.find(check => check.key === key);

async function withClient<T>(
  fn: (client: PoolClient) => Promise<T>,
  businessId: string = OWNER_ID,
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

const setLedgerLock = (date: string | null) =>
  withClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $2 WHERE id = $1`, [
      OWNER_ID,
      date,
    ]),
  );

async function removeForms() {
  await withClient(async client => {
    for (const table of TABLES) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [
        BUSINESS_IDS,
      ]);
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
  });
}

async function removeBusinesses() {
  await removeForms();
  await withClient(async client => {
    for (const table of ['poalim_securities_transactions', 'corporate_tax_variables']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [
        BUSINESS_IDS,
      ]);
    }
    await client.query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE business_id = ANY($1) OR user_id = ANY($2)`,
      [BUSINESS_IDS, USER_IDS],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
    // the securities, then the businesses themselves
    for (const table of ['businesses', 'financial_entities']) {
      await client.query(
        `DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1) AND id <> ALL($1)`,
        [BUSINESS_IDS],
      );
    }
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [BUSINESS_IDS],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      BUSINESS_IDS,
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
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number)
     VALUES ($1, 'ISR', $1, '514000009')`,
    [businessId],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [businessId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
    [businessId],
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, businessId, { ledger_lock: null });
}

/** The business ingestion creates for a security: a sale's purchases are looked up through it */
async function createSecurity(client: PoolClient, { security, isin, country }: typeof LOCAL) {
  const id = makeUUID('business', `report-1322-security-${security}`);
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, 'Made-up security', 'business', $2)`,
    [id, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
    [id, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_securities')} (id, owner_id, isin, issuer_country_code)
     VALUES ($1, $2, $3, $4)`,
    [id, OWNER_ID, isin, country],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('security_identifiers')}
       (owner_id, business_id, identifier_type, identifier_value)
     VALUES ($1, $2, 'POALIM_SECURITY_KEY', $3)`,
    [OWNER_ID, id, security],
  );
}

let occurrence = 0;
async function insertTrade(
  client: PoolClient,
  security: typeof LOCAL,
  type: 'קניה' | 'מכירה',
  date: string,
  units: number,
  shekels: number,
  commission: number,
): Promise<string> {
  occurrence += 1;
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO ${qualifyTable('poalim_securities_transactions')} (
       owner_id, bank_number, branch_number, account_number, security, isin, symbol, eng_name,
       issuer_country_code, trade_date, value_date, trade_type, transaction_type, nv, trade_price,
       trade_gross_value_trade_currency, net_value_trade_currency, net_value_nis, trade_currency,
       settlement_currency, commissions_currency, trade_commission_value_nis,
       is_cancel_transaction, occurrence
     ) VALUES ($1, 12, 600, 100000, $2, $3, $2, 'Made-up security', $4, $5, $5, $6, $6, $7, $8,
               $9, $9, $9, 'שקל חדש', 'שקל חדש', 'שקל חדש', $10, 'לא', $11)
     RETURNING id`,
    [
      OWNER_ID,
      security.security,
      security.isin,
      security.country,
      date,
      type,
      units,
      shekels / units,
      shekels,
      commission,
      occurrence,
    ],
  );
  return rows[0].id;
}

/** The ids of the two sales */
let localSale: string;
let foreignSale: string;

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await ensureRlsRole(db.getPool(), {
    grants: TABLES.map(table => ({ table, privileges: 'SELECT, INSERT, UPDATE, DELETE' })),
  });
  // the index table is shared by every suite, so the index is given here; how one is looked up is
  // tested with the provider
  vi.spyOn(PriceIndexesProvider.prototype, 'linkAmount').mockImplementation(async amount => {
    const index = { period: '2025-01-01' };
    return {
      ratio: INDEX_RATIO,
      linkedAmount: amount * INDEX_RATIO,
      fromIndex: index,
      toIndex: index,
    } as unknown as Awaited<ReturnType<PriceIndexesProvider['linkAmount']>>;
  });

  vi.spyOn(PriceIndexesProvider.prototype, 'getMissingKnownPeriod').mockResolvedValue(null);

  await removeBusinesses();
  await withClient(async client => {
    await createBusiness(client, OWNER_ID, 'Forms Example Ltd');
    await createBusiness(client, OUTSIDER_BUSINESS_ID, 'Forms Outsider Ltd');
    for (const [userId, businessId, role] of [
      [USER_ID, OWNER_ID, 'business_owner'],
      [EMPLOYEE_ID, OWNER_ID, 'employee'],
      [OUTSIDER_ID, OUTSIDER_BUSINESS_ID, 'business_owner'],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, $3)`,
        [userId, businessId, role],
      );
    }
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, '2000-01-01', 7.5, 23, $1)`,
      [OWNER_ID],
    );

    await createSecurity(client, LOCAL);
    await createSecurity(client, FOREIGN);
    await insertTrade(client, LOCAL, 'קניה', '2024-02-01', 100, 1000, 10);
    await insertTrade(client, LOCAL, 'קניה', '2024-06-03', 100, 1200, 12);
    localSale = await insertTrade(client, LOCAL, 'מכירה', '2025-03-10', 150, 2400, 24);
    await insertTrade(client, FOREIGN, 'קניה', '2024-05-01', 10, 5000, 0);
    foreignSale = await insertTrade(client, FOREIGN, 'מכירה', '2025-09-09', 10, 4000, 0);
    // shows that the bank's data goes past the end of the year
    await insertTrade(client, LOCAL, 'קניה', '2026-01-05', 1, 12, 0);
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
  yoga = yogaFor(USER_ID);
  employeeYoga = yogaFor(EMPLOYEE_ID);
  outsiderYoga = yogaFor(OUTSIDER_ID);
});

beforeEach(async () => {
  await removeForms();
  await setLedgerLock(null);
});

afterAll(async () => {
  vi.restoreAllMocks();
  if (!db) {
    return;
  }
  await removeBusinesses();
  await dropRlsRole(db.getPool());
});

describe('the computed forms', () => {
  it('has a line per purchase a sale drew on, with commissions in the prices', async () => {
    const report = await draft();

    expect(report).toMatchObject({
      status: 'DRAFT',
      companyName: 'Forms Example Ltd',
      // the regular rate, not the reduced one
      taxRate: 23,
      withholdingRule: 'BY_SALE',
      foreignAssetRule: 'BY_ISSUER',
      differsFromFinal: null,
      salesTotal: 6400,
      annualTurnover: 6400,
    });
    expect(report.forms.map(form => form.key)).toEqual(['LOCAL-H1', 'FOREIGN-H2']);

    // 150 units: the first purchase whole, and half of the second. The sale's commission of 24 is
    // split by consideration, 16 and 8; half of the second purchase's 12 is 6
    expect(formOf(report, 'LOCAL-H1').rows).toMatchObject([
      {
        saleId: localSale,
        quantity: 100,
        purchaseDate: '2024-02-01',
        originalPrice: 1010,
        indexRatio: INDEX_RATIO,
        saleDate: '2025-03-10',
        consideration: 1584,
        loss: 0,
      },
      {
        saleId: localSale,
        quantity: 50,
        purchaseDate: '2024-06-03',
        originalPrice: 606,
        consideration: 792,
        loss: 0,
      },
    ]);
    // a loss is the whole difference: the index does not add to it
    expect(formOf(report, 'FOREIGN-H2').rows).toMatchObject([
      { saleId: foreignSale, originalPrice: 5000, consideration: 4000, realGain: 0, loss: 1000 },
    ]);
  });

  it("offsets the year's losses against its gains and carries the rest forward", async () => {
    const report = await draft();
    const local = formOf(report, 'LOCAL-H1');
    const [first, second] = local.rows;

    // 1584 - 1010 × 1.05 and 792 - 606 × 1.05, each from a rounded adjusted price
    expect(Math.abs(first.realGain! - 523.5)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(second.realGain! - 155.7)).toBeLessThanOrEqual(0.5);
    const gain = first.realGain! + second.realGain!;
    expect(local).toMatchObject({ gain, currentLossOffset: gain, taxableIncome: 0 });
    expect(report.lossesCarriedForward).toBe(1000 - gain);
    expect(checkOf(report, 'losses')?.status).toBe('PASS');
    expect(checkOf(report, 'rows-complete')?.status).toBe('PASS');
    expect(checkOf(report, 'sales-read')).toMatchObject({ status: 'PASS', details: [] });
    expect(checkOf(report, 'accountant-answers')?.status).toBe('INFO');
  });

  it('explains its distance from the tax report', async () => {
    const report = await draft();
    const result = report.forms
      .flatMap(form => form.rows)
      .reduce((total, row) => total + row.realGain! - row.loss!, 0);
    expect(report.taxReportComparison).toEqual({
      // the sales have no ledger here
      taxReportResult: 0,
      nonTraded: 0,
      commissions: 40,
      // (1584 - 1010) + (792 - 606) + (4000 - 5000), less the real result
      inflation: -240 - result,
      formsResult: result,
      // what the ledger lacks: the sales less the purchases, before commissions
      difference: -200,
    });
  });

  it('is closed to employees and to other businesses', async () => {
    const variables = { year: YEAR, ownerId: OWNER_ID };
    await refusal(QUERY, variables, employeeYoga);
    await refusal(QUERY, variables, outsiderYoga);
    await refusal(UPDATE, { ...variables, input: {} }, employeeYoga);
    await refusal(UPDATE, { ...variables, input: {} }, outsiderYoga);
    await refusal(FINALIZE, { year: YEAR, reason: 'test' }, employeeYoga);
  });

  it('refuses a year the forms are not kept for', async () => {
    expect(await refusal(QUERY, { year: 1999 })).toContain('Invalid year 1999');
  });
});

describe('typed values', () => {
  it('computes with a typed value, keeps earlier ones, and goes back when it is cleared', async () => {
    const before = await draft();
    const [row] = formOf(before, 'LOCAL-H1').rows;
    const cellId = `row:${row.rowId}:originalPrice`;

    const after = await typed(cellId, '500');
    expect(formOf(after, 'LOCAL-H1').rows[0]).toMatchObject({
      originalPrice: 500,
      adjustedPrice: 525,
      realGain: 1584 - 525,
      overridden: ['originalPrice'],
    });

    const withBoth = await typed('form:LOCAL-H1:63', '7');
    expect(formOf(withBoth, 'LOCAL-H1')).toMatchObject({
      carriedLossOffset: 7,
      overridden: ['63'],
    });
    expect(formOf(withBoth, 'LOCAL-H1').rows[0].originalPrice).toBe(500);

    await typed(cellId, null);
    await typed('form:LOCAL-H1:63', null);
    expect(await draft()).toEqual(before);
  });

  it('keeps both of two values saved at the same time', async () => {
    const { rows } = formOf(await draft(), 'LOCAL-H1');
    await Promise.all(
      rows.map((row, index) => typed(`row:${row.rowId}:originalPrice`, String(500 + index))),
    );
    expect(formOf(await draft(), 'LOCAL-H1').rows.map(row => row.originalPrice)).toEqual([
      500, 501,
    ]);
  });

  it('moves sales between forms by the rules, and one sale by hand', async () => {
    const withheld = await update({ withholdingRule: 'ALL_WITHHELD', foreignAssetRule: 'NONE_FOREIGN' });
    expect(withheld.forms).toMatchObject([
      {
        key: 'LOCAL-WITHHELD',
        transactionSymbol: 60,
        salesTotal: 6400,
        withholdingAccounts: [{ bankNumber: 12, branchNumber: 600, accountNumber: 100_000 }],
      },
    ]);
    // the number of forms 867 is for a person to type
    expect(checkOf(withheld, 'withholding-forms')?.status).toBe('FAIL');

    const moved = await typed(`sale:${localSale}:withheld`, 'false');
    expect(moved.forms.map(form => form.key).sort()).toEqual(['LOCAL-H1', 'LOCAL-WITHHELD']);
  });

  it('leaves out the sales of a security marked as not traded', async () => {
    const mark = (isTradable: boolean) =>
      withClient(client =>
        client.query(
          `UPDATE ${qualifyTable('businesses_securities')} SET is_tradable = $2
           WHERE owner_id = $1 AND isin = $3`,
          [OWNER_ID, isTradable, FOREIGN.isin],
        ),
      );
    await mark(false);
    try {
      const report = await draft();
      expect(report.forms.every(form => form.key.startsWith('LOCAL-'))).toBe(true);
      expect(report).toMatchObject({
        salesTotal: 2400,
        annualTurnover: 2400,
        nonTradedSaleCount: 1,
        nonTradedTurnover: 4000,
      });
      expect(checkOf(report, 'not-traded')).toMatchObject({ status: 'INFO' });
      expect(checkOf(report, 'not-traded')!.details).toHaveLength(1);
    } finally {
      await mark(true);
    }
    expect(await draft()).toMatchObject({ salesTotal: 6400, nonTradedSaleCount: 0 });
  });

  it('flags a typed price once an older purchase takes some of its units', async () => {
    const [row] = formOf(await draft(), 'FOREIGN-H2').rows;
    const cellId = `row:${row.rowId}:originalPrice`;
    expect((await typed(cellId, '4500')).changedCells).toEqual([]);

    const older = await withClient(client =>
      insertTrade(client, FOREIGN, 'קניה', '2024-03-01', 6, 1800, 0),
    );
    try {
      const after = await draft();
      // 6 of the 10 units now come from the older purchase
      expect(formOf(after, 'FOREIGN-H2').rows).toMatchObject([
        { quantity: 6, originalPrice: 1800 },
        { quantity: 4, originalPrice: 4500 },
      ]);
      expect(after.changedCells).toEqual([{ cellId, value: '4500' }]);
      expect(checkOf(after, 'changed-values')).toMatchObject({ status: 'FAIL' });
      expect(checkOf(after, 'changed-values')!.details[0]).toContain(
        'typed as 4500 over 5000 for 10 units, and now comes to 2000 for 4 units',
      );
      expect(await refusal(FINALIZE, { year: YEAR })).toContain('changed-values');

      const confirmed = await typed(cellId, '4500');
      expect(confirmed.changedCells).toEqual([]);
      expect(checkOf(confirmed, 'changed-values')?.status).toBe('PASS');
    } finally {
      await withClient(client =>
        client.query(`DELETE FROM ${qualifyTable('poalim_securities_transactions')} WHERE id = $1`, [
          older,
        ]),
      );
    }
  });

  it('names the typed values that nothing uses, which can be cleared', async () => {
    const cellId = 'form:LOCAL-WITHHELD:forms867Count';
    expect((await typed(cellId, '1')).unusedCells).toEqual([cellId]);
    expect((await typed(cellId, null)).unusedCells).toEqual([]);
  });

  it('refuses a cell the forms do not have and a value the cell cannot take', async () => {
    expect(
      await refusal(UPDATE, { year: YEAR, input: { cells: [{ cellId: 'form:X:63', value: '1' }] } }),
    ).toContain('no cell "form:X:63"');
    expect(
      await refusal(UPDATE, {
        year: YEAR,
        input: { cells: [{ cellId: 'form:LOCAL-H1:63', value: '-1' }] },
      }),
    ).toContain('is not an amount');
  });

  it('takes a change in a year whose ledger is locked', async () => {
    await setLedgerLock('2025-12-31');
    const changed = await typed('form:LOCAL-H1:63', '7');
    expect(formOf(changed, 'LOCAL-H1').carriedLossOffset).toBe(7);
    const cleared = await typed('form:LOCAL-H1:63', null);
    expect(formOf(cleared, 'LOCAL-H1').carriedLossOffset).toBe(0);
    expect((await update({ withholdingRule: 'ALL_WITHHELD' })).withholdingRule).toBe(
      'ALL_WITHHELD',
    );
  });
});

describe('finalizing', () => {
  it('stores one copy, which nothing changes afterwards', async () => {
    expect(await read('FINAL')).toBeNull();
    const before = await draft();

    const final = await finalize();
    expect(final).toMatchObject({ status: 'FINAL', finalizeReason: null, differsFromFinal: null });
    expect(final.finalizedAt).not.toBeNull();
    expect(await draft()).toMatchObject({ status: 'DRAFT', differsFromFinal: false });

    const refused = "are final, so their values can't be changed";
    const cells = [{ cellId: 'form:LOCAL-H1:63', value: '7' }];
    expect(await refusal(UPDATE, { year: YEAR, input: { cells } })).toContain(refused);
    expect(
      await refusal(UPDATE, { year: YEAR, input: { withholdingRule: 'ALL_WITHHELD' } }),
    ).toContain(refused);
    expect(await refusal(FINALIZE, { year: YEAR, reason: 'Again' })).toContain(
      "are already final, and can't be finalized again",
    );
    expect(await draft()).toMatchObject({ withholdingRule: 'BY_SALE', differsFromFinal: false });

    const stored = (await read('FINAL'))!;
    expect(formOf(stored, 'LOCAL-H1').carriedLossOffset).toBe(0);
    expect(stored.forms.map(form => form.salesTotal)).toEqual(
      before.forms.map(form => form.salesTotal),
    );
  });

  it('is refused, whatever the reason, while the file of form 1214 cannot take a form', async () => {
    // eleven digits, one more than the file has room for
    await update({ cells: [{ cellId: 'form:LOCAL-H1:63', value: '10000000000' }] });
    expect(await refusal(FINALIZE, { year: YEAR, reason: 'As it is' })).toContain(
      "Form 1322 of assets in Israel, January to June of 2025 can't be finalized",
    );
    expect(await read('FINAL')).toBeNull();
  });

  it('needs a reason when a check fails, and logs who finalized what', async () => {
    await update({ withholdingRule: 'ALL_WITHHELD' });
    expect(await refusal(FINALIZE, { year: YEAR })).toContain('withholding-forms');
    expect(await refusal(FINALIZE, { year: YEAR, reason: '  ' })).toContain('withholding-forms');

    const final = await finalize('The forms 867 are on their way');
    expect(final.finalizeReason).toBe('The forms 867 are on their way');

    const { rows: logs } = await withClient(client =>
      client.query<{ action: string }>(
        `SELECT action FROM ${qualifyTable('audit_logs')}
         WHERE business_id = $1 ORDER BY created_at`,
        [OWNER_ID],
      ),
    );
    expect(logs.map(log => log.action)).toEqual(['REPORT_1322_FINALIZED']);
    const { rows: finals } = await withClient(client =>
      client.query(
        `SELECT finalized_by FROM ${qualifyTable('report_1322_finals')} WHERE owner_id = $1`,
        [OWNER_ID],
      ),
    );
    expect(finals).toEqual([{ finalized_by: USER_ID }]);
  });

  it('is allowed in a locked year', async () => {
    await setLedgerLock('2025-12-31');
    expect(await finalize()).toMatchObject({ status: 'FINAL' });
  });

  it('is refused when someone finalized the year after it was first looked at', async () => {
    await finalize('The first one');
    const getFinal = vi.spyOn(Report1322Provider.prototype, 'getFinal');
    // what the second one saw before the first was stored
    getFinal.mockResolvedValueOnce(undefined);
    try {
      expect(await refusal(FINALIZE, { year: YEAR, reason: 'The second one' })).toContain(
        'changed or finalized by someone else meanwhile',
      );
    } finally {
      getFinal.mockRestore();
    }
    expect((await read('FINAL'))!.finalizeReason).toBe('The first one');
  });

  it('is refused for a year with nothing on it', async () => {
    expect(await refusal(FINALIZE, { year: 2024, reason: 'Nothing there' })).toContain(
      'There are no forms 1322 of 2024',
    );
  });
});

describe('form 1214', () => {
  it('takes the final copy of the forms once there is one, and the computed ones before', async () => {
    const rules = async () => {
      const { report1214 } = await execute<{
        report1214: { validation: { warnings: { ruleId: string; message: string }[] } };
      }>(FORM_1214, { year: YEAR });
      return report1214.validation.warnings
        .filter(({ ruleId }) => ruleId.startsWith('accounter.capitalGains.'))
        .map(({ ruleId }) => ruleId.split('.').at(-1));
    };
    expect(await rules()).toEqual(['securitiesFormsNotFinal']);
    // the sales of the forms are the turnover of code 029, until one is typed over
    await update({ cells: [{ cellId: 'form:LOCAL-H1:56', value: '7' }] });
    expect(await rules()).toEqual([
      'securitiesFormsNotFinal',
      'securitiesFormsUnchecked',
      'securitiesFormsTurnoverDiffers',
    ]);
    await finalize('The accountant looked at the forms');
    expect(await rules()).toEqual(['securitiesFormsUnchecked', 'securitiesFormsTurnoverDiffers']);
  });
});

describe('row-level security', () => {
  it('hides the forms of a business from another one, and refuses its writes', async () => {
    await typed('form:LOCAL-H1:63', '7');
    await finalize('Only the storage matters here');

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
      expect(await countAs(OUTSIDER_BUSINESS_ID, table)).toBe(0);
    }
    await expect(
      withClient(
        client =>
          runAsRlsRole(client, () =>
            client.query(
              `INSERT INTO ${qualifyTable('report_1322_profiles')} (owner_id, year) VALUES ($1, 2024)`,
              [OWNER_ID],
            ),
          ),
        OUTSIDER_BUSINESS_ID,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
