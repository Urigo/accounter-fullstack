import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * `depreciationOpeningReclassificationDraft` through the real application and a real database.
 *
 * The owner has two assets, bought on 2023-01-01: computers for 9,000 at 33% a year (R&D) and
 * furniture for 6,000 at 10% a year (general and management). Its depreciation charges of 2023
 * and 2024 are generated to the one accumulated depreciation account. All data here is made up.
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
                throw new Error(
                  `${String(key)} is stubbed in the depreciation opening draft test`,
                );
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'depreciation-opening-draft-owner');
const OTHER_OWNER_ID = makeUUID('business', 'depreciation-opening-draft-other-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owners' */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'depreciation-opening-draft-user');
const OTHER_USER_ID = makeUUID('user', 'depreciation-opening-draft-other-user');
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];
const USERS = [USER_ID, OTHER_USER_ID];

const COMPUTERS = makeUUID('depreciation-category', 'depreciation-opening-draft-computers');
const FURNITURE = makeUUID('depreciation-category', 'depreciation-opening-draft-furniture');
const CATEGORIES = [COMPUTERS, FURNITURE];

const LOCK_DATE = '2024-12-31';


type AccountKey =
  | 'accumulated' // the one accumulated depreciation account of the admin context
  | 'accumulatedComputers'
  | 'accumulatedFurniture'
  | 'rndExpenses'
  | 'gnmExpenses'
  | 'marketingExpenses'
  | 'assets'
  | 'othersAccumulated'; // an account of the other business

const accounts = {} as Record<AccountKey, string>;
const charges = {} as Record<'purchase' | 'depreciation2024' | 'depreciation2025', string>;

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let currentUser = USER_ID;

async function run(
  query: string,
  variables: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Promise<GraphQLResponse> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse;
}

const regenerate = (chargeId: string) =>
  run(
    /* GraphQL */ `
      mutation ($chargeIds: [UUID!]!) {
        regenerateLedgerRecords(chargeIds: $chargeIds) {
          __typename
          ... on CommonError {
            message
          }
        }
      }
    `,
    { chargeIds: [chargeId] },
  );

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

async function seedRow(
  categoryId: string,
  effectiveFromYear: number,
  account: AccountKey,
  ownerId = OWNER_ID,
) {
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('depreciation_category_accounts')}
         (owner_id, category_id, effective_from_year, accumulated_depreciation_tax_category_id)
       VALUES ($1, $2, $3, $4)`,
      [ownerId, categoryId, effectiveFromYear, accounts[account]],
    ),
  );
}

const setLedgerLock = (date: string | null, ownerId = OWNER_ID) =>
  withSuperuserClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`, [
      date,
      ownerId,
    ]),
  );

async function seedOwner(client: PoolClient, id: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [id, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
    [id],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [id],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
    [id],
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, id);
}

