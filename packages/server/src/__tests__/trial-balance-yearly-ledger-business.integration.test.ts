import { createYoga } from 'graphql-yoga';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { BUSINESS_SCOPE_HEADER, parseBusinessScopeHeader } from '../plugins/business-scope-header.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { dropRlsRole, ensureRlsRole, RLS_TEST_ROLE } from './helpers/rls-role.js';
import { qualifyTable, testDbConfig } from './helpers/test-db-config.js';
import { pgTypeParsers } from '../shared/helpers/pg-type-parsers.js';

/**
 * The year-end trial balance and the yearly ledger are compared account by account, so both must be
 * of the same business. One user is a member of two invented businesses, ALPHA (the active one) and
 * BETA, each with books of its own over 2013 and 2014, years no other suite writes to.
 *
 * The requests run as a role that is not a superuser, so row-level security limits what they read as
 * it does in production. The setup and clean-up connect as the superuser.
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
                throw new Error(`${String(key)} is stubbed in this test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const ALPHA = makeUUID('business', 'trial-balance-business-alpha');
const BETA = makeUUID('business', 'trial-balance-business-beta');
const USER_ID = makeUUID('user', 'trial-balance-business-both');
const OWNERS = [ALPHA, BETA];
const label = (owner: string) => (owner === ALPHA ? 'alpha' : 'beta');

const SORT_CODES = { bank: 9101, revenue: 810, retained: 9301 } as const;
type EntityName = keyof typeof SORT_CODES;
const ENTITY_NAMES = Object.keys(SORT_CODES) as EntityName[];
const entityId = (owner: string, name: EntityName) =>
  makeUUID('tax-category', `trial-balance-business-${label(owner)}-${name}`);
const chargeId = (owner: string) => makeUUID('charge', `trial-balance-business-${label(owner)}`);

/** Income per year; the year before the report is retained earnings by then */
const INCOME: Record<string, { 2013: number; 2014: number }> = {
  [ALPHA]: { 2013: 1000, 2014: 300 },
  [BETA]: { 2013: 70, 2014: 20 },
};

const TRIAL_BALANCE = /* GraphQL */ `
  query ($filters: BusinessTransactionsFilter) {
    businessTransactionsSumFromLedgerRecords(filters: $filters) {
      ... on BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
        businessTransactionsSum {
          business {
            id
          }
          total {
            raw
          }
          openingBalance {
            raw
          }
          closingBalance {
            raw
          }
        }
        retainedEarningsAccount {
          id
        }
        priorYearsResult {
          raw
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

const YEARLY_LEDGER = /* GraphQL */ `
  query {
    yearlyLedgerReport(year: 2014) {
      financialEntitiesInfo {
        entity {
          id
        }
        openingBalance {
          raw
        }
        closingBalance {
          raw
        }
      }
      retainedEarningsAccount {
        id
      }
      priorYearsResult {
        raw
      }
    }
  }
