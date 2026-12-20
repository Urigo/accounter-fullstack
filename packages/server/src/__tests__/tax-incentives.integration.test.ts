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
 * Benefited intangible assets (form 973 Parts C and D) are tested at the end of the file, in the same
 * way: insert / update / delete, `AdminBusiness.benefitedIntangibleAssets`, the table's CHECKs,
 * tenant isolation and RLS.
 *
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
/** A supplier of the owner (invented) */
const SUPPLIER_ID = makeUUID('business', 'tax-incentives-supplier');

const REGIME_FIELDS = /* GraphQL */ `
  id
  ownerId
  regime
  isIndustrial
  developmentArea
  areaAShare
  fromYear
  toYear
  electionYear
  form908FiledOn
  noticeDate
  taxRulingReference
  approvalStatus
  approvalAuthority
  approvalDate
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
const ASSET_FIELDS = /* GraphQL */ `
  id
  ownerId
  kind
  description
  developmentStartDate
  fromYear
  toYear
  productGroup
  openingQualifyingRd
  openingTotalRd
  openingAsOfYear
`;

const INSERT_ASSET = /* GraphQL */ `
  mutation InsertAsset($ownerId: UUID, $input: BenefitedIntangibleAssetInput!) {
    insertBenefitedIntangibleAsset(ownerId: $ownerId, input: $input) { ${ASSET_FIELDS} }
  }
`;
const UPDATE_ASSET = /* GraphQL */ `
  mutation UpdateAsset($ownerId: UUID, $id: UUID!, $input: BenefitedIntangibleAssetInput!) {
    updateBenefitedIntangibleAsset(ownerId: $ownerId, id: $id, input: $input) { ${ASSET_FIELDS} }
  }
`;
const DELETE_ASSET = /* GraphQL */ `
  mutation DeleteAsset($ownerId: UUID, $id: UUID!) {
    deleteBenefitedIntangibleAsset(ownerId: $ownerId, id: $id)
  }
