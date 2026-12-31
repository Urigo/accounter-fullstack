import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The trial balance and the yearly ledger classify an account by the sort code it had in the report
 * year. In the invented books below the account `moved` was an expense account until the end of
 * 2016 and is a balance sheet account since, so its balance is carried forward only from 2017.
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
const OWNER = makeUUID('business', 'report-year-sort-codes');
const USER_ID = makeUUID('user', 'report-year-sort-codes');
const CHARGE_ID = makeUUID('charge', 'report-year-sort-codes');

const SORT_CODES = { bank: 9101, revenue: 810, moved: 9201, retained: 9301 } as const;
type EntityName = keyof typeof SORT_CODES;
const ENTITY_NAMES = Object.keys(SORT_CODES) as EntityName[];
const PAST_SORT_CODE = 920;
const LAST_YEAR_AS_EXPENSE = 2016;
const entityId = (name: EntityName) => makeUUID('tax-category', `report-year-sort-codes-${name}`);

/** debit account, credit account, amount, date */
const RECORDS: [debit: EntityName, credit: EntityName, amount: number, date: string][] = [
  ['bank', 'revenue', 1000, '2015-06-30'],
  ['moved', 'bank', 300, '2015-07-31'],
  ['bank', 'revenue', 500, '2016-06-30'],
  ['moved', 'bank', 40, '2016-07-31'],
  ['bank', 'revenue', 70, '2017-06-30'],
];

const TRIAL_BALANCE = /* GraphQL */ `
  query ($filters: BusinessTransactionsFilter) {
    businessTransactionsSumFromLedgerRecords(filters: $filters) {
      ... on BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
        businessTransactionsSum {
          business {
            id
            sortCode {
              key
            }
          }
          sortCode {
            key
            name
          }
          openingBalance {
            raw
          }
          closingBalance {
            raw
          }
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
  query ($year: Int!) {
    yearlyLedgerReport(year: $year) {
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
      priorYearsResult {
        raw
      }
    }
  }
`;

type Accounts = Record<string, { sortCode?: number; opening?: number; closing?: number }>;

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute(query: string, variables: Record<string, unknown>) {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await response.json();
  expect(json.errors).toBeUndefined();
  return json.data;
}

const nameOf = (id: string) => ENTITY_NAMES.find(name => entityId(name) === id)!;

async function sums(filters: Record<string, unknown>) {
  const data = await execute(TRIAL_BALANCE, { filters: { ownerIds: [OWNER], ...filters } });
  const result = data.businessTransactionsSumFromLedgerRecords;
  expect(result.message).toBeUndefined();
  return result;
}

async function trialBalance(year: number) {
  const result = await sums({
    fromDate: `${year}-01-01`,
    toDate: `${year}-12-31`,
    includeOpeningBalances: true,
  });
  const accounts: Accounts = {};
  for (const sum of result.businessTransactionsSum) {
    accounts[nameOf(sum.business.id)] = {
      sortCode: sum.sortCode?.key,
      opening: sum.openingBalance?.raw,
      closing: sum.closingBalance?.raw,
    };
  }
  return { accounts, priorYearsResult: result.priorYearsResult.raw };
}

async function yearlyLedger(year: number) {
  const { yearlyLedgerReport: report } = await execute(YEARLY_LEDGER, { year });
  const accounts: Accounts = {};
  for (const card of report.financialEntitiesInfo) {
    accounts[nameOf(card.entity.id)] = {
      opening: card.openingBalance.raw,
      closing: card.closingBalance.raw,
    };
  }
  return { accounts, priorYearsResult: report.priorYearsResult.raw };
}

