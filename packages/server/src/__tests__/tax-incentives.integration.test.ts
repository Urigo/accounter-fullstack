import { createRequire } from 'node:module';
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
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Tax incentive regimes API end to end: insert / update / delete, `AdminBusiness.taxIncentiveRegimes`
 * and `taxIncentivesForYear` through the real application (`createGraphQLApp`) with dev-bypass
 * identities, the same-regime overlap constraint, tenant isolation and the table's RLS policy under
 * a non-superuser role.
 */

// See timeless-dates.integration.test.ts: keep graphql in one (CommonJS) realm with graphql-modules
vi.mock('graphql', () => createRequire(import.meta.url)('graphql'));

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
                throw new Error(`${String(key)} is stubbed in the tax incentives test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'tax-incentives-owner');
const USER_ID = makeUUID('user', 'tax-incentives-user');
/** A second tenant that must not see or change the first one's regimes */
const OTHER_OWNER_ID = makeUUID('business', 'tax-incentives-other-owner');
const OTHER_USER_ID = makeUUID('user', 'tax-incentives-other-user');
/** Member of the owner, but only an `employee` of the other owner */
const WEAK_MEMBER_USER_ID = makeUUID('user', 'tax-incentives-weak-member');

const REGIME_FIELDS = /* GraphQL */ `
  id
  ownerId
  regime
  isIndustrial
  developmentArea
  fromYear
  toYear
  electionYear
  form908FiledOn
  noticeDate
  taxRulingReference
`;

const INSERT = /* GraphQL */ `
  mutation InsertRegime($ownerId: UUID, $input: TaxIncentiveRegimeInput!) {
    insertTaxIncentiveRegime(ownerId: $ownerId, input: $input) { ${REGIME_FIELDS} }
  }
`;
const UPDATE = /* GraphQL */ `
  mutation UpdateRegime($ownerId: UUID, $id: UUID!, $input: TaxIncentiveRegimeInput!) {
    updateTaxIncentiveRegime(ownerId: $ownerId, id: $id, input: $input) { ${REGIME_FIELDS} }
  }
`;
const DELETE = /* GraphQL */ `
  mutation DeleteRegime($ownerId: UUID, $id: UUID!) {
    deleteTaxIncentiveRegime(ownerId: $ownerId, id: $id)
  }
`;
const ADMIN_BUSINESS = /* GraphQL */ `
  query AdminBusinessRegimes($id: UUID!) {
    adminBusiness(id: $id) {
      id
      taxIncentiveRegimes { ${REGIME_FIELDS} }
    }
  }
`;
const FOR_YEAR = /* GraphQL */ `
  query TaxIncentivesForYear($ownerId: UUID, $year: Int!) {
    taxIncentivesForYear(ownerId: $ownerId, year: $year) {
      ownerId
      year
      activeRegimes { id regime }
      requiresForm901a
      developmentArea
      claimsCapitalInvestmentLawBenefits
      preferredEnterprise
      beneficiaryEnterpriseNoticeDate
      companyTypeCode018
      benefitTypeCode102
      statutoryTaxRate
      statutoryTaxRates
    }
  }
`;

type Regime = {
  id: string;
  ownerId: string;
  regime: string;
  isIndustrial: boolean;
  developmentArea: string | null;
  fromYear: number;
  toYear: number | null;
  electionYear: number | null;
  form908FiledOn: string | null;
  noticeDate: string | null;
  taxRulingReference: string | null;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let otherYoga: typeof yoga;
/** The weak member with the business where they are only an employee selected */
let weakScopeYoga: typeof yoga;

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

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  app: typeof yoga = yoga,
): Promise<T> {
  const json = await executeRaw<T>(query, variables, app);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

async function expectError(
  query: string,
  variables: Record<string, unknown>,
  app: typeof yoga = yoga,
) {
  const json = await executeRaw(query, variables, app);
  expect(json.errors?.length).toBeGreaterThan(0);
  const [error] = json.errors!;
  return { message: error.message, code: error.extensions?.code };
}

const insertRegime = (input: Record<string, unknown>, ownerId: string | null = OWNER_ID) =>
  execute<{ insertTaxIncentiveRegime: Regime }>(INSERT, { ownerId, input }).then(
    data => data.insertTaxIncentiveRegime,
  );

const regimesOf = (id: string, app: typeof yoga = yoga) =>
  execute<{ adminBusiness: { taxIncentiveRegimes: Regime[] } }>(ADMIN_BUSINESS, { id }, app).then(
    data => data.adminBusiness.taxIncentiveRegimes,
  );

const forYear = (year: number, ownerId: string | null = OWNER_ID) =>
  execute<{ taxIncentivesForYear: Record<string, unknown> }>(FOR_YEAR, { ownerId, year }).then(
    data => data.taxIncentivesForYear,
  );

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

async function removeRegimes() {
  await withSuperuserClient(client =>
    client.query(`DELETE FROM ${qualifyTable('tax_incentive_regimes')} WHERE owner_id = ANY($1)`, [
      [OWNER_ID, OTHER_OWNER_ID],
    ]),
  );
}

const preferred = {
  regime: 'PREFERRED_ENTERPRISE',
  isIndustrial: true,
  fromYear: 2020,
  toYear: 2022,
};

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await ensureRlsRole(db.getPool(), {
    grants: [{ table: 'tax_incentive_regimes', privileges: 'SELECT, INSERT, UPDATE, DELETE' }],
  });

  await withSuperuserClient(async client => {
    await ensureBusiness(client, OWNER_ID, 'Tax incentives owner');
    await ensureBusiness(client, OTHER_OWNER_ID, 'Tax incentives other owner');
    for (const [userId, businessId, role] of [
      [USER_ID, OWNER_ID, 'business_owner'],
      [OTHER_USER_ID, OTHER_OWNER_ID, 'business_owner'],
      [WEAK_MEMBER_USER_ID, OWNER_ID, 'business_owner'],
      [WEAK_MEMBER_USER_ID, OTHER_OWNER_ID, 'employee'],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [userId, businessId, role],
      );
    }
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  const yogaFor = (userId: string, scopeBusinessId?: string) =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({
        env,
        pool,
        rawAuth: {
          authType: 'devBypass',
          token: userId,
          ...(scopeBusinessId
            ? { requestedBusinessScope: { kind: 'valid', businessIds: [scopeBusinessId] } }
            : {}),
        },
      }),
    });
  yoga = yogaFor(USER_ID);
  otherYoga = yogaFor(OTHER_USER_ID);
  weakScopeYoga = yogaFor(WEAK_MEMBER_USER_ID, OTHER_OWNER_ID);
});

beforeEach(removeRegimes);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeRegimes();
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      [USER_ID, OTHER_USER_ID, WEAK_MEMBER_USER_ID],
    ]);
    const ids = [OWNER_ID, OTHER_OWNER_ID];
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
  await dropRlsRole(db.getPool());
});

describe('tax incentive regimes', () => {
  it('round-trips a regime through insert and AdminBusiness.taxIncentiveRegimes', async () => {
    const inserted = await insertRegime({
      ...preferred,
      developmentArea: 'AREA_A',
      electionYear: 2020,
      form908FiledOn: '2020-03-31',
      noticeDate: '2021-01-15',
      taxRulingReference: '  ruling 7/2020 ',
    });
    expect(inserted).toMatchObject({
      ownerId: OWNER_ID,
      regime: 'PREFERRED_ENTERPRISE',
      isIndustrial: true,
      developmentArea: 'AREA_A',
      fromYear: 2020,
      toYear: 2022,
      electionYear: 2020,
      form908FiledOn: '2020-03-31',
      noticeDate: '2021-01-15',
      taxRulingReference: 'ruling 7/2020',
    });
    expect(await regimesOf(OWNER_ID)).toEqual([inserted]);
  });

  it('keeps an open-ended regime open (toYear null)', async () => {
    const inserted = await insertRegime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', isIndustrial: false, fromYear: 2023 });
    expect(inserted.toYear).toBeNull();
    expect(inserted.developmentArea).toBeNull();
  });

  it('updates every editable field and deletes', async () => {
    const inserted = await insertRegime(preferred);
    const { updateTaxIncentiveRegime: updated } = await execute<{
      updateTaxIncentiveRegime: Regime;
    }>(UPDATE, {
      ownerId: OWNER_ID,
      id: inserted.id,
      input: {
        regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
        isIndustrial: false,
        developmentArea: 'OTHER',
        fromYear: 2021,
      },
    });
    expect(updated).toMatchObject({
      id: inserted.id,
      regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
      isIndustrial: false,
      developmentArea: 'OTHER',
      fromYear: 2021,
      toYear: null,
    });
    expect(await regimesOf(OWNER_ID)).toEqual([updated]);

    const { deleteTaxIncentiveRegime } = await execute<{ deleteTaxIncentiveRegime: boolean }>(
      DELETE,
      { ownerId: OWNER_ID, id: inserted.id },
    );
    expect(deleteTaxIncentiveRegime).toBe(true);
    expect(await regimesOf(OWNER_ID)).toEqual([]);
  });

  it('rejects overlapping rows of the same regime but allows different regimes to overlap', async () => {
    await insertRegime(preferred);
    const overlap = await expectError(INSERT, {
      ownerId: OWNER_ID,
      input: { ...preferred, fromYear: 2022, toYear: null },
    });
    expect(overlap.code).toBe('BAD_USER_INPUT');
    expect(overlap.message).toMatch(/cannot overlap/);

    // adjacent years are fine
    await insertRegime({ ...preferred, fromYear: 2023, toYear: null });
    // another regime over the same years is fine
    await insertRegime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', isIndustrial: false, fromYear: 2021 });
    expect(await regimesOf(OWNER_ID)).toHaveLength(3);
  });

  it('rejects an update that makes a row overlap another of the same regime', async () => {
    await insertRegime(preferred);
    const later = await insertRegime({ ...preferred, fromYear: 2024, toYear: 2025 });
    const error = await expectError(UPDATE, {
      ownerId: OWNER_ID,
      id: later.id,
      input: { ...preferred, fromYear: 2022, toYear: 2025 },
    });
    expect(error.code).toBe('BAD_USER_INPUT');
  });

  it('rejects invalid input', async () => {
    const error = await expectError(INSERT, {
      ownerId: OWNER_ID,
      input: { ...preferred, fromYear: 2022, toYear: 2020 },
    });
    expect(error).toMatchObject({ code: 'BAD_USER_INPUT' });
  });

  it('reports NOT_FOUND for an unknown regime', async () => {
    const id = makeUUID('tax-incentive-regime', 'missing');
    expect((await expectError(DELETE, { ownerId: OWNER_ID, id })).code).toBe('NOT_FOUND');
    expect(
      (await expectError(UPDATE, { ownerId: OWNER_ID, id, input: preferred })).code,
    ).toBe('NOT_FOUND');
  });

  describe('taxIncentivesForYear', () => {
    it('derives the year facts from the stored regimes', async () => {
      await insertRegime({ ...preferred, developmentArea: 'AREA_A' });
      await insertRegime({
        regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
        isIndustrial: false,
        fromYear: 2021,
        developmentArea: 'AREA_A',
      });

      const inYear = await forYear(2021);
      expect(inYear).toMatchObject({
        ownerId: OWNER_ID,
        year: 2021,
        requiresForm901a: true,
        developmentArea: 'AREA_A',
        claimsCapitalInvestmentLawBenefits: true,
        preferredEnterprise: true,
        companyTypeCode018: 2,
        benefitTypeCode102: 6,
        statutoryTaxRate: 7.5,
        statutoryTaxRates: [7.5],
      });
      expect((inYear.activeRegimes as Array<{ regime: string }>).map(r => r.regime)).toEqual([
        'PREFERRED_ENTERPRISE',
        'PREFERRED_TECHNOLOGY_ENTERPRISE',
      ]);

      const after = await forYear(2023);
      expect(after).toMatchObject({
        requiresForm901a: false,
        preferredEnterprise: false,
        benefitTypeCode102: 5,
      });
      expect(await forYear(2019)).toMatchObject({
        requiresForm901a: false,
        claimsCapitalInvestmentLawBenefits: false,
        companyTypeCode018: null,
        benefitTypeCode102: null,
        statutoryTaxRate: null,
        activeRegimes: [],
      });
    });
  });

  describe('tenant isolation and roles', () => {
    it("does not show one tenant's regimes to another", async () => {
      await insertRegime(preferred);
      const other = await execute<{ taxIncentivesForYear: { activeRegimes: unknown[] } }>(
        FOR_YEAR,
        { ownerId: null, year: 2021 },
        otherYoga,
      );
      expect(other.taxIncentivesForYear.activeRegimes).toEqual([]);
    });

    it("rejects another tenant's owner id for reads and writes", async () => {
      const read = await expectError(FOR_YEAR, { ownerId: OWNER_ID, year: 2021 }, otherYoga);
      expect(read.code).toBe('FORBIDDEN');
      const write = await expectError(
        INSERT,
        { ownerId: OWNER_ID, input: preferred },
        otherYoga,
      );
      expect(write.code).toBe('FORBIDDEN');
    });

    it('rejects a member whose role in the business is not allowed', async () => {
      const error = await expectError(
        INSERT,
        { ownerId: null, input: preferred },
        weakScopeYoga,
      );
      expect(error.code).toBe('FORBIDDEN');
    });

    it('cannot update or delete a regime of another tenant', async () => {
      const inserted = await insertRegime(preferred);
      const deleteError = await expectError(
        DELETE,
        { ownerId: null, id: inserted.id },
        otherYoga,
      );
      expect(deleteError.code).toBe('NOT_FOUND');
      const updateError = await expectError(
        UPDATE,
        { ownerId: null, id: inserted.id, input: { ...preferred, fromYear: 2010 } },
        otherYoga,
      );
      expect(updateError.code).toBe('NOT_FOUND');
      expect(await regimesOf(OWNER_ID)).toEqual([inserted]);
    });

    it("shows no regimes in AdminBusiness to a caller without a role in that business", async () => {
      await insertRegime(preferred);
      expect(await regimesOf(OWNER_ID, otherYoga)).toEqual([]);
      expect(await regimesOf(OWNER_ID, weakScopeYoga)).toHaveLength(1);
    });
  });

  describe('row level security', () => {
    it('shows only the active business scope and rejects foreign writes', async () => {
      await insertRegime(preferred);

      const client = await db.getPool().connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `SELECT set_config('app.current_business_id', $1, true),
                  set_config('app.current_business_scope', $2, true)`,
          [OTHER_OWNER_ID, `{${OTHER_OWNER_ID}}`],
        );
        const visible = await runAsRlsRole(client, () =>
          client.query(`SELECT owner_id FROM accounter_schema.tax_incentive_regimes`),
        );
        expect(visible.rows.filter(row => row.owner_id === OWNER_ID)).toEqual([]);

        const insert = await runAsRlsRole(client, () =>
          client.query(
            `INSERT INTO accounter_schema.tax_incentive_regimes (owner_id, regime, from_year)
             VALUES ($1, 'APPROVED_ENTERPRISE', 2000)`,
            [OWNER_ID],
          ),
        ).catch(error => error);
        expect((insert as { code?: string }).code).toBe('42501');
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });

    it('lets a multi-business scope read but not update or delete another business rows', async () => {
      const inserted = await insertRegime(preferred);

      const client = await db.getPool().connect();
      try {
        await client.query('BEGIN');
        // both businesses are readable, but the current (write) business is the other one
        await client.query(
          `SELECT set_config('app.current_business_id', $1, true),
                  set_config('app.current_business_scope', $2, true)`,
          [OTHER_OWNER_ID, `{${OWNER_ID},${OTHER_OWNER_ID}}`],
        );
        const visible = await runAsRlsRole(client, () =>
          client.query(`SELECT id FROM accounter_schema.tax_incentive_regimes WHERE id = $1`, [
            inserted.id,
          ]),
        );
        expect(visible.rowCount).toBe(1);

        const updated = await runAsRlsRole(client, () =>
          client.query(
            `UPDATE accounter_schema.tax_incentive_regimes SET is_industrial = false WHERE id = $1`,
            [inserted.id],
          ),
        );
        expect(updated.rowCount).toBe(0);

        const deleted = await runAsRlsRole(client, () =>
          client.query(`DELETE FROM accounter_schema.tax_incentive_regimes WHERE id = $1`, [
            inserted.id,
          ]),
        );
        expect(deleted.rowCount).toBe(0);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }

      expect(await regimesOf(OWNER_ID)).toEqual([inserted]);
    });
  });
});