async function seedTaxCategory(client: PoolClient, ownerId: string, name: string) {
  const id = randomUUID();
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'tax_category', $3)`,
    [id, `depreciation-opening-draft ${name}`, ownerId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
    [id, ownerId],
  );
  return id;
}

async function seedCharge(
  client: PoolClient,
  fields: { description: string; type?: 'FINANCIAL'; taxCategoryId?: string },
) {
  const id = randomUUID();
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description, type, tax_category_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, OWNER_ID, fields.description, fields.type ?? null, fields.taxCategoryId ?? null],
  );
  return id;
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeEverything() {
  await withSuperuserClient(async client => {
    for (const table of [
      'depreciation_category_accounts',
      'ledger_records',
      'depreciation',
      'charges',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [OWNERS]);
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      USERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE owner_id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = ANY($1) AND id <> ALL($1)`,
      [OWNERS],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [OWNERS],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [OWNERS]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('depreciation_categories')} WHERE id = ANY($1)`, [
      CATEGORIES,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeEverything();

  await withSuperuserClient(async client => {
    await seedOwner(client, OWNER_ID, 'Depreciation category accounts owner');
    await seedOwner(client, OTHER_OWNER_ID, 'Depreciation category accounts other owner');
    await ensureUserAccount(client, USER_ID);
    await ensureUserAccount(client, OTHER_USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner'), ($3, $4, 'business_owner')`,
      [USER_ID, OWNER_ID, OTHER_USER_ID, OTHER_OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('depreciation_categories')} (id, name, percentage)
       VALUES ($1, 'Test computers', 33), ($2, 'Test furniture', 10)`,
      [COMPUTERS, FURNITURE],
    );

    for (const key of [
      'accumulated',
      'accumulatedComputers',
      'accumulatedFurniture',
      'rndExpenses',
      'gnmExpenses',
      'marketingExpenses',
      'assets',
    ] as const) {
      accounts[key] = await seedTaxCategory(client, OWNER_ID, key);
    }
    accounts.othersAccumulated = await seedTaxCategory(client, OTHER_OWNER_ID, 'accumulated');
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET accumulated_depreciation_tax_category_id = $2,
           rnd_depreciation_expenses_tax_category_id = $3,
           gnm_depreciation_expenses_tax_category_id = $4,
           marketing_depreciation_expenses_tax_category_id = $5
       WHERE id = $1`,
      [
        OWNER_ID,
        accounts.accumulated,
        accounts.rndExpenses,
        accounts.gnmExpenses,
        accounts.marketingExpenses,
      ],
    );

    charges.purchase = await seedCharge(client, {
      description: 'Office equipment',
      taxCategoryId: accounts.assets,
    });
    await client.query(
      `INSERT INTO ${qualifyTable('depreciation')}
         (charge_id, owner_id, amount, currency, activation_date, type, category)
       VALUES ($1, $2, 9000, 'ILS', '2023-01-01', 'RESEARCH_AND_DEVELOPMENT', $3),
              ($1, $2, 6000, 'ILS', '2023-01-01', 'GENERAL_AND_MANAGEMENT', $4)`,
      [charges.purchase, OWNER_ID, COMPUTERS, FURNITURE],
    );
    charges.depreciation2024 = await seedCharge(client, {
      description: 'Depreciation expenses for 2024',
      type: 'FINANCIAL',
      taxCategoryId: accounts.accumulated,
    });
    charges.depreciation2025 = await seedCharge(client, {
      description: 'Depreciation expenses for 2025',
      type: 'FINANCIAL',
      taxCategoryId: accounts.accumulated,
    });
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      ...agentPlugins(transformedSchema, { confirmationSecret: 'depreciation-opening-draft' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: currentUser } }),
  });
});

/** Back to the seeded state: no category accounts, no generated ledger, the lock on, an empty log */
beforeEach(async () => {
  currentUser = USER_ID;
  await withSuperuserClient(async client => {
    await client.query(
      `DELETE FROM ${qualifyTable('depreciation_category_accounts')} WHERE owner_id = ANY($1)`,
      [OWNERS],
    );
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      OWNERS,
    ]);
  });
  await setLedgerLock(LOCK_DATE);
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeEverything();
  await db.close();
});

const DRAFT = /* GraphQL */ `
  query ($year: Int!) {
    depreciationOpeningReclassificationDraft(year: $year) {
      year
      date
      groups {
        category {
          id
        }
        openingAccumulatedDepreciation {
          raw
        }
        accountBefore {
          id
        }
        accountFrom {
          id
        }
      }
      lines {
        debitAccount {
          id
        }
        creditAccount {
          id
        }
        amount {
          raw
        }
        openingAccumulatedDepreciation {
          raw
        }
        alreadyTransferred {
          raw
        }
      }
      balances {
        account {
          id
        }
        ledgerBalance {
          raw
        }
        assetBasedBalance {
          raw
        }
        difference {
          raw
        }
      }
      postedTransfers {
        date
        debitAccount {
          id
        }
        creditAccount {
          id
        }
        amount {
          raw
        }
        description
      }
    }
  }
`;

type Money = { raw: number };
type Account = { id: string };
type Draft = {
  year: number;
  date: string;
  groups: {
    category: Account;
    openingAccumulatedDepreciation: Money;
    accountBefore: Account;
    accountFrom: Account;
  }[];
  lines: {
    debitAccount: Account;
    creditAccount: Account;
    amount: Money;
    openingAccumulatedDepreciation: Money;
    alreadyTransferred: Money;
  }[];
  balances: {
    account: Account;
    ledgerBalance: Money;
    assetBasedBalance: Money;
    difference: Money;
  }[];
  postedTransfers: {
    date: string;
    debitAccount: Account;
    creditAccount: Account;
    amount: Money;
    description: string | null;
  }[];
};

async function draft(year: number): Promise<Draft> {
  const result = await run(DRAFT, { year });
  expect(result.errors).toBeUndefined();
  return result.data?.depreciationOpeningReclassificationDraft as Draft;
}

const name = (id: string) => Object.entries(accounts).find(([, value]) => value === id)?.[0] ?? id;