`;

/** The tables the two reports and the sign-in of their caller read */
const READ_TABLES = [
  'business_users',
  'businesses_admin',
  'businesses_securities',
  'financial_entity_classification_history',
  'sort_code_classification_history',
  'sort_codes',
  'businesses',
  'tax_categories',
  'financial_entities',
  'ledger_records',
  'user_accounts',
];

const YEAR = { fromDate: '2014-01-01', toDate: '2014-12-31' };

type Balances = Record<string, { opening: number; closing: number }>;

let db: TestDatabase;
let rlsPool: Pool;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute(query: string, variables: Record<string, unknown>, scope?: string[]) {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(scope ? { 'x-business-scope': scope.join(',') } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await response.json();
  expect(json.errors).toBeUndefined();
  return json.data;
}

async function trialBalance(filters: Record<string, unknown> = {}, scope?: string[]) {
  const data = await execute(
    TRIAL_BALANCE,
    { filters: { ...YEAR, includeOpeningBalances: true, ...filters } },
    scope,
  );
  const result = data.businessTransactionsSumFromLedgerRecords;
  const accounts: Balances = {};
  for (const { business, openingBalance, closingBalance } of result.businessTransactionsSum) {
    accounts[business.id] = { opening: openingBalance.raw, closing: closingBalance.raw };
  }
  return {
    accounts,
    retainedEarningsAccount: result.retainedEarningsAccount?.id,
    priorYearsResult: result.priorYearsResult.raw,
  };
}

async function yearlyLedger(scope?: string[]) {
  const { yearlyLedgerReport: report } = await execute(YEARLY_LEDGER, {}, scope);
  const accounts: Balances = {};
  for (const { entity, openingBalance, closingBalance } of report.financialEntitiesInfo) {
    accounts[entity.id] = { opening: openingBalance.raw, closing: closingBalance.raw };
  }
  return {
    accounts,
    retainedEarningsAccount: report.retainedEarningsAccount?.id,
    priorYearsResult: report.priorYearsResult.raw,
  };
}

/** What both reports must say about a business's 2014 */
const booksOf = (owner: string) => ({
  accounts: {
    [entityId(owner, 'bank')]: {
      opening: -INCOME[owner][2013],
      closing: -INCOME[owner][2013] - INCOME[owner][2014],
    },
    [entityId(owner, 'revenue')]: { opening: 0, closing: INCOME[owner][2014] },
    [entityId(owner, 'retained')]: { opening: INCOME[owner][2013], closing: INCOME[owner][2013] },
  },
  retainedEarningsAccount: entityId(owner, 'retained'),
  priorYearsResult: INCOME[owner][2013],
});

async function withOwnerClient(owner: string, fn: (client: PoolClient) => Promise<void>) {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [owner]);
    await fn(client);
  } finally {
    client.release();
  }
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeOwners() {
  for (const owner of OWNERS) {
    await withOwnerClient(owner, async client => {
      const entityIds = ENTITY_NAMES.map(name => entityId(owner, name));
      for (const table of ['ledger_records', 'charges']) {
        await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [owner]);
      }
      await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE business_id = $1`, [
        owner,
      ]);
      await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [owner]);
      for (const table of ['tax_categories', 'financial_entities']) {
        await client.query(`DELETE FROM ${qualifyTable(table)} WHERE id = ANY($1)`, [entityIds]);
      }
      await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = $1`, [owner]);
      await client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
        [owner],
      );
      for (const table of ['businesses', 'financial_entities']) {
        await client.query(`DELETE FROM ${qualifyTable(table)} WHERE id = $1`, [owner]);
      }
    });
  }
}

async function createOwner(owner: string) {
  await withOwnerClient(owner, async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, $2, 'business', NULL)`,
      [owner, `Trial balance business ${label(owner)}`],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [owner],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [owner],
    );
    for (const name of ENTITY_NAMES) {
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES ($1, $2, $3)`,
        [SORT_CODES[name], name, owner],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
         VALUES ($1, $2, 'tax_category', $3, $4)`,
        [entityId(owner, name), `${label(owner)} ${name}`, owner, SORT_CODES[name]],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
        [entityId(owner, name), owner],
      );
    }
    await copyAdminContext(client, SEEDED_ADMIN_ID, owner, {
      retained_earnings_tax_category_id: entityId(owner, 'retained'),
    });
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [chargeId(owner), owner, 'Trial balance business books'],
    );
    for (const [year, amount] of Object.entries(INCOME[owner])) {
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
            credit_local_amount1, currency, invoice_date, value_date)
         VALUES ($1, $2, $3, $4, $5, $4, 'ILS', $6, $6)`,
        [
          owner,
          chargeId(owner),
          entityId(owner, 'bank'),
          amount,
          entityId(owner, 'revenue'),
          `${year}-06-30`,
        ],
      );
    }
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwners();
  for (const owner of OWNERS) {
    await createOwner(owner);
  }
  await withOwnerClient(ALPHA, async client => {
    await ensureUserAccount(client, USER_ID);
    // the most recently updated membership is the primary one, so ALPHA is active by default
    for (const [owner, updatedAt] of [
      [BETA, '2020-01-01'],
      [ALPHA, '2030-01-01'],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id, updated_at)
         VALUES ($1, $2, 'business_owner', $3)`,
        [USER_ID, owner, updatedAt],
      );
    }
  });

  await ensureRlsRole(db.getPool(), {
    grants: READ_TABLES.map(table => ({ table, privileges: 'SELECT' })),
  });
  // pg runs a client's queries in order, so the role is dropped before the first statement
  rlsPool = new Pool({ ...testDbConfig, max: 4, types: pgTypeParsers });
  rlsPool.on('connect', client => {
    void client.query(`SET ROLE ${RLS_TEST_ROLE}`);
  });

  const { application, transformedSchema } = await createGraphQLApp(env, rlsPool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: ({ request }) => ({
      env,
      pool: rlsPool,
      rawAuth: {
        authType: 'devBypass',
        token: USER_ID,
        requestedBusinessScope: parseBusinessScopeHeader(
          request.headers.get(BUSINESS_SCOPE_HEADER),
        ),
      },
    }),
  });
});

afterAll(async () => {
  if (db) {
    await rlsPool?.end();
    await dropRlsRole(db.getPool());
    await removeOwners();
  }
});

describe('the business of the trial balance and the yearly ledger', () => {
  it('is the active one on both, for a user of two businesses who names none', async () => {
    expect(await trialBalance()).toEqual(booksOf(ALPHA));
    expect(await yearlyLedger()).toEqual(booksOf(ALPHA));
  });

  it('stays the active one whatever the order of the businesses in scope', async () => {
    const scope = [BETA, ALPHA];
    expect(await trialBalance({}, scope)).toEqual(booksOf(ALPHA));
    expect(await yearlyLedger(scope)).toEqual(booksOf(ALPHA));
  });

  it('follows the scope on both when it is narrowed to the other business', async () => {
    expect(await trialBalance({}, [BETA])).toEqual(booksOf(BETA));
    expect(await yearlyLedger([BETA])).toEqual(booksOf(BETA));
  });

  it('is the named business on the trial balance, and all of them when several are named', async () => {
    expect(await trialBalance({ ownerIds: [BETA] })).toEqual(booksOf(BETA));

    const combined = await trialBalance({ ownerIds: [ALPHA, BETA] });
    expect(Object.keys(combined.accounts)).toHaveLength(4);
    expect(combined.retainedEarningsAccount).toBeUndefined();
    expect(combined.priorYearsResult).toBe(1070);
  });

  it('leaves plain sums, which are not a trial balance, over every business in scope', async () => {
    const data = await execute(TRIAL_BALANCE.replace(/priorYearsResult \{\s*raw\s*\}/, ''), {
      filters: YEAR,
    });
    const sums = data.businessTransactionsSumFromLedgerRecords.businessTransactionsSum;
    expect(sums.map((sum: { business: { id: string } }) => sum.business.id).sort()).toEqual(
      OWNERS.flatMap(owner => [entityId(owner, 'bank'), entityId(owner, 'revenue')]).sort(),
    );
  });
});
