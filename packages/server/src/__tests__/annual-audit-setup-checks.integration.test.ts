import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The company and year setup step of the annual audit (`annualAuditSetupChecks`) through the real
 * application: the facts are gathered from the providers and the form 1214 / 973 reports are
 * assembled without the books. The suite brings its own business (made-up identity) and users.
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
                throw new Error(`${String(key)} is stubbed in the annual audit setup test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'annual-audit-setup-owner');
const USER_ID = makeUUID('user', 'annual-audit-setup-user');
/** Belongs to no business of the suite: outside the owner's read scope */
const OUTSIDER_ID = makeUUID('user', 'annual-audit-setup-outsider');
const OUTSIDER_BUSINESS_ID = makeUUID('business', 'annual-audit-setup-outsider-business');
const YEAR = 2023;

const QUERY = /* GraphQL */ `
  query AnnualAuditSetupChecksIntegration($ownerId: UUID!, $year: Int!) {
    annualAuditSetupChecks(ownerId: $ownerId, year: $year) {
      id
      ownerId
      year
      status
      items {
        id
        checkId
        area
        severity
        message
        target
        details
      }
    }
  }
`;

const INSERT_REGIME = /* GraphQL */ `
  mutation AnnualAuditSetupRegime($ownerId: UUID, $input: TaxIncentiveRegimeInput!) {
    insertTaxIncentiveRegime(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

const INSERT_ASSET = /* GraphQL */ `
  mutation AnnualAuditSetupAsset($ownerId: UUID, $input: BenefitedIntangibleAssetInput!) {
    insertBenefitedIntangibleAsset(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

type SetupChecks = {
  id: string;
  ownerId: string;
  year: number;
  status: string;
  items: {
    id: string;
    checkId: string;
    area: string;
    severity: 'ERROR' | 'WARNING' | 'INFO';
    message: string;
    target: string;
    details: string[];
  }[];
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

const checks = () =>
  execute<{ annualAuditSetupChecks: SetupChecks }>(QUERY, { ownerId: OWNER_ID, year: YEAR }).then(
    data => data.annualAuditSetupChecks,
  );

async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [OWNER_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

async function removeRegimes() {
  await withOwnerClient(async client => {
    for (const table of [
      'benefited_intangible_assets',
      'tax_incentive_regimes',
      'annual_audit_step_status',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
    }
  });
}

async function removeOwner() {
  await removeRegimes();
  const ids = [OWNER_ID, OUTSIDER_BUSINESS_ID];
  await withOwnerClient(async client => {
    await client.query(
      `DELETE FROM ${qualifyTable('corporate_tax_variables')} WHERE owner_id = ANY($1)`,
      [ids],
    );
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
  // an admin business without an incorporation date or a representative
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
    await createBusiness(client, OWNER_ID, 'Setup Example Ltd');
    await createBusiness(client, OUTSIDER_BUSINESS_ID, 'Setup Outsider Ltd');
    for (const [userId, businessId] of [
      [USER_ID, OWNER_ID],
      [OUTSIDER_ID, OUTSIDER_BUSINESS_ID],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, 'business_owner')`,
        [userId, businessId],
      );
    }
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, '2000-01-01', 23, 23, $1)`,
      [OWNER_ID],
    );
  });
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
});

beforeEach(removeRegimes);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwner();
});

describe('annualAuditSetupChecks', () => {
  it('lists what the business lacks, and is pending while a required fact is missing', async () => {
    const result = await checks();
    expect(result.id).toBe(`${OWNER_ID}:${YEAR}`);
    expect(result.status).toBe('PENDING');
    const byId = new Map(result.items.map(item => [item.checkId, item]));
    expect(byId.get('identity.incorporationDate.missing')).toMatchObject({
      id: `${OWNER_ID}:${YEAR}:identity.incorporationDate.missing`,
      area: 'IDENTITY',
      severity: 'ERROR',
      target: 'BUSINESS_ADMIN',
    });
    expect(byId.get('shareholders.missing')?.severity).toBe('ERROR');
    expect(byId.get('representative.name.missing')?.severity).toBe('WARNING');
    expect(byId.get('yearlyIds.withholdingFile.missing')?.severity).toBe('WARNING');
    expect(byId.get('profile1214.missing')?.severity).toBe('WARNING');
    // the books' identity is complete: name, file number and address are not reported
    expect(byId.has('identity.name.missing')).toBe(false);
    expect(byId.has('identity.fileNumber.missing')).toBe(false);
    expect(byId.has('identity.address.missing')).toBe(false);
    // a rate is recorded and no regime: nothing to say about the rate
    expect(byId.has('regimes.taxRate.missing')).toBe(false);
    expect(byId.get('form973.notRequired')?.severity).toBe('INFO');
    expect(byId.get('form901a.notRequired')?.severity).toBe('INFO');
    // errors first
    const severities = result.items.map(item => item.severity);
    expect(severities).toEqual(
      [...severities].sort(
        (a, b) =>
          ['ERROR', 'WARNING', 'INFO'].indexOf(a) - ['ERROR', 'WARNING', 'INFO'].indexOf(b),
      ),
    );
  });

  it('checks form 973 for a technological enterprise, without reading the books', async () => {
    await execute(INSERT_REGIME, {
      ownerId: OWNER_ID,
      input: {
        regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
        isIndustrial: false,
        developmentArea: 'OTHER',
        fromYear: 2020,
      },
    });
    let result = await checks();
    let byId = new Map(result.items.map(item => [item.checkId, item]));
    expect(byId.get('form973.assets.missing')).toMatchObject({
      severity: 'ERROR',
      target: 'TAX_INCENTIVES',
    });
    expect(byId.get('form973.profile.missing')?.severity).toBe('WARNING');
    expect(byId.get('form973.rndEmployees.missing')?.target).toBe('WORKERS');
    // the regime holds the regular rate: the reduced one may be missing
    expect(byId.get('regimes.regimeWithRegularRate')?.severity).toBe('WARNING');
    // the report's own Part A finding: no approval status on the regime
    expect(byId.get('form973.partA.approvalUnanswered')?.target).toBe('TAX_INCENTIVES');

    await execute(INSERT_ASSET, {
      ownerId: OWNER_ID,
      input: {
        kind: 'SOFTWARE',
        description: 'Example product',
        developmentStartDate: '2019-06-01',
        fromYear: 2021,
      },
    });
    result = await checks();
    byId = new Map(result.items.map(item => [item.checkId, item]));
    expect(byId.has('form973.assets.missing')).toBe(false);
  });

  it('reads the 901א competitiveness test for a preferred enterprise', async () => {
    await execute(INSERT_REGIME, {
      ownerId: OWNER_ID,
      input: { regime: 'PREFERRED_ENTERPRISE', isIndustrial: true, fromYear: 2020 },
    });
    const result = await checks();
    const byId = new Map(result.items.map(item => [item.checkId, item]));
    expect(byId.get('form901a.required')?.severity).toBe('INFO');
    expect(byId.has('form973.notRequired')).toBe(false);
    expect(byId.has('form973.assets.missing')).toBe(false);
  });

  it('refuses a caller outside the business', async () => {
    const json = await executeRaw<{ annualAuditSetupChecks: SetupChecks }>(
      QUERY,
      { ownerId: OWNER_ID, year: YEAR },
      outsiderYoga,
    );
    expect(json.errors?.length).toBeGreaterThan(0);
    expect(json.data?.annualAuditSetupChecks ?? null).toBeNull();
  });
});

describe('the opening balance check of step 3', () => {
  it('is not read for a caller outside the business', async () => {
    const json = await executeRaw<{ annualAuditOpeningBalanceCheck: { id: string } | null }>(
      /* GraphQL */ `
        query AnnualAuditOpeningBalanceCheckOutsider($ownerId: UUID!, $year: Int!) {
          annualAuditOpeningBalanceCheck(ownerId: $ownerId, year: $year) {
            id
          }
        }
      `,
      { ownerId: OWNER_ID, year: YEAR },
      outsiderYoga,
    );
    expect(json.errors?.length).toBeGreaterThan(0);
    expect(json.data?.annualAuditOpeningBalanceCheck ?? null).toBeNull();
  });

  it('takes no explanation from a caller outside the business', async () => {
    const json = await executeRaw<{ setAnnualAuditOpeningBalanceExplanation: { id: string } }>(
      /* GraphQL */ `
        mutation AnnualAuditOpeningBalanceExplanationOutsider(
          $input: SetAnnualAuditOpeningBalanceExplanationInput!
        ) {
          setAnnualAuditOpeningBalanceExplanation(input: $input) {
            id
          }
        }
      `,
      {
        input: {
          ownerId: OWNER_ID,
          year: YEAR,
          entityId: OWNER_ID,
          explanation: 'Written from outside',
        },
      },
      outsiderYoga,
    );
    expect(json.errors?.length).toBeGreaterThan(0);
    expect(json.data?.setAnnualAuditOpeningBalanceExplanation ?? null).toBeNull();
  });
});

describe('the trial balance export of step 10', () => {
  type Recorded = {
    recordAnnualAuditTrialBalanceExport: {
      stepId: string;
      status: string;
      notes: string | null;
      evidence: string;
    };
  };
  const RECORD = /* GraphQL */ `
    mutation AnnualAuditRecordExport($input: RecordAnnualAuditTrialBalanceExportInput!) {
      recordAnnualAuditTrialBalanceExport(input: $input) {
        stepId
        status
        notes
        evidence
      }
    }
  `;
  const input = (year = YEAR) => ({ input: { ownerId: OWNER_ID, year } });

  const rows = () =>
    withOwnerClient(async client => {
      const result = await client.query<{ year: number; status: string; notes: string | null }>(
        `SELECT year, status, notes FROM ${qualifyTable('annual_audit_step_status')}
         WHERE owner_id = ANY($1) AND step_id = '10'`,
        [[OWNER_ID, OUTSIDER_BUSINESS_ID]],
      );
      return result.rows;
    });

  it('records the time and leaves the status and the notes as they are', async () => {
    const first = await execute<Recorded>(RECORD, input());
    expect(first.recordAnnualAuditTrialBalanceExport).toMatchObject({
      stepId: '10',
      status: 'PENDING',
    });
    const { lastExportedAt } = JSON.parse(first.recordAnnualAuditTrialBalanceExport.evidence);
    expect(Math.abs(Date.now() - new Date(lastExportedAt).getTime())).toBeLessThan(60_000);

    await withOwnerClient(client =>
      client.query(
        `UPDATE ${qualifyTable('annual_audit_step_status')}
         SET status = 'COMPLETED', notes = 'Example note' WHERE owner_id = $1 AND step_id = '10'`,
        [OWNER_ID],
      ),
    );
    await execute<Recorded>(RECORD, input());
    expect(await rows()).toEqual([{ year: YEAR, status: 'COMPLETED', notes: 'Example note' }]);
  });

  it('records an export of a year whose ledger is locked', async () => {
    const lock = (date: string | null) =>
      withOwnerClient(client =>
        client.query(
          `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`,
          [date, OWNER_ID],
        ),
      );
    await lock(`${YEAR}-12-31`);
    try {
      await execute<Recorded>(RECORD, input());
      expect(await rows()).toHaveLength(1);
    } finally {
      await lock(null);
    }
  });

  it('refuses a year out of range, and a caller of another business, and stores nothing', async () => {
    for (const year of [-1, 40_000]) {
      const json = await executeRaw<Recorded>(RECORD, input(year));
      expect(json.errors?.[0]?.message).toBe(
        `Invalid year ${year}: expected a tax year from 2000 to 2100`,
      );
    }
    const outside = await executeRaw<Recorded>(RECORD, input(), outsiderYoga);
    expect(outside.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(await rows()).toEqual([]);
  });
});
