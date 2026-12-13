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
import { currentTenantYear } from '../shared/helpers/index.js';
import { TestDatabase } from './helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Form 973 profile API end to end: `report973Profile` and `updateReport973Profile` through the
 * real application (`createGraphQLApp`) with dev-bypass identities, the role check, the table's
 * CHECK constraints, and the `report_973_profiles` RLS policy evaluated under a non-superuser role.
 *
 * The suite brings its own owner businesses and users (unique `makeUUID` seeds), created in
 * `beforeAll` and removed in `afterAll`, so it can use real tax years.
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
                throw new Error(`${String(key)} is stubbed in the 973 profile test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The suite's own owner business and its users */
const OWNER_ID = makeUUID('business', 'report-973-profile-owner');
const USER_ID = makeUUID('user', 'report-973-profile-user');
const ACCOUNTANT_USER_ID = makeUUID('user', 'report-973-profile-accountant');
const EMPLOYEE_USER_ID = makeUUID('user', 'report-973-profile-employee');
/** A second tenant, with its own user, that must not see the owner's profile */
const OTHER_OWNER_ID = makeUUID('business', 'report-973-profile-other-owner');
const OTHER_USER_ID = makeUUID('user', 'report-973-profile-other-user');

const YEAR = 2023;
/** A second year of the suite, for the empty-input insert */
const EMPTY_INPUT_YEAR = 2024;

const PROFILE_FIELDS = /* GraphQL */ `
  id
  ownerId
  year
  groupFigures {
    groupRevenueBillions
    groupEmployees
    groupSalaries
  }
  partEBaseline {
    israelEmployees
    groupEmployees
    israelSalaries
    groupSalaries
  }
  effectivePartEBaseline {
    sourceYear
    values {
      israelEmployees
      groupEmployees
      israelSalaries
      groupSalaries
    }
  }
  competitiveEnterprise {
    indirect
    directOverride
  }
  regulation10 {
    applied
  }
  declaration {
    signerName
    signerRole
    signedOn
  }
  partFInputs {
    productionAttribution
    marketingAttribution
  }
  cellOverrides {
    cellId
    numberValue
    textValue
  }
  updatedAt
`;

const PROFILE_QUERY = /* GraphQL */ `
  query Report973ProfileTest($ownerId: UUID, $year: Int!) {
    report973Profile(ownerId: $ownerId, year: $year) {
      ${PROFILE_FIELDS}
    }
  }
`;

const UPDATE_PROFILE_MUTATION = /* GraphQL */ `
  mutation Report973UpdateProfileTest(
    $ownerId: UUID
    $year: Int!
    $input: Report973ProfileInput!
  ) {
    updateReport973Profile(ownerId: $ownerId, year: $year, input: $input) {
      ${PROFILE_FIELDS}
    }
  }
`;

type Profile = {
  id: string;
  ownerId: string;
  year: number;
  groupFigures: Record<string, number | null> | null;
  partEBaseline: Record<string, number | null> | null;
  effectivePartEBaseline: {
    sourceYear: number;
    values: Record<string, number | null>;
  } | null;
  competitiveEnterprise: Record<string, boolean | null> | null;
  regulation10: Record<string, boolean | null> | null;
  declaration: Record<string, string | null> | null;
  partFInputs: Record<string, number | null> | null;
  cellOverrides: Array<{ cellId: string; numberValue: number | null; textValue: string | null }>;
  updatedAt: string | null;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let accountantYoga: typeof yoga;
let employeeYoga: typeof yoga;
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

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  app: typeof yoga = yoga,
): Promise<T> {
  const json = await executeRaw<T>(query, variables, app);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const getProfile = (year = YEAR, ownerId: string | null = OWNER_ID, app: typeof yoga = yoga) =>
  execute<{ report973Profile: Profile }>(PROFILE_QUERY, { ownerId, year }, app).then(
    data => data.report973Profile,
  );

const updateProfile = (
  input: Record<string, unknown>,
  year = YEAR,
  app: typeof yoga = yoga,
  ownerId: string | null = OWNER_ID,
) =>
  execute<{ updateReport973Profile: Profile }>(
    UPDATE_PROFILE_MUTATION,
    { ownerId, year, input },
    app,
  ).then(data => data.updateReport973Profile);

/** The first error of a call expected to fail, with its code */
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

async function removeProfiles() {
  await withSuperuserClient(client =>
    client.query(`DELETE FROM ${qualifyTable('report_973_profiles')} WHERE owner_id = ANY($1)`, [
      [OWNER_ID, OTHER_OWNER_ID],
    ]),
  );
}

/** Creates an owner business (entity, business and admin rows) with `userId` as its owner */
async function ensureOwner(client: PoolClient, ownerId: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL) ON CONFLICT (id) DO NOTHING`,
    [ownerId, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id)
     VALUES ($1, 'ISR', $1) ON CONFLICT (id) DO NOTHING`,
    [ownerId],
  );
  await client.query(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`, [
    ownerId,
  ]);
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
     ON CONFLICT DO NOTHING`,
    [ownerId],
  );
}

async function addMember(client: PoolClient, userId: string, businessId: string, role: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
     VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [userId, businessId, role],
  );
}

/** The raw JSONB blocks of the owner's profile row of `year` */
async function rawRow(year: number) {
  const rows = await withSuperuserClient(client =>
    client
      .query(
        `SELECT group_figures, part_e_baseline, competitive_enterprise, regulation_10,
                declaration, part_f_inputs, cell_overrides
         FROM ${qualifyTable('report_973_profiles')} WHERE owner_id = $1 AND year = $2`,
        [OWNER_ID, year],
      )
      .then(result => result.rows),
  );
  expect(rows).toHaveLength(1);
  return rows[0];
}

const fullInput = {
  groupFigures: { groupRevenueBillions: 12.5, groupEmployees: 3400, groupSalaries: 410_000_000 },
  partEBaseline: {
    israelEmployees: 40,
    groupEmployees: 55.5,
    israelSalaries: 6_000_000,
    groupSalaries: 7_500_000,
  },
  competitiveEnterprise: { indirect: true, directOverride: false },
  regulation10: { applied: true },
  declaration: { signerName: ' Dana Example ', signerRole: 'CFO', signedOn: '2024-03-31' },
  partFInputs: { productionAttribution: 250_000, marketingAttribution: 80_000.5 },
  cellOverrides: [
    { cellId: 'partE.31.change', numberValue: -2.5 },
    { cellId: 'partA.assessmentOffice', textValue: ' Example Office ' },
  ],
};

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await ensureRlsRole(db.getPool(), {
    // the role is per worker and dropped with its grants in afterAll (dropRlsRole)
    grants: [{ table: 'report_973_profiles', privileges: 'SELECT, INSERT, UPDATE, DELETE' }],
  });

  await withSuperuserClient(async client => {
    await ensureOwner(client, OWNER_ID, 'Profile owner');
    await ensureOwner(client, OTHER_OWNER_ID, 'Profile other owner');
    await addMember(client, USER_ID, OWNER_ID, 'business_owner');
    await addMember(client, ACCOUNTANT_USER_ID, OWNER_ID, 'accountant');
    await addMember(client, EMPLOYEE_USER_ID, OWNER_ID, 'employee');
    await addMember(client, OTHER_USER_ID, OTHER_OWNER_ID, 'business_owner');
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
  accountantYoga = yogaFor(ACCOUNTANT_USER_ID);
  employeeYoga = yogaFor(EMPLOYEE_USER_ID);
  otherYoga = yogaFor(OTHER_USER_ID);
});

beforeEach(removeProfiles);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeProfiles();
  await withSuperuserClient(async client => {
    const owners = [OWNER_ID, OTHER_OWNER_ID];
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      [USER_ID, ACCOUNTANT_USER_ID, EMPLOYEE_USER_ID, OTHER_USER_ID],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      owners,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [owners],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [owners]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      owners,
    ]);
  });
  await dropRlsRole(db.getPool());
});

describe('report 973 profile', () => {
  it('returns an empty default profile when nothing is stored', async () => {
    expect(await getProfile()).toEqual({
      id: `${OWNER_ID}:${YEAR}`,
      ownerId: OWNER_ID,
      year: YEAR,
      groupFigures: null,
      partEBaseline: null,
      effectivePartEBaseline: null,
      competitiveEnterprise: null,
      regulation10: null,
      declaration: null,
      partFInputs: null,
      cellOverrides: [],
      updatedAt: null,
    });
  });

  it("defaults to the caller's active business when no owner is given", async () => {
    await updateProfile({ regulation10: { applied: true } });
    const profile = await getProfile(YEAR, null);
    expect(profile.ownerId).toBe(OWNER_ID);
    expect(profile.regulation10).toEqual({ applied: true });
  });

  it('round-trips every block, trimmed, and keeps the override order', async () => {
    const saved = await updateProfile(fullInput);
    expect(saved).toMatchObject({
      id: `${OWNER_ID}:${YEAR}`,
      ownerId: OWNER_ID,
      year: YEAR,
      groupFigures: fullInput.groupFigures,
      partEBaseline: fullInput.partEBaseline,
      competitiveEnterprise: fullInput.competitiveEnterprise,
      regulation10: { applied: true },
      declaration: { signerName: 'Dana Example', signerRole: 'CFO', signedOn: '2024-03-31' },
      partFInputs: fullInput.partFInputs,
      cellOverrides: [
        { cellId: 'partE.31.change', numberValue: -2.5, textValue: null },
        { cellId: 'partA.assessmentOffice', numberValue: null, textValue: 'Example Office' },
      ],
    });
    expect(saved.updatedAt).not.toBeNull();
    expect(await getProfile()).toEqual(saved);

    const raw = await rawRow(YEAR);
    expect(raw.declaration).toEqual({
      signerName: 'Dana Example',
      signerRole: 'CFO',
      signedOn: '2024-03-31',
    });
    expect(raw.cell_overrides).toEqual([
      { cellId: 'partE.31.change', value: -2.5 },
      { cellId: 'partA.assessmentOffice', value: 'Example Office' },
    ]);
  });

  it('keeps omitted blocks on a partial update and replaces provided ones whole', async () => {
    await updateProfile(fullInput);
    const updated = await updateProfile({
      groupFigures: { groupRevenueBillions: 9 },
      cellOverrides: [{ cellId: 'partF.36.corp', numberValue: 1 }],
    });
    // provided blocks replace the stored ones: groupEmployees and groupSalaries are gone
    expect(updated.groupFigures).toEqual({
      groupRevenueBillions: 9,
      groupEmployees: null,
      groupSalaries: null,
    });
    expect(updated.cellOverrides).toEqual([
      { cellId: 'partF.36.corp', numberValue: 1, textValue: null },
    ]);
    // omitted blocks are untouched
    expect(updated.partEBaseline).toMatchObject(fullInput.partEBaseline);
    expect(updated.competitiveEnterprise).toEqual({ indirect: true, directOverride: false });
    expect(updated.declaration?.signerName).toBe('Dana Example');
  });

  it('clears a block given an explicit null, and only that block', async () => {
    await updateProfile(fullInput);
    const cleared = await updateProfile({ declaration: null, cellOverrides: null });
    expect(cleared.declaration).toBeNull();
    expect(cleared.cellOverrides).toEqual([]);
    expect(cleared.groupFigures).toMatchObject(fullInput.groupFigures);

    const raw = await rawRow(YEAR);
    expect(raw.declaration).toEqual({});
    expect(raw.cell_overrides).toEqual([]);
  });

  it('fills the omitted blocks of a fresh partial insert with the column defaults', async () => {
    await updateProfile({ competitiveEnterprise: { indirect: false } });
    const raw = await rawRow(YEAR);
    expect(raw).toEqual({
      group_figures: {},
      part_e_baseline: {},
      competitive_enterprise: { indirect: false },
      regulation_10: {},
      declaration: {},
      part_f_inputs: {},
      cell_overrides: [],
    });
  });

  it('creates an empty row for an empty input on a fresh owner and year', async () => {
    const profile = await updateProfile({}, EMPTY_INPUT_YEAR);
    expect(profile.updatedAt).not.toBeNull();
    expect(profile.groupFigures).toBeNull();
    expect(profile.cellOverrides).toEqual([]);
  });

  it('keeps one row per owner and year', async () => {
    await updateProfile({ regulation10: { applied: true } });
    await updateProfile({ regulation10: { applied: false } });
    const [{ count }] = await withSuperuserClient(client =>
      client
        .query<{ count: string }>(
          `SELECT count(*) FROM ${qualifyTable('report_973_profiles')} WHERE owner_id = $1`,
          [OWNER_ID],
        )
        .then(result => result.rows),
    );
    expect(Number(count)).toBe(1);
    expect((await getProfile()).regulation10).toEqual({ applied: false });
  });

  it('keeps profiles of different years apart', async () => {
    await updateProfile({ regulation10: { applied: true } }, YEAR);
    expect((await getProfile(EMPTY_INPUT_YEAR)).regulation10).toBeNull();
  });

  it('rejects invalid input before writing', async () => {
    const cases: Array<Record<string, unknown>> = [
      { groupFigures: { groupEmployees: -1 } },
      { partFInputs: { productionAttribution: -0.01 } },
      { cellOverrides: [{ cellId: 'a', numberValue: 1e16 }] },
      { cellOverrides: [{ cellId: 'a' }] },
      { cellOverrides: [{ cellId: 'a', numberValue: 1, textValue: 'x' }] },
      {
        cellOverrides: [
          { cellId: 'a', numberValue: 1 },
          { cellId: ' a ', numberValue: 2 },
        ],
      },
      {
        cellOverrides: Array.from({ length: 201 }, (_, index) => ({
          cellId: `cell-${index}`,
          numberValue: index,
        })),
      },
    ];
    for (const input of cases) {
      const error = await expectError(UPDATE_PROFILE_MUTATION, {
        ownerId: OWNER_ID,
        year: YEAR,
        input,
      });
      expect(error.code, JSON.stringify(input).slice(0, 80)).toBe('BAD_USER_INPUT');
    }
    const [{ count }] = await withSuperuserClient(client =>
      client
        .query<{ count: string }>(
          `SELECT count(*) FROM ${qualifyTable('report_973_profiles')} WHERE owner_id = $1`,
          [OWNER_ID],
        )
        .then(result => result.rows),
    );
    expect(Number(count)).toBe(0);
  });

  it('refuses an impossible signing date at the TimelessDate scalar', async () => {
    const error = await expectError(UPDATE_PROFILE_MUTATION, {
      ownerId: OWNER_ID,
      year: YEAR,
      input: { declaration: { signedOn: '2024-02-30' } },
    });
    expect(error.message).toMatch(/2024-02-30|date/i);
  });

  describe('Part E baseline carry-forward', () => {
    const baseline2022 = { israelEmployees: 40, groupEmployees: 55, israelSalaries: 6_000_000 };

    it('inherits the latest earlier baseline, and reports the year it came from', async () => {
      await updateProfile({ partEBaseline: baseline2022 }, 2022);
      // a profile without its own baseline, and a year with no row at all
      await updateProfile({ regulation10: { applied: false } }, 2023);

      for (const year of [2023, 2024]) {
        const profile = await getProfile(year);
        expect(profile.partEBaseline).toBeNull();
        expect(profile.effectivePartEBaseline).toEqual({
          sourceYear: 2022,
          values: { ...baseline2022, groupSalaries: null },
        });
      }
    });

    it("lets the year's own baseline win, from then on", async () => {
      await updateProfile({ partEBaseline: baseline2022 }, 2022);
      await updateProfile({ partEBaseline: { israelEmployees: 45 } }, 2024);

      expect((await getProfile(2023)).effectivePartEBaseline?.sourceYear).toBe(2022);
      const own = await getProfile(2024);
      // the later baseline replaces the earlier one whole, it is not merged with it
      expect(own.effectivePartEBaseline).toEqual({
        sourceYear: 2024,
        values: {
          israelEmployees: 45,
          groupEmployees: null,
          israelSalaries: null,
          groupSalaries: null,
        },
      });
      expect((await getProfile(2025)).effectivePartEBaseline?.sourceYear).toBe(2024);
    });

    it('skips an empty baseline and never looks at later years', async () => {
      await updateProfile({ partEBaseline: baseline2022 }, 2022);
      await updateProfile({ partEBaseline: {} }, 2023);
      await updateProfile({ partEBaseline: { groupEmployees: 99 } }, 2025);

      expect((await getProfile(2023)).effectivePartEBaseline?.sourceYear).toBe(2022);
      expect((await getProfile(2024)).effectivePartEBaseline?.sourceYear).toBe(2022);
      expect((await getProfile(2022)).effectivePartEBaseline?.sourceYear).toBe(2022);
    });

    it('is null when no profile up to the year has a baseline', async () => {
      await updateProfile({ partEBaseline: baseline2022 }, 2025);
      expect((await getProfile(2024)).effectivePartEBaseline).toBeNull();
      await updateProfile({ partEBaseline: null }, 2025);
      expect((await getProfile(2025)).effectivePartEBaseline).toBeNull();
    });

    it("does not inherit from another owner's profile", async () => {
      await updateProfile({ partEBaseline: baseline2022 }, 2022);
      const other = await getProfile(2024, null, otherYoga);
      expect(other.effectivePartEBaseline).toBeNull();
    });
  });

  it('accepts the 200 override limit', async () => {
    const profile = await updateProfile({
      cellOverrides: Array.from({ length: 200 }, (_, index) => ({
        cellId: `cell-${index}`,
        numberValue: index,
      })),
    });
    expect(profile.cellOverrides).toHaveLength(200);
  });

  it('accepts 2017 and the current tenant year, and rejects years outside', async () => {
    for (const year of [2017, currentTenantYear()]) {
      expect((await updateProfile({ regulation10: { applied: false } }, year)).year).toBe(year);
    }
    for (const year of [2016, currentTenantYear() + 1, 40_000]) {
      const read = await expectError(PROFILE_QUERY, { ownerId: OWNER_ID, year });
      expect(read.code).toBe('BAD_USER_INPUT');
      const write = await expectError(UPDATE_PROFILE_MUTATION, {
        ownerId: OWNER_ID,
        year,
        input: {},
      });
      expect(write.code).toBe('BAD_USER_INPUT');
    }
  });

  describe('table constraints', () => {
    const insertRaw = (year: number, column: string, value: string) =>
      withSuperuserClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable('report_973_profiles')} (owner_id, year, ${column})
           VALUES ($1, $2, $3::jsonb)`,
          [OWNER_ID, year, value],
        ),
      );

    it('refuses a year before 2017', async () => {
      await expect(insertRaw(2016, 'group_figures', '{}')).rejects.toThrow(/year_check/);
    });

    it('refuses a block of the wrong JSON type', async () => {
      await expect(insertRaw(YEAR, 'group_figures', '[]')).rejects.toThrow(/objects_check/);
      await expect(insertRaw(YEAR, 'cell_overrides', '{}')).rejects.toThrow(/arrays_check/);
    });

    it('refuses more than 200 cell overrides', async () => {
      const overrides = JSON.stringify(
        Array.from({ length: 201 }, (_, index) => ({ cellId: `c${index}`, value: index })),
      );
      await expect(insertRaw(YEAR, 'cell_overrides', overrides)).rejects.toThrow(/arrays_check/);
    });
  });

  describe('roles', () => {
    it('lets an accountant of the business read and write', async () => {
      await updateProfile({ declaration: { signerName: 'Dana Example' } });
      const read = await getProfile(YEAR, OWNER_ID, accountantYoga);
      expect(read.declaration?.signerName).toBe('Dana Example');

      const written = await updateProfile(
        { regulation10: { applied: true } },
        YEAR,
        accountantYoga,
      );
      expect(written.regulation10).toEqual({ applied: true });
      expect(written.declaration?.signerName).toBe('Dana Example');
    });

    it('refuses a member whose role is not allowed', async () => {
      await updateProfile({ regulation10: { applied: true } });

      const read = await expectError(
        PROFILE_QUERY,
        { ownerId: OWNER_ID, year: YEAR },
        employeeYoga,
      );
      expect(read.code).toBe('FORBIDDEN');
      const write = await expectError(
        UPDATE_PROFILE_MUTATION,
        { ownerId: OWNER_ID, year: YEAR, input: { regulation10: null } },
        employeeYoga,
      );
      expect(write.code).toBe('FORBIDDEN');
      expect((await getProfile()).regulation10).toEqual({ applied: true });
    });
  });

  describe('tenant isolation', () => {
    it("forbids another tenant's user from reading or writing the owner's profile", async () => {
      await updateProfile({ declaration: { signerName: 'Dana Example' } });

      const read = await expectError(PROFILE_QUERY, { ownerId: OWNER_ID, year: YEAR }, otherYoga);
      expect(read.code).toBe('FORBIDDEN');

      const write = await expectError(
        UPDATE_PROFILE_MUTATION,
        { ownerId: OWNER_ID, year: YEAR, input: { declaration: null } },
        otherYoga,
      );
      expect(write.code).toBe('FORBIDDEN');

      // access is checked before the input, so invalid input is FORBIDDEN as well
      const invalidWrite = await expectError(
        UPDATE_PROFILE_MUTATION,
        { ownerId: OWNER_ID, year: YEAR, input: { groupFigures: { groupEmployees: -1 } } },
        otherYoga,
      );
      expect(invalidWrite.code).toBe('FORBIDDEN');

      expect((await getProfile()).declaration?.signerName).toBe('Dana Example');
    });

    it('shows the other tenant its own, empty, profile', async () => {
      await updateProfile({ declaration: { signerName: 'Dana Example' } });
      const profile = await getProfile(YEAR, null, otherYoga);
      expect(profile.ownerId).toBe(OTHER_OWNER_ID);
      expect(profile.declaration).toBeNull();
    });

    it('refuses a write to a business of the user other than the active one', async () => {
      // A second, older membership: the owner business stays the active (most recent) one
      await withSuperuserClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id, updated_at)
           VALUES ($1, $2, 'business_owner', now() - interval '1 day')
           ON CONFLICT DO NOTHING`,
          [USER_ID, OTHER_OWNER_ID],
        ),
      );
      try {
        // reading the other membership is fine
        expect((await getProfile(YEAR, OTHER_OWNER_ID)).ownerId).toBe(OTHER_OWNER_ID);

        const write = await expectError(UPDATE_PROFILE_MUTATION, {
          ownerId: OTHER_OWNER_ID,
          year: YEAR,
          input: { regulation10: { applied: true } },
        });
        expect(write.code).toBe('FORBIDDEN');
        expect(write.message).toMatch(/^Switch the active business to /);
      } finally {
        await withSuperuserClient(client =>
          client.query(
            `DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1 AND business_id = $2`,
            [USER_ID, OTHER_OWNER_ID],
          ),
        );
      }
      const [{ count }] = await withSuperuserClient(client =>
        client
          .query<{ count: string }>(
            `SELECT count(*) FROM ${qualifyTable('report_973_profiles')} WHERE owner_id = $1`,
            [OTHER_OWNER_ID],
          )
          .then(result => result.rows),
      );
      expect(Number(count)).toBe(0);
    });

    describe('RLS write path', () => {
      /** The provider's upsert, as plain SQL */
      const UPSERT = `
        INSERT INTO accounter_schema.report_973_profiles (owner_id, year, regulation_10)
        VALUES ($1, $2, '{"applied": true}'::jsonb)
        ON CONFLICT (owner_id, year) DO UPDATE SET
          regulation_10 = COALESCE('{"applied": true}'::jsonb, report_973_profiles.regulation_10)
        RETURNING owner_id`;

      /**
       * Runs `fn` with a scope that reads both owners and OTHER_OWNER_ID as the current (write)
       * business: a multi-business user who switched away from the owner. The statements under
       * test run as the non-superuser role through `runAsRlsRole`.
       */
      async function asOtherBusinessWithBothReadable<T>(fn: (client: PoolClient) => Promise<T>) {
        const client = await db.getPool().connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `SELECT set_config('app.current_business_id', $1, true),
                    set_config('app.current_business_scope', $2, true)`,
            [OTHER_OWNER_ID, `{${OWNER_ID},${OTHER_OWNER_ID}}`],
          );
          return await fn(client);
        } finally {
          await client.query('ROLLBACK');
          client.release();
        }
      }

      it('refuses an INSERT for a business other than the current one', async () => {
        await asOtherBusinessWithBothReadable(async client => {
          const insert = await runAsRlsRole(client, () =>
            client.query(
              `INSERT INTO accounter_schema.report_973_profiles (owner_id, year) VALUES ($1, $2)`,
              [OWNER_ID, YEAR],
            ),
          ).catch(error => error);
          expect((insert as { code?: string }).code).toBe('42501');

          // the current business itself can be written
          const own = await runAsRlsRole(client, () =>
            client.query(
              `INSERT INTO accounter_schema.report_973_profiles (owner_id, year) VALUES ($1, $2)`,
              [OTHER_OWNER_ID, YEAR],
            ),
          );
          expect(own.rowCount).toBe(1);
        });
      });

      it('lets the scope read but not update or delete the rows of another business', async () => {
        await updateProfile({ regulation10: { applied: false } });
        await asOtherBusinessWithBothReadable(async client => {
          const visible = await runAsRlsRole(client, () =>
            client.query(
              `SELECT owner_id FROM accounter_schema.report_973_profiles WHERE year = $1`,
              [YEAR],
            ),
          );
          expect(visible.rows.map(row => row.owner_id)).toEqual([OWNER_ID]);

          const updated = await runAsRlsRole(client, () =>
            client.query(
              `UPDATE accounter_schema.report_973_profiles SET regulation_10 = '{}'::jsonb WHERE owner_id = $1`,
              [OWNER_ID],
            ),
          );
          expect(updated.rowCount).toBe(0);

          const deleted = await runAsRlsRole(client, () =>
            client.query(`DELETE FROM accounter_schema.report_973_profiles WHERE owner_id = $1`, [
              OWNER_ID,
            ]),
          );
          expect(deleted.rowCount).toBe(0);
        });
        expect((await getProfile()).regulation10).toEqual({ applied: false });
      });

      it("refuses the provider's upsert onto another business's row, existing or not", async () => {
        await updateProfile({ regulation10: { applied: false } });
        await asOtherBusinessWithBothReadable(async client => {
          // an existing row: ON CONFLICT DO UPDATE meets the restrictive update policy
          const conflict = await runAsRlsRole(client, () =>
            client.query(UPSERT, [OWNER_ID, YEAR]),
          ).catch(error => error);
          expect((conflict as { code?: string }).code).toBe('42501');
        });
        await asOtherBusinessWithBothReadable(async client => {
          // a new row: the insert WITH CHECK refuses it
          const fresh = await runAsRlsRole(client, () =>
            client.query(UPSERT, [OWNER_ID, EMPTY_INPUT_YEAR]),
          ).catch(error => error);
          expect((fresh as { code?: string }).code).toBe('42501');
        });
        expect((await getProfile()).regulation10).toEqual({ applied: false });
      });
    });

    it("hides the owner's row from another tenant's RLS scope", async () => {
      await updateProfile({ declaration: { signerName: 'Dana Example' } });

      const visibleOwners = async (scopeOwnerId: string) => {
        const client = await db.getPool().connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `SELECT set_config('app.current_business_id', $1, true),
                    set_config('app.current_business_scope', $2, true)`,
            [scopeOwnerId, `{${scopeOwnerId}}`],
          );
          return await runAsRlsRole(client, async () => {
            const result = await client.query<{ owner_id: string }>(
              `SELECT owner_id FROM accounter_schema.report_973_profiles WHERE year = $1`,
              [YEAR],
            );
            return result.rows.map(row => row.owner_id);
          });
        } finally {
          await client.query('ROLLBACK');
          client.release();
        }
      };

      expect(await visibleOwners(OWNER_ID)).toEqual([OWNER_ID]);
      expect(await visibleOwners(OTHER_OWNER_ID)).toEqual([]);
    });
  });
});