/** A ledger record moving `amount` from `debit` to `credit`, as a manual entry leaves it */
async function seedTransfer(date: string, debit: AccountKey, credit: AccountKey, amount: number) {
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, debit_entity1, credit_entity1, debit_local_amount1,
          credit_local_amount1, currency, invoice_date, value_date, description)
       VALUES ($1, $2, $3, $4, $5, $5, 'ILS', $6, $6, 'Made-up transfer')`,
      [OWNER_ID, charges.depreciation2025, accounts[debit], accounts[credit], amount, date],
    ),
  );
}

/** The ledger as the suite starts every test: 2024 generated to the one account, nothing else */
beforeEach(async () => {
  await withSuperuserClient(client =>
    client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`, [OWNER_ID]),
  );
  await setLedgerLock(null);
  const result = await regenerate(charges.depreciation2024);
  expect(result.errors).toBeUndefined();
});

describe('the draft of the opening reclassification entry', () => {
  it('has the groups but no line while no category changes account', async () => {
    const result = await draft(2025);

    expect(result.date).toBe('2025-01-01');
    expect(
      result.groups.map(group => [
        group.category.id,
        group.openingAccumulatedDepreciation.raw,
        name(group.accountBefore.id),
        name(group.accountFrom.id),
      ]),
    ).toEqual(
      [
        [COMPUTERS, 5940, 'accumulated', 'accumulated'],
        [FURNITURE, 1200, 'accumulated', 'accumulated'],
      ].sort(([a], [b]) => (a < b ? -1 : 1)),
    );
    expect(result.lines).toEqual([]);
    expect(result.postedTransfers).toEqual([]);
  });

  it('moves the accumulated depreciation of earlier years to each new account', async () => {
    await seedRow(COMPUTERS, 2025, 'accumulatedComputers');
    await seedRow(FURNITURE, 2025, 'accumulatedFurniture');

    const result = await draft(2025);

    expect(
      result.lines
        .map(line => [name(line.debitAccount.id), name(line.creditAccount.id), line.amount.raw])
        .sort(),
    ).toEqual([
      ['accumulated', 'accumulatedComputers', 5940],
      ['accumulated', 'accumulatedFurniture', 1200],
    ]);
  });

  it('shows what the asset records do not explain on the old account', async () => {
    await seedRow(COMPUTERS, 2025, 'accumulatedComputers');

    const result = await draft(2025);

    // only 2024 was generated here: the ledger holds 3,570 of the 7,140 the records give
    expect(
      result.balances.map(balance => [
        name(balance.account.id),
        balance.ledgerBalance.raw,
        balance.assetBasedBalance.raw,
        balance.difference.raw,
      ]),
    ).toEqual([['accumulated', 3570, 7140, -3570]]);
  });

  it('takes off what posted records already moved, and lists them', async () => {
    await seedRow(COMPUTERS, 2025, 'accumulatedComputers');
    await seedTransfer('2025-01-01', 'accumulated', 'accumulatedComputers', 5000);
    await seedTransfer('2025-12-31', 'accumulatedComputers', 'accumulated', 100);
    // before the year, and to an account no category moves to: neither counts
    await seedTransfer('2024-06-30', 'accumulated', 'accumulatedComputers', 7);
    await seedTransfer('2025-03-01', 'accumulated', 'gnmExpenses', 9);

    const result = await draft(2025);

    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({
      amount: { raw: 1040 },
      openingAccumulatedDepreciation: { raw: 5940 },
      alreadyTransferred: { raw: 4900 },
    });
    expect(
      result.postedTransfers.map(transfer => [transfer.date, transfer.amount.raw]),
    ).toEqual([
      ['2025-01-01', 5000],
      ['2025-12-31', 100],
    ]);
  });

  it('gives another business a draft of its own, with none of these assets or accounts', async () => {
    await seedRow(COMPUTERS, 2025, 'accumulatedComputers');

    currentUser = OTHER_USER_ID;
    const result = await run(DRAFT, { year: 2025 });

    // the other business has no accumulated depreciation account set, or no assets
    const other = result.data?.depreciationOpeningReclassificationDraft as Draft | undefined;
    expect(other?.groups ?? []).toEqual([]);
    expect(other?.lines ?? []).toEqual([]);
  });

  it('refuses a year out of range', async () => {
    const result = await run(DRAFT, { year: 1999 });

    expect(result.errors?.[0].message).toBe('The tax year must be a year from 2000 to 2100.');
  });
});