async function withOwnerClient(fn: (client: PoolClient) => Promise<void>) {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [OWNER]);
    await fn(client);
  } finally {
    client.release();
  }
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeOwner() {
  await withOwnerClient(async client => {
    const entityIds = ENTITY_NAMES.map(entityId);
    for (const table of [
      'financial_entity_classification_history',
      'ledger_records',
      'charges',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER]);
    }
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE business_id = $1`, [
      OWNER,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER]);
    for (const table of ['tax_categories', 'financial_entities']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE id = ANY($1)`, [entityIds]);
    }
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = $1`, [OWNER]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER],
    );
    for (const table of ['businesses', 'financial_entities']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE id = $1`, [OWNER]);
    }
  });
}

async function createOwner() {
  await withOwnerClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Report year sort codes', 'business', NULL)`,
      [OWNER],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [OWNER],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER],
    );
    for (const [name, key] of [...Object.entries(SORT_CODES), ['past expense', PAST_SORT_CODE]]) {
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES ($1, $2, $3)`,
        [key, name, OWNER],
      );
    }
    for (const name of ENTITY_NAMES) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
         VALUES ($1, $2, 'tax_category', $3, $4)`,
        [entityId(name), name, OWNER, SORT_CODES[name]],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
        [entityId(name), OWNER],
      );
    }
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entity_classification_history')}
         (owner_id, financial_entity_id, field, until_year, int_value)
       VALUES ($1, $2, 'SORT_CODE', $3, $4)`,
      [OWNER, entityId('moved'), LAST_YEAR_AS_EXPENSE, PAST_SORT_CODE],
    );
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER, {
      retained_earnings_tax_category_id: entityId('retained'),
    });
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [CHARGE_ID, OWNER, 'Report year sort codes books'],
    );
    for (const [debit, credit, amount, date] of RECORDS) {
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
            credit_local_amount1, currency, invoice_date, value_date)
         VALUES ($1, $2, $3, $4, $5, $4, 'ILS', $6, $6)`,
        [OWNER, CHARGE_ID, entityId(debit), amount, entityId(credit), date],
      );
    }
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER],
    );
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwner();
  await createOwner();

  const { application, transformedSchema } = await createGraphQLApp(env, db.getPool());
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({
      env,
      pool: db.getPool(),
      rawAuth: { authType: 'devBypass', token: USER_ID },
    }),
  });
});

afterAll(async () => {
  if (db) {
    await removeOwner();
  }
});

describe('the sort codes of the trial balance', () => {
  it('are those of the report year, while the account was an expense account', async () => {
    const { accounts, priorYearsResult } = await trialBalance(2016);

    expect(accounts.moved).toEqual({ sortCode: PAST_SORT_CODE, opening: 0, closing: -40 });
    expect(accounts.retained).toEqual({
      sortCode: SORT_CODES.retained,
      opening: 700,
      closing: 700,
    });
    expect(priorYearsResult).toBe(700);
  });

  it('are the new ones from the year of the change', async () => {
    const { accounts, priorYearsResult } = await trialBalance(2017);

    expect(accounts.moved).toEqual({ sortCode: SORT_CODES.moved, opening: -340, closing: -340 });
    expect(priorYearsResult).toBe(1500);
  });

  it('give the same accounts and amounts as the yearly ledger, in both years', async () => {
    for (const year of [2016, 2017]) {
      const { accounts, priorYearsResult } = await trialBalance(year);
      const amounts: Accounts = {};
      for (const [name, { opening, closing }] of Object.entries(accounts)) {
        amounts[name] = { opening, closing };
      }
      expect({ accounts: amounts, priorYearsResult }).toEqual(await yearlyLedger(year));
    }
  });

  it('come with their name, next to the sort code the account has today', async () => {
    // a period that starts mid-year has no opening balances, and is of that year all the same
    const { businessTransactionsSum } = await sums({
      fromDate: '2016-07-01',
      toDate: '2016-12-31',
    });
    const moved = businessTransactionsSum.find(
      (sum: { business: { id: string } }) => sum.business.id === entityId('moved'),
    );

    expect(moved.sortCode).toEqual({ key: PAST_SORT_CODE, name: 'past expense' });
    expect(moved.business.sortCode).toEqual({ key: SORT_CODES.moved });
  });
});