`;
const ADMIN_BUSINESS_ASSETS = /* GraphQL */ `
  query AdminBusinessAssets($id: UUID!) {
    adminBusiness(id: $id) {
      id
      benefitedIntangibleAssets { ${ASSET_FIELDS} }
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
      requiresForm973
      technologyEnterprise
      firstBenefitYear
      developmentArea
      areaAShare
      approval { status authority date }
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
  areaAShare: number | null;
  fromYear: number;
  toYear: number | null;
  electionYear: number | null;
  form908FiledOn: string | null;
  noticeDate: string | null;
  taxRulingReference: string | null;
  approvalStatus: string | null;
  approvalAuthority: string | null;
  approvalDate: string | null;
};

type Asset = {
  id: string;
  ownerId: string;
  kind: string;
  description: string;
  developmentStartDate: string;
  fromYear: number;
  toYear: number | null;
  productGroup: string | null;
  openingQualifyingRd: number;
  openingTotalRd: number;
  openingAsOfYear: number | null;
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
  await withSuperuserClient(async client => {
    for (const table of [
      'business_development_areas',
      'tax_incentive_regimes',
      'benefited_intangible_assets',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [
        [OWNER_ID, OTHER_OWNER_ID],
      ]);
    }
  });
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
    grants: [
      { table: 'tax_incentive_regimes', privileges: 'SELECT, INSERT, UPDATE, DELETE' },
      { table: 'benefited_intangible_assets', privileges: 'SELECT, INSERT, UPDATE, DELETE' },
    ],
  });

  await withSuperuserClient(async client => {
    await ensureBusiness(client, OWNER_ID, 'Tax incentives owner');
    await ensureBusiness(client, OTHER_OWNER_ID, 'Tax incentives other owner');
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Supplier A', 'business', $2) ON CONFLICT (id) DO NOTHING`,
      [SUPPLIER_ID, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, city, owner_id)
       VALUES ($1, 'ISR', 'Example Town', $2) ON CONFLICT (id) DO NOTHING`,
      [SUPPLIER_ID, OWNER_ID],
    );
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
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [SUPPLIER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      SUPPLIER_ID,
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

  describe('form 973 fields', () => {
    const technology = {
      regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
      isIndustrial: false,
      fromYear: 2021,
    };

    it('round-trips a distributed area with its share', async () => {
      const inserted = await insertRegime({
        ...technology,
        developmentArea: 'DISTRIBUTED',
        areaAShare: 33.333,
      });
      expect(inserted).toMatchObject({
        developmentArea: 'DISTRIBUTED',
        // numeric(5,2): rounded by the input helper
        areaAShare: 33.33,
        approvalStatus: null,
        approvalAuthority: null,
        approvalDate: null,
      });
      expect(await regimesOf(OWNER_ID)).toEqual([inserted]);
    });

    it('round-trips a received approval with its authority and date', async () => {
      const inserted = await insertRegime({
        ...technology,
        developmentArea: 'OTHER',
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'INNOVATION_AUTHORITY',
        approvalDate: '2022-05-17',
      });
      expect(inserted).toMatchObject({
        areaAShare: null,
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'INNOVATION_AUTHORITY',
        approvalDate: '2022-05-17',
      });
      expect(await regimesOf(OWNER_ID)).toEqual([inserted]);
    });

    it('clears the share and the approval details when an update drops them', async () => {
      const inserted = await insertRegime({
        ...technology,
        developmentArea: 'DISTRIBUTED',
        areaAShare: 40,
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'TAX_AUTHORITY',
        approvalDate: '2022-05-17',
      });
      const { updateTaxIncentiveRegime: updated } = await execute<{
        updateTaxIncentiveRegime: Regime;
      }>(UPDATE, {
        ownerId: OWNER_ID,
        id: inserted.id,
        input: { ...technology, developmentArea: 'AREA_A', approvalStatus: 'REQUESTED' },
      });
      expect(updated).toMatchObject({
        developmentArea: 'AREA_A',
        areaAShare: null,
        approvalStatus: 'REQUESTED',
        approvalAuthority: null,
        approvalDate: null,
      });
    });

    it.each([
      [{ developmentArea: 'DISTRIBUTED' }, /areaAShare is required/],
      [{ developmentArea: 'DISTRIBUTED', areaAShare: 101 }, /between 0 and 100/],
      [{ developmentArea: 'OTHER', areaAShare: 40 }, /only accepted when developmentArea is DISTRIBUTED/],
      [{ approvalStatus: 'NONE', approvalAuthority: 'TAX_AUTHORITY' }, /only accepted when approvalStatus is RECEIVED/],
      [{ approvalDate: '2022-05-17' }, /only accepted when approvalStatus is RECEIVED/],
    ])('rejects the invalid input %j', async (extra, message) => {
      const error = await expectError(INSERT, {
        ownerId: OWNER_ID,
        input: { ...technology, ...extra },
      });
      expect(error.code).toBe('BAD_USER_INPUT');
      expect(error.message).toMatch(message);
      expect(await regimesOf(OWNER_ID)).toEqual([]);
    });

    describe('database constraints (writes that bypass the resolver)', () => {
      const insertRaw = (columns: Record<string, unknown>) =>
        withSuperuserClient(client => {
          const row = {
            owner_id: OWNER_ID,
            regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
            from_year: 2021,
            ...columns,
          };
          const names = Object.keys(row);
          return client.query(
            `INSERT INTO ${qualifyTable('tax_incentive_regimes')} (${names.join(', ')})
             VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
            Object.values(row),
          );
        }).then(
          () => null,
          (error: { code?: string; constraint?: string }) => error.constraint ?? error.code,
        );

      it('accepts a distributed enterprise with a share, and an enterprise without either', async () => {
        expect(await insertRaw({ development_area: 'DISTRIBUTED', area_a_share: 100 })).toBeNull();
        expect(
          await insertRaw({
            regime: 'PREFERRED_ENTERPRISE',
            development_area: 'DISTRIBUTED',
            area_a_share: 0,
          }),
        ).toBeNull();
        expect(await insertRaw({ regime: 'SPECIAL_PREFERRED_ENTERPRISE' })).toBeNull();
      });

      it('requires the share exactly when the area is DISTRIBUTED', async () => {
        const constraint = 'tax_incentive_regimes_area_a_share_distributed_check';
        expect(await insertRaw({ development_area: 'DISTRIBUTED' })).toBe(constraint);
        expect(await insertRaw({ development_area: 'OTHER', area_a_share: 40 })).toBe(constraint);
        expect(await insertRaw({ development_area: 'AREA_A', area_a_share: 40 })).toBe(constraint);
        // no area at all, but a share
        expect(await insertRaw({ area_a_share: 40 })).toBe(constraint);
      });

      it('keeps the share between 0 and 100', async () => {
        const constraint = 'tax_incentive_regimes_area_a_share_range_check';
        expect(await insertRaw({ development_area: 'DISTRIBUTED', area_a_share: -1 })).toBe(
          constraint,
        );
        expect(await insertRaw({ development_area: 'DISTRIBUTED', area_a_share: 100.01 })).toBe(
          constraint,
        );
      });

      it('keeps the approval authority and date to a received approval', async () => {
        const constraint = 'tax_incentive_regimes_approval_details_check';
        expect(await insertRaw({ approval_authority: 'TAX_AUTHORITY' })).toBe(constraint);
        expect(await insertRaw({ approval_date: '2022-01-01' })).toBe(constraint);
        expect(
          await insertRaw({ approval_status: 'REQUESTED', approval_authority: 'TAX_AUTHORITY' }),
        ).toBe(constraint);
        expect(await insertRaw({ approval_status: 'NONE', approval_date: '2022-01-01' })).toBe(
          constraint,
        );
        expect(
          await insertRaw({
            regime: 'PREFERRED_ENTERPRISE',
            approval_status: 'RECEIVED',
            approval_authority: 'MANAGERS_APPROVAL',
            approval_date: '2022-01-01',
          }),
        ).toBeNull();
        expect(
          await insertRaw({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', approval_status: 'RECEIVED' }),
        ).toBeNull();
      });

      it('rejects values outside the new enums', async () => {
        expect(await insertRaw({ development_area: 'EVERYWHERE' })).toBe('22P02');
        expect(await insertRaw({ approval_status: 'MAYBE' })).toBe('22P02');
        expect(await insertRaw({ approval_authority: 'MAYOR' })).toBe('22P02');
      });
    });

    it('derives the form 973 facts for a year', async () => {
      await insertRegime({
        regime: 'PREFERRED_ENTERPRISE',
        isIndustrial: false,
        fromYear: 2015,
        toYear: 2019,
        developmentArea: 'AREA_A',
      });
      await insertRegime({
        ...technology,
        developmentArea: 'DISTRIBUTED',
        areaAShare: 25,
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'INNOVATION_AUTHORITY',
        approvalDate: '2022-05-17',
      });

      expect(await forYear(2024)).toMatchObject({
        requiresForm973: true,
        // a non-industrial regime does not make 901א due
        requiresForm901a: false,
        technologyEnterprise: true,
        firstBenefitYear: 2015,
        developmentArea: 'DISTRIBUTED',
        areaAShare: 25,
        approval: { status: 'RECEIVED', authority: 'INNOVATION_AUTHORITY', date: '2022-05-17' },
        statutoryTaxRates: [7.5, 12],
        statutoryTaxRate: 7.5,
      });
      expect(await forYear(2017)).toMatchObject({
        requiresForm973: true,
        technologyEnterprise: false,
        firstBenefitYear: 2015,
        areaAShare: null,
        approval: null,
      });
      expect(await forYear(2014)).toMatchObject({
        requiresForm973: false,
        technologyEnterprise: false,
        firstBenefitYear: null,
      });
    });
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

const softwareAsset = {
  kind: 'SOFTWARE',
  description: '  Example platform ',
  developmentStartDate: '2019-06-01',
  fromYear: 2022,
};

const insertAsset = (input: Record<string, unknown>, ownerId: string | null = OWNER_ID) =>
  execute<{ insertBenefitedIntangibleAsset: Asset }>(INSERT_ASSET, { ownerId, input }).then(
    data => data.insertBenefitedIntangibleAsset,
  );

const assetsOf = (id: string, app: typeof yoga = yoga) =>
  execute<{ adminBusiness: { benefitedIntangibleAssets: Asset[] } }>(
    ADMIN_BUSINESS_ASSETS,
    { id },
    app,
  ).then(data => data.adminBusiness.benefitedIntangibleAssets);

describe('benefited intangible assets', () => {
  it('round-trips an asset through insert and AdminBusiness.benefitedIntangibleAssets', async () => {
    const inserted = await insertAsset({
      ...softwareAsset,
      toYear: 2025,
      productGroup: ' Platform ',
      openingQualifyingRd: 800_000.5,
      openingTotalRd: 1_000_000,
      openingAsOfYear: 2021,
    });
    expect(inserted).toMatchObject({
      ownerId: OWNER_ID,
      kind: 'SOFTWARE',
      description: 'Example platform',
      developmentStartDate: '2019-06-01',
      fromYear: 2022,
      toYear: 2025,
      productGroup: 'Platform',
      openingQualifyingRd: 800_000.5,
      openingTotalRd: 1_000_000,
      openingAsOfYear: 2021,
    });
    expect(await assetsOf(OWNER_ID)).toEqual([inserted]);
  });

  it('defaults an asset with no end year, group or opening balance', async () => {
    const inserted = await insertAsset(softwareAsset);
    expect(inserted).toMatchObject({
      toYear: null,
      productGroup: null,
      openingQualifyingRd: 0,
      openingTotalRd: 0,
      openingAsOfYear: null,
    });
  });

  it('lists the assets by first year', async () => {
    const later = await insertAsset({ ...softwareAsset, fromYear: 2024 });
    const earlier = await insertAsset({ ...softwareAsset, kind: 'PATENT', fromYear: 2020 });
    expect((await assetsOf(OWNER_ID)).map(asset => asset.id)).toEqual([earlier.id, later.id]);
  });

  it('allows assets to overlap in time', async () => {
    await insertAsset(softwareAsset);
    await insertAsset({ ...softwareAsset, kind: 'OTHER_KNOWHOW' });
    expect(await assetsOf(OWNER_ID)).toHaveLength(2);
  });

  it('updates every editable field and deletes', async () => {
    const inserted = await insertAsset({
      ...softwareAsset,
      productGroup: 'Platform',
      openingTotalRd: 5,
      openingAsOfYear: 2021,
    });
    const { updateBenefitedIntangibleAsset: updated } = await execute<{
      updateBenefitedIntangibleAsset: Asset;
    }>(UPDATE_ASSET, {
      ownerId: OWNER_ID,
      id: inserted.id,
      input: {
        kind: 'PLANT_BREEDERS_RIGHT',
        description: 'Other asset',
        developmentStartDate: '2020-01-31',
        fromYear: 2023,
      },
    });
    // a full replace: what the input leaves out is cleared
    expect(updated).toEqual({
      id: inserted.id,
      ownerId: OWNER_ID,
      kind: 'PLANT_BREEDERS_RIGHT',
      description: 'Other asset',
      developmentStartDate: '2020-01-31',
      fromYear: 2023,
      toYear: null,
      productGroup: null,
      openingQualifyingRd: 0,
      openingTotalRd: 0,
      openingAsOfYear: null,
    });
    expect(await assetsOf(OWNER_ID)).toEqual([updated]);

    const { deleteBenefitedIntangibleAsset } = await execute<{
      deleteBenefitedIntangibleAsset: boolean;
    }>(DELETE_ASSET, { ownerId: OWNER_ID, id: inserted.id });
    expect(deleteBenefitedIntangibleAsset).toBe(true);
    expect(await assetsOf(OWNER_ID)).toEqual([]);
  });

  it('reports NOT_FOUND for an unknown asset', async () => {
    const id = makeUUID('benefited-intangible-asset', 'missing');
    expect((await expectError(DELETE_ASSET, { ownerId: OWNER_ID, id })).code).toBe('NOT_FOUND');
    expect(
      (await expectError(UPDATE_ASSET, { ownerId: OWNER_ID, id, input: softwareAsset })).code,
    ).toBe('NOT_FOUND');
  });

  it.each([
    [{ description: '   ' }, /description cannot be empty/],
    [{ fromYear: 1900 }, /fromYear/],
    [{ toYear: 2021 }, /cannot be before fromYear/],
    [{ openingTotalRd: -1 }, /openingTotalRd/],
    [
      { openingQualifyingRd: 6, openingTotalRd: 5, openingAsOfYear: 2021 },
      /cannot exceed openingTotalRd/,
    ],
    [{ openingTotalRd: 5 }, /openingAsOfYear is required/],
    [
      { openingTotalRd: 5, openingAsOfYear: 2018 },
      /cannot be before the year development started/,
    ],
    [{ openingTotalRd: 1e13 }, /openingTotalRd cannot exceed/],
  ])('rejects the invalid input %j', async (extra, message) => {
    const error = await expectError(INSERT_ASSET, {
      ownerId: OWNER_ID,
      input: { ...softwareAsset, ...extra },
    });
    expect(error.code).toBe('BAD_USER_INPUT');
    expect(error.message).toMatch(message);
    expect(await assetsOf(OWNER_ID)).toEqual([]);
  });

  it('rejects an impossible calendar date', async () => {
    // the TimelessDate scalar refuses it while the variables are coerced, before the resolver
    // runs, so the error is a GraphQL validation error with no BAD_USER_INPUT code
    const error = await expectError(INSERT_ASSET, {
      ownerId: OWNER_ID,
      input: { ...softwareAsset, developmentStartDate: '2019-02-30' },
    });
    expect(error.message).toMatch(/developmentStartDate/);
    expect(await assetsOf(OWNER_ID)).toEqual([]);
  });

  describe('database constraints (writes that bypass the resolver)', () => {
    const insertRaw = (columns: Record<string, unknown>) =>
      withSuperuserClient(client => {
        const row = {
          owner_id: OWNER_ID,
          kind: 'SOFTWARE',
          description: 'Example platform',
          development_start_date: '2019-06-01',
          from_year: 2022,
          ...columns,
        };
        const names = Object.keys(row);
        return client.query(
          `INSERT INTO ${qualifyTable('benefited_intangible_assets')} (${names.join(', ')})
           VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
          Object.values(row),
        );
      }).then(
        () => null,
        (error: { code?: string; constraint?: string }) => error.constraint ?? error.code,
      );

    it('accepts an asset with only the required columns, and a full one', async () => {
      expect(await insertRaw({})).toBeNull();
      expect(
        await insertRaw({
          to_year: 2022,
          product_group: 'Platform',
          opening_qualifying_rd: 5,
          opening_total_rd: 5,
          opening_as_of_year: 2021,
        }),
      ).toBeNull();
    });

    it('keeps the years in order and in range', async () => {
      expect(await insertRaw({ to_year: 2021 })).toBe(
        'benefited_intangible_assets_year_order_check',
      );
      expect(await insertRaw({ from_year: 1958 })).toBe(
        'benefited_intangible_assets_from_year_check',
      );
      expect(await insertRaw({ to_year: 2101 })).toBe('benefited_intangible_assets_to_year_check');
    });

    it('requires a description and a non-empty group', async () => {
      expect(await insertRaw({ description: '  ' })).toBe(
        'benefited_intangible_assets_description_check',
      );
      expect(await insertRaw({ product_group: ' ' })).toBe(
        'benefited_intangible_assets_product_group_check',
      );
    });

    it('keeps the opening amounts consistent', async () => {
      expect(await insertRaw({ opening_total_rd: -1, opening_as_of_year: 2021 })).toBe(
        'benefited_intangible_assets_opening_amounts_check',
      );
      expect(
        await insertRaw({
          opening_qualifying_rd: 6,
          opening_total_rd: 5,
          opening_as_of_year: 2021,
        }),
      ).toBe('benefited_intangible_assets_opening_qualifying_check');
      // an amount needs the year it is as of
      expect(await insertRaw({ opening_total_rd: 5 })).toBe(
        'benefited_intangible_assets_opening_needs_year_check',
      );
      expect(await insertRaw({ opening_as_of_year: 1900 })).toBe(
        'benefited_intangible_assets_opening_as_of_year_check',
      );
    });

    it('rejects a kind outside the enum', async () => {
      expect(await insertRaw({ kind: 'DOODLE' })).toBe('22P02');
    });
  });

  describe('tenant isolation and roles', () => {
    it("does not show one tenant's assets to another", async () => {
      await insertAsset(softwareAsset);
      expect(await assetsOf(OWNER_ID, otherYoga)).toEqual([]);
    });

    it("rejects another tenant's owner id for writes", async () => {
      const write = await expectError(
        INSERT_ASSET,
        { ownerId: OWNER_ID, input: softwareAsset },
        otherYoga,
      );
      expect(write.code).toBe('FORBIDDEN');
    });

    it('rejects a member whose role in the business is not allowed', async () => {
      const error = await expectError(
        INSERT_ASSET,
        { ownerId: null, input: softwareAsset },
        weakScopeYoga,
      );
      expect(error.code).toBe('FORBIDDEN');
    });

    it('cannot update or delete an asset of another tenant', async () => {
      const inserted = await insertAsset(softwareAsset);
      const deleteError = await expectError(
        DELETE_ASSET,
        { ownerId: null, id: inserted.id },
        otherYoga,
      );
      expect(deleteError.code).toBe('NOT_FOUND');
      const updateError = await expectError(
        UPDATE_ASSET,
        { ownerId: null, id: inserted.id, input: { ...softwareAsset, fromYear: 2010 } },
        otherYoga,
      );
      expect(updateError.code).toBe('NOT_FOUND');
      expect(await assetsOf(OWNER_ID)).toEqual([inserted]);
    });

    it('shows no assets in AdminBusiness to a caller without a role in that business', async () => {
      await insertAsset(softwareAsset);
      expect(await assetsOf(OWNER_ID, otherYoga)).toEqual([]);
      expect(await assetsOf(OWNER_ID, weakScopeYoga)).toHaveLength(1);
    });
  });

  describe('row level security', () => {
    it('shows only the active business scope and rejects foreign writes', async () => {
      await insertAsset(softwareAsset);

      const client = await db.getPool().connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `SELECT set_config('app.current_business_id', $1, true),
                  set_config('app.current_business_scope', $2, true)`,
          [OTHER_OWNER_ID, `{${OTHER_OWNER_ID}}`],
        );
        const visible = await runAsRlsRole(client, () =>
          client.query(`SELECT owner_id FROM accounter_schema.benefited_intangible_assets`),
        );
        expect(visible.rows.filter(row => row.owner_id === OWNER_ID)).toEqual([]);

        const insert = await runAsRlsRole(client, () =>
          client.query(
            `INSERT INTO accounter_schema.benefited_intangible_assets
               (owner_id, kind, description, development_start_date, from_year)
             VALUES ($1, 'SOFTWARE', 'Foreign asset', '2019-06-01', 2022)`,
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
      const inserted = await insertAsset(softwareAsset);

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
          client.query(
            `SELECT id FROM accounter_schema.benefited_intangible_assets WHERE id = $1`,
            [inserted.id],
          ),
        );
        expect(visible.rowCount).toBe(1);

        const updated = await runAsRlsRole(client, () =>
          client.query(
            `UPDATE accounter_schema.benefited_intangible_assets SET description = 'x' WHERE id = $1`,
            [inserted.id],
          ),
        );
        expect(updated.rowCount).toBe(0);

        const deleted = await runAsRlsRole(client, () =>
          client.query(`DELETE FROM accounter_schema.benefited_intangible_assets WHERE id = $1`, [
            inserted.id,
          ]),
        );
        expect(deleted.rowCount).toBe(0);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }

      expect(await assetsOf(OWNER_ID)).toEqual([inserted]);
    });
  });
});

describe('tax ruling conditions', () => {
  const CONDITION_FIELDS = /* GraphQL */ `
    id
    regimeId
    kind
    direction
    thresholdPercent
    fromYear
    toYear
    excludeAreaA
  `;
  const INSERT_CONDITION = /* GraphQL */ `
    mutation InsertCondition($ownerId: UUID, $regimeId: UUID!, $input: TaxRulingConditionInput!) {
      insertTaxRulingCondition(ownerId: $ownerId, regimeId: $regimeId, input: $input) { ${CONDITION_FIELDS} }
    }
  `;
  const UPDATE_CONDITION = /* GraphQL */ `
    mutation UpdateCondition($ownerId: UUID, $id: UUID!, $input: TaxRulingConditionInput!) {
      updateTaxRulingCondition(ownerId: $ownerId, id: $id, input: $input) { ${CONDITION_FIELDS} }
    }
  `;
  const DELETE_CONDITION = /* GraphQL */ `
    mutation DeleteCondition($ownerId: UUID, $id: UUID!) {
      deleteTaxRulingCondition(ownerId: $ownerId, id: $id)
    }
  `;
  const CONDITIONS_OF = /* GraphQL */ `
    query ConditionsOf($id: UUID!) {
      adminBusiness(id: $id) { id taxIncentiveRegimes { id rulingConditions { ${CONDITION_FIELDS} } } }
    }
  `;
  const SET_AREA = /* GraphQL */ `
    mutation SetArea($ownerId: UUID, $businessId: UUID!, $area: DevelopmentArea!, $note: String!) {
      setBusinessDevelopmentArea(ownerId: $ownerId, businessId: $businessId, area: $area, note: $note) {
        businessId
        area
        note
        setBy
        setAt
      }
    }
  `;
  const CLEAR_AREA = /* GraphQL */ `
    mutation ClearArea($ownerId: UUID, $businessId: UUID!) {
      clearBusinessDevelopmentArea(ownerId: $ownerId, businessId: $businessId)
    }
  `;
  const local = {
    kind: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
    direction: 'UNDER',
    thresholdPercent: 15,
  };

  const conditionsOf = async (id: string, app: typeof yoga = yoga) => {
    const data = await execute<{
      adminBusiness: { taxIncentiveRegimes: { rulingConditions: Record<string, unknown>[] }[] };
    }>(CONDITIONS_OF, { id }, app);
    return data.adminBusiness.taxIncentiveRegimes.flatMap(regime => regime.rulingConditions);
  };

  it('adds, updates and deletes a condition of a regime', async () => {
    const regime = await insertRegime(preferred);
    const { insertTaxRulingCondition: inserted } = await execute<{
      insertTaxRulingCondition: Record<string, unknown> & { id: string };
    }>(INSERT_CONDITION, { ownerId: OWNER_ID, regimeId: regime.id, input: local });
    expect(inserted).toMatchObject({
      regimeId: regime.id,
      ...local,
      fromYear: null,
      toYear: null,
      excludeAreaA: true,
    });
    expect(await conditionsOf(OWNER_ID)).toEqual([inserted]);

    const { updateTaxRulingCondition: updated } = await execute<{
      updateTaxRulingCondition: Record<string, unknown>;
    }>(UPDATE_CONDITION, {
      ownerId: OWNER_ID,
      id: inserted.id,
      input: { ...local, thresholdPercent: 12.5, fromYear: 2021, excludeAreaA: false },
    });
    expect(updated).toMatchObject({ thresholdPercent: 12.5, fromYear: 2021, excludeAreaA: false });

    const { deleteTaxRulingCondition } = await execute<{ deleteTaxRulingCondition: boolean }>(
      DELETE_CONDITION,
      { ownerId: OWNER_ID, id: inserted.id },
    );
    expect(deleteTaxRulingCondition).toBe(true);
    expect(await conditionsOf(OWNER_ID)).toEqual([]);
  });

  it('refuses years outside the regime and an unknown regime', async () => {
    const regime = await insertRegime(preferred);
    const outside = await expectError(INSERT_CONDITION, {
      ownerId: OWNER_ID,
      regimeId: regime.id,
      input: { ...local, fromYear: 2023 },
    });
    expect(outside).toMatchObject({ code: 'BAD_USER_INPUT' });
    const missing = await expectError(INSERT_CONDITION, {
      ownerId: OWNER_ID,
      regimeId: makeUUID('tax-incentive-regime', 'missing'),
      input: local,
    });
    expect(missing.code).toBe('NOT_FOUND');
  });

  it("does not show or change another owner's conditions", async () => {
    const regime = await insertRegime(preferred);
    const { insertTaxRulingCondition: inserted } = await execute<{
      insertTaxRulingCondition: { id: string };
    }>(INSERT_CONDITION, { ownerId: OWNER_ID, regimeId: regime.id, input: local });
    const error = await expectError(
      DELETE_CONDITION,
      { ownerId: OTHER_OWNER_ID, id: inserted.id },
      otherYoga,
    );
    expect(error.code).toBe('NOT_FOUND');
    expect(await conditionsOf(OWNER_ID)).toHaveLength(1);
  });

  it('deletes the conditions with their regime', async () => {
    const regime = await insertRegime(preferred);
    await execute(INSERT_CONDITION, { ownerId: OWNER_ID, regimeId: regime.id, input: local });
    await execute(DELETE, { ownerId: OWNER_ID, id: regime.id });
    const remaining = await withSuperuserClient(client =>
      client.query(`SELECT id FROM ${qualifyTable('tax_ruling_conditions')} WHERE regime_id = $1`, [
        regime.id,
      ]),
    );
    expect(remaining.rows).toEqual([]);
  });

  it('sets and clears the development area of a business, with a note', async () => {
    const { setBusinessDevelopmentArea } = await execute<{
      setBusinessDevelopmentArea: Record<string, unknown>;
    }>(SET_AREA, {
      ownerId: OWNER_ID,
      businessId: SUPPLIER_ID,
      area: 'AREA_A',
      note: ' Located in an area A industrial zone ',
    });
    expect(setBusinessDevelopmentArea).toEqual({
      businessId: SUPPLIER_ID,
      area: 'AREA_A',
      note: 'Located in an area A industrial zone',
      // who set it (the caller's email, or its user ID) and when
      setBy: expect.any(String),
      setAt: expect.any(String),
    });
    // a second set replaces the first
    await execute(SET_AREA, {
      ownerId: OWNER_ID,
      businessId: SUPPLIER_ID,
      area: 'OTHER',
      note: 'Moved',
    });
    expect(
      (
        await expectError(SET_AREA, {
          ownerId: OWNER_ID,
          businessId: SUPPLIER_ID,
          area: 'DISTRIBUTED',
          note: 'x',
        })
      ).code,
    ).toBe('BAD_USER_INPUT');
    expect(
      (await expectError(SET_AREA, { ownerId: OWNER_ID, businessId: SUPPLIER_ID, area: 'OTHER', note: ' ' }))
        .code,
    ).toBe('BAD_USER_INPUT');
    const { clearBusinessDevelopmentArea } = await execute<{ clearBusinessDevelopmentArea: boolean }>(
      CLEAR_AREA,
      { ownerId: OWNER_ID, businessId: SUPPLIER_ID },
    );
    expect(clearBusinessDevelopmentArea).toBe(true);
  });
});
