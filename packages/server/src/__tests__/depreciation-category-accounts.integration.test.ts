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
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The accumulated depreciation account of a depreciation category (an asset group), through the
 * real application and a real database: `setDepreciationCategoryAccount`,
 * `removeDepreciationCategoryAccount`, `depreciationCategoryAccounts`, and what the yearly
 * depreciation charge books with and without them.
 *
 * The owner has two assets, bought on 2023-01-01: computers for 9,000 at 33% a year (R&D) and
 * furniture for 6,000 at 10% a year (general and management). It has a depreciation charge for
 * 2024 and one for 2025, and its ledger is locked until 2024-12-31. All data here is made up.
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
                  `${String(key)} is stubbed in the depreciation category accounts test`,
                );
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'depreciation-category-accounts-owner');
const OTHER_OWNER_ID = makeUUID('business', 'depreciation-category-accounts-other-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owners' */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'depreciation-category-accounts-user');
const OTHER_USER_ID = makeUUID('user', 'depreciation-category-accounts-other-user');
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];
const USERS = [USER_ID, OTHER_USER_ID];

const COMPUTERS = makeUUID('depreciation-category', 'depreciation-category-accounts-computers');
const FURNITURE = makeUUID('depreciation-category', 'depreciation-category-accounts-furniture');
const CATEGORIES = [COMPUTERS, FURNITURE];

const LOCK_DATE = '2024-12-31';
const AGENT_HEADERS = { 'x-agent-client': 'mcp/test; client=vitest' };

type AccountKey =
  | 'accumulated' // the one accumulated depreciation account of the admin context
  | 'accumulatedComputers'
  | 'accumulatedFurniture'
  | 'rndExpenses'
  | 'gnmExpenses'
  | 'marketingExpenses'
  | 'assets'
  | 'disposalLoss'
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

const setAccount = (
  categoryId: string,
  effectiveFromYear: number,
  account: AccountKey | null,
  headers?: Record<string, string>,
) =>
  run(
    /* GraphQL */ `
      mutation ($input: SetDepreciationCategoryAccountInput!) {
        setDepreciationCategoryAccount(input: $input) {
          category {
            id
          }
          effectiveFromYear
          accumulatedDepreciationTaxCategory {
            id
          }
        }
      }
    `,
    {
      input: {
        categoryId,
        effectiveFromYear,
        accumulatedDepreciationTaxCategoryId: account ? accounts[account] : null,
      },
    },
    headers,
  );

const removeAccount = (categoryId: string, effectiveFromYear: number) =>
  run(
    /* GraphQL */ `
      mutation ($categoryId: UUID!, $effectiveFromYear: Int!) {
        removeDepreciationCategoryAccount(
          categoryId: $categoryId
          effectiveFromYear: $effectiveFromYear
        )
      }
    `,
    { categoryId, effectiveFromYear },
  );

const listAccounts = () =>
  run(/* GraphQL */ `
    query {
      depreciationCategoryAccounts {
        category {
          id
        }
        effectiveFromYear
        accumulatedDepreciationTaxCategory {
          id
        }
      }
    }
  `);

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

type StoredRow = {
  category_id: string;
  effective_from_year: number;
  accumulated_depreciation_tax_category_id: string | null;
};

async function storedRows(ownerId = OWNER_ID): Promise<StoredRow[]> {
  const { rows } = await withSuperuserClient(client =>
    client.query<StoredRow>(
      `SELECT category_id, effective_from_year, accumulated_depreciation_tax_category_id
       FROM ${qualifyTable('depreciation_category_accounts')}
       WHERE owner_id = $1 ORDER BY category_id, effective_from_year`,
      [ownerId],
    ),
  );
  return rows;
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

type AuditEntry = { user_id: string | null; entity_id: string; details: Record<string, unknown> };

async function auditEntries(): Promise<AuditEntry[]> {
  const { rows } = await withSuperuserClient(client =>
    client.query<AuditEntry>(
      `SELECT user_id, entity_id, details FROM ${qualifyTable('audit_logs')}
       WHERE business_id = $1 AND action = 'DEPRECIATION_CATEGORY_ACCOUNT_CHANGED'
       ORDER BY created_at`,
      [OWNER_ID],
    ),
  );
  return rows;
}

/** [date, debit account, credit account, amount] of a charge's stored records: debits first, by account name */
async function ledgerLines(chargeId: string) {
  const { rows } = await withSuperuserClient(client =>
    client.query<{
      invoice_date: string;
      debit_entity1: string | null;
      credit_entity1: string | null;
      amount: string;
    }>(
      `SELECT invoice_date::text, debit_entity1, credit_entity1,
              GREATEST(COALESCE(debit_local_amount1, 0), COALESCE(credit_local_amount1, 0))::text AS amount
       FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1
       ORDER BY invoice_date, debit_entity1 NULLS LAST, credit_entity1`,
      [chargeId],
    ),
  );
  const name = (id: string | null) =>
    id ? (Object.entries(accounts).find(([, value]) => value === id)?.[0] ?? id) : null;
  return rows
    .map(row => ({
      date: row.invoice_date,
      debit: name(row.debit_entity1),
      credit: name(row.credit_entity1),
      amount: Number(row.amount),
    }))
    .sort((a, b) => {
      const key = (line: typeof a) => `${line.date} ${line.debit ? 0 : 1} ${line.debit ?? line.credit}`;
      return key(a) < key(b) ? -1 : 1;
    })
    .map(({ date, debit, credit, amount }) => [date, debit, credit, amount]);
}

/** The ids and update times of a charge's stored records: equal only when nothing was rewritten */
async function ledgerFingerprint(chargeId: string) {
  const { rows } = await withSuperuserClient(client =>
    client.query<{ id: string; updated_at: Date }>(
      `SELECT id, updated_at FROM ${qualifyTable('ledger_records')}
       WHERE charge_id = $1 ORDER BY id`,
      [chargeId],
    ),
  );
  return rows.map(row => `${row.id}@${row.updated_at.toISOString()}`);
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
    [id, `depreciation-category-accounts ${name}`, ownerId],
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
      'disposalLoss',
    ] as const) {
      accounts[key] = await seedTaxCategory(client, OWNER_ID, key);
    }
    accounts.othersAccumulated = await seedTaxCategory(client, OTHER_OWNER_ID, 'accumulated');
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET accumulated_depreciation_tax_category_id = $2,
           rnd_depreciation_expenses_tax_category_id = $3,
           gnm_depreciation_expenses_tax_category_id = $4,
           marketing_depreciation_expenses_tax_category_id = $5,
           depreciation_disposal_loss_tax_category_id = $6
       WHERE id = $1`,
      [
        OWNER_ID,
        accounts.accumulated,
        accounts.rndExpenses,
        accounts.gnmExpenses,
        accounts.marketingExpenses,
        accounts.disposalLoss,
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
  await ensureRlsRole(pool, {
    grants: [{ table: 'depreciation_category_accounts', privileges: 'SELECT, INSERT, UPDATE, DELETE' }],
  });
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      ...agentPlugins(transformedSchema, { confirmationSecret: 'depreciation-category-accounts' }),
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
  await dropRlsRole(db.getPool());
  await db.close();
});

function expectLockRefusal(result: GraphQLResponse, year: number, lockDate = LOCK_DATE) {
  expect(result.errors).toHaveLength(1);
  const [error] = result.errors!;
  expect(error.extensions?.code).toBe('LOCKED_PERIOD');
  expect(error.message).toContain(`locked until ${lockDate}`);
  expect(error.message).toContain(`cannot change from ${year}`);
}

describe('saving the account of a category', () => {
  it('saves from the first open year, lists it and writes the audit log', async () => {
    const result = await setAccount(COMPUTERS, 2025, 'accumulatedComputers');

    expect(result.errors).toBeUndefined();
    const saved = {
      category: { id: COMPUTERS },
      effectiveFromYear: 2025,
      accumulatedDepreciationTaxCategory: { id: accounts.accumulatedComputers },
    };
    expect(result.data?.setDepreciationCategoryAccount).toEqual(saved);
    expect((await listAccounts()).data?.depreciationCategoryAccounts).toEqual([saved]);
    expect(await auditEntries()).toEqual([
      {
        user_id: USER_ID,
        entity_id: `${OWNER_ID}:${COMPUTERS}:2025`,
        details: {
          categoryId: COMPUTERS,
          effectiveFromYear: 2025,
          before: null,
          after: { accountId: accounts.accumulatedComputers },
        },
      },
    ]);
  });

  it('replaces the account of the same category and year, and logs what it was', async () => {
    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');

    const result = await setAccount(COMPUTERS, 2025, 'accumulatedFurniture');

    expect(result.errors).toBeUndefined();
    expect(await storedRows()).toEqual([
      {
        category_id: COMPUTERS,
        effective_from_year: 2025,
        accumulated_depreciation_tax_category_id: accounts.accumulatedFurniture,
      },
    ]);
    expect((await auditEntries())[1].details).toMatchObject({
      before: { accountId: accounts.accumulatedComputers },
      after: { accountId: accounts.accumulatedFurniture },
    });
  });

  it('keeps a row without an account: back to the one account from that year', async () => {
    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');

    const result = await setAccount(COMPUTERS, 2027, null);

    expect(result.errors).toBeUndefined();
    expect(result.data?.setDepreciationCategoryAccount).toEqual({
      category: { id: COMPUTERS },
      effectiveFromYear: 2027,
      accumulatedDepreciationTaxCategory: null,
    });
    expect(await storedRows()).toHaveLength(2);
  });

  it('refuses a year the ledger lock reaches, naming the lock date, and saves nothing', async () => {
    expectLockRefusal(await setAccount(COMPUTERS, 2024, 'accumulatedComputers'), 2024);
    expectLockRefusal(await setAccount(COMPUTERS, 2020, 'accumulatedComputers'), 2020);

    // a lock in the middle of a year closes that whole year to a change
    await setLedgerLock('2025-06-30');
    expectLockRefusal(
      await setAccount(COMPUTERS, 2025, 'accumulatedComputers'),
      2025,
      '2025-06-30',
    );

    expect(await storedRows()).toEqual([]);
    expect(await auditEntries()).toEqual([]);
  });

  it('refuses to change or remove a row once the lock reaches its first year, but takes a later one', async () => {
    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');
    await setLedgerLock('2025-12-31');

    expectLockRefusal(
      await setAccount(COMPUTERS, 2025, 'accumulatedFurniture'),
      2025,
      '2025-12-31',
    );
    expectLockRefusal(await removeAccount(COMPUTERS, 2025), 2025, '2025-12-31');
    const later = await setAccount(COMPUTERS, 2026, 'accumulatedFurniture');

    expect(later.errors).toBeUndefined();
    expect(await storedRows()).toEqual([
      {
        category_id: COMPUTERS,
        effective_from_year: 2025,
        accumulated_depreciation_tax_category_id: accounts.accumulatedComputers,
      },
      {
        category_id: COMPUTERS,
        effective_from_year: 2026,
        accumulated_depreciation_tax_category_id: accounts.accumulatedFurniture,
      },
    ]);
  });

  it('saves any year while the ledger is not locked', async () => {
    await setLedgerLock(null);

    const result = await setAccount(COMPUTERS, 2023, 'accumulatedComputers');

    expect(result.errors).toBeUndefined();
    expect(await storedRows()).toHaveLength(1);
  });

  it('refuses an unknown category, a year out of range and an account of another business', async () => {
    const unknownCategory = await setAccount(randomUUID(), 2025, 'accumulatedComputers');
    const yearOutOfRange = await setAccount(COMPUTERS, 1999, 'accumulatedComputers');
    const othersAccount = await setAccount(COMPUTERS, 2025, 'othersAccumulated');

    expect(unknownCategory.errors?.[0].message).toMatch(/^Depreciation category with id .* not found$/);
    expect(yearOutOfRange.errors?.[0].message).toBe(
      'The first tax year must be a year from 2000 to 2100.',
    );
    expect(othersAccount.errors?.[0].message).toMatch(
      /^Tax category not found in this business: /,
    );
    expect(await storedRows()).toEqual([]);
  });

  it('is closed to agents', async () => {
    const result = await setAccount(COMPUTERS, 2025, 'accumulatedComputers', AGENT_HEADERS);

    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0].extensions?.code).toBe('AGENT_FORBIDDEN');
    expect(await storedRows()).toEqual([]);
  });

  it('refuses a depreciation expense account and the cost account of an asset', async () => {
    const expenseAccount = await setAccount(COMPUTERS, 2025, 'rndExpenses');
    const costAccount = await setAccount(COMPUTERS, 2025, 'assets');

    expect(expenseAccount.errors?.[0].message).toBe(
      'A depreciation expense account cannot be the accumulated depreciation account of a depreciation category.',
    );
    expect(costAccount.errors?.[0].message).toBe(
      'The cost account of a fixed asset cannot be the accumulated depreciation account of a depreciation category.',
    );
    expect(await storedRows()).toEqual([]);
  });
});

describe('removing the account of a category', () => {
  it('removes the row and logs it; false when there is none', async () => {
    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');

    const removed = await removeAccount(COMPUTERS, 2025);
    const again = await removeAccount(COMPUTERS, 2025);

    expect(removed.data?.removeDepreciationCategoryAccount).toBe(true);
    expect(again.data?.removeDepreciationCategoryAccount).toBe(false);
    expect(await storedRows()).toEqual([]);
    const entries = await auditEntries();
    expect(entries).toHaveLength(2);
    expect(entries[1].details).toMatchObject({
      before: { accountId: accounts.accumulatedComputers },
      after: null,
    });
  });
});

describe('another business', () => {
  it('does not see, change or book by the rows of this one', async () => {
    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');

    currentUser = OTHER_USER_ID;
    const listed = await listAccounts();
    const removed = await removeAccount(COMPUTERS, 2025);
    await setLedgerLock(null, OTHER_OWNER_ID);
    const own = await setAccount(COMPUTERS, 2025, 'othersAccumulated');

    expect(listed.errors).toBeUndefined();
    expect(listed.data?.depreciationCategoryAccounts).toEqual([]);
    expect(removed.data?.removeDepreciationCategoryAccount).toBe(false);
    expect(own.errors).toBeUndefined();
    // each business keeps its own row for the shared category
    expect(await storedRows()).toEqual([
      {
        category_id: COMPUTERS,
        effective_from_year: 2025,
        accumulated_depreciation_tax_category_id: accounts.accumulatedComputers,
      },
    ]);
    expect(await storedRows(OTHER_OWNER_ID)).toEqual([
      {
        category_id: COMPUTERS,
        effective_from_year: 2025,
        accumulated_depreciation_tax_category_id: accounts.othersAccumulated,
      },
    ]);
  });
});

describe('row-level security, without the owner condition of the queries', () => {
  /** Runs `fn` as a role the policies apply to, with `ownerId` as the request's business */
  async function asBusiness<T>(ownerId: string, fn: (client: PoolClient) => Promise<T>) {
    return withSuperuserClient(async client => {
      await client.query('BEGIN');
      try {
        await client.query("SELECT set_config('app.current_business_id', $1, true)", [ownerId]);
        return await runAsRlsRole(client, () => fn(client));
      } finally {
        await client.query('ROLLBACK');
      }
    });
  }
  const table = qualifyTable('depreciation_category_accounts');

  it('shows a business only its own rows', async () => {
    await seedRow(COMPUTERS, 2025, 'accumulatedComputers');
    await seedRow(FURNITURE, 2025, 'othersAccumulated', OTHER_OWNER_ID);

    const own = await asBusiness(OWNER_ID, client =>
      client.query<{ owner_id: string }>(`SELECT owner_id FROM ${table}`),
    );
    const others = await asBusiness(OTHER_OWNER_ID, client =>
      client.query<{ owner_id: string }>(`SELECT owner_id FROM ${table}`),
    );

    expect(own.rows).toEqual([{ owner_id: OWNER_ID }]);
    expect(others.rows).toEqual([{ owner_id: OTHER_OWNER_ID }]);
  });

  it("lets a business neither write, change nor delete another's rows", async () => {
    await seedRow(COMPUTERS, 2025, 'accumulatedComputers');

    const insert = asBusiness(OTHER_OWNER_ID, client =>
      client.query(
        `INSERT INTO ${table} (owner_id, category_id, effective_from_year) VALUES ($1, $2, 2026)`,
        [OWNER_ID, FURNITURE],
      ),
    );
    await expect(insert).rejects.toMatchObject({ code: '42501' });
    const updated = await asBusiness(OTHER_OWNER_ID, client =>
      client.query(`UPDATE ${table} SET accumulated_depreciation_tax_category_id = NULL`),
    );
    const deleted = await asBusiness(OTHER_OWNER_ID, client => client.query(`DELETE FROM ${table}`));

    expect(updated.rowCount).toBe(0);
    expect(deleted.rowCount).toBe(0);
  });
});

describe('what a row depends on', () => {
  it('keeps a depreciation category that a business has a row for from being deleted', async () => {
    await seedRow(COMPUTERS, 2025, 'accumulatedComputers', OWNER_ID);

    const deletion = withSuperuserClient(client =>
      client.query(`DELETE FROM ${qualifyTable('depreciation_categories')} WHERE id = $1`, [
        COMPUTERS,
      ]),
    );

    await expect(deletion).rejects.toMatchObject({ code: '23503' });
    expect(await storedRows()).toHaveLength(1);
  });
});

describe('the yearly depreciation charge', () => {
  /** Generates both years with no category accounts, with the ledger open, then locks 2024 */
  async function generateBothYears() {
    await withSuperuserClient(client =>
      client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`, [OWNER_ID]),
    );
    await setLedgerLock(null);
    for (const chargeId of [charges.depreciation2024, charges.depreciation2025]) {
      const result = await regenerate(chargeId);
      expect(result.errors).toBeUndefined();
      expect(result.data?.regenerateLedgerRecords).toEqual([{ __typename: 'Ledger' }]);
    }
    await setLedgerLock(LOCK_DATE);
  }

  it('books one credit to the one account while no category has an account', async () => {
    await generateBothYears();

    expect(await ledgerLines(charges.depreciation2024)).toEqual([
      ['2024-12-31', 'gnmExpenses', null, 600],
      ['2024-12-31', 'rndExpenses', null, 2970],
      ['2024-12-31', null, 'accumulated', 3570],
    ]);
  });

  it('leaves a locked year exactly as stored when accounts start in the open year: no reversal, nothing new', async () => {
    await generateBothYears();
    const stored = await ledgerLines(charges.depreciation2024);
    const fingerprint = await ledgerFingerprint(charges.depreciation2024);

    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');
    await setAccount(FURNITURE, 2025, 'accumulatedFurniture');
    const result = await regenerate(charges.depreciation2024);

    expect(result.errors).toBeUndefined();
    expect(result.data?.regenerateLedgerRecords).toEqual([{ __typename: 'Ledger' }]);
    expect(await ledgerLines(charges.depreciation2024)).toEqual(stored);
    expect(await ledgerFingerprint(charges.depreciation2024)).toEqual(fingerprint);
  });

  it('credits each group account in the open year, the credits adding up to the debits', async () => {
    await generateBothYears();
    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');
    await setAccount(FURNITURE, 2025, 'accumulatedFurniture');

    const result = await regenerate(charges.depreciation2025);

    expect(result.errors).toBeUndefined();
    const lines = await ledgerLines(charges.depreciation2025);
    expect(lines).toEqual([
      ['2025-12-31', 'gnmExpenses', null, 600],
      ['2025-12-31', 'rndExpenses', null, 2970],
      ['2025-12-31', null, 'accumulatedComputers', 2970],
      ['2025-12-31', null, 'accumulatedFurniture', 600],
    ]);
  });

  it("books a category without an account to the business's one account", async () => {
    await generateBothYears();
    await setAccount(COMPUTERS, 2025, 'accumulatedComputers');

    await regenerate(charges.depreciation2025);

    expect((await ledgerLines(charges.depreciation2025)).slice(2)).toEqual([
      ['2025-12-31', null, 'accumulated', 600],
      ['2025-12-31', null, 'accumulatedComputers', 2970],
    ]);
  });

  it('debits the group account for a write-off of the open year, and the one account without a row', async () => {
    const writeOff = (rows: Awaited<ReturnType<typeof ledgerLines>>) =>
      rows.filter(([, debit, credit]) => debit !== null && credit === 'assets');
    await generateBothYears();
    await withSuperuserClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('depreciation_disposals')}
           (owner_id, depreciation_id, type, disposal_date, disposed_cost, proceeds)
         SELECT owner_id, id, 'WRITE_OFF', '2025-06-30', amount, 0
         FROM ${qualifyTable('depreciation')} WHERE owner_id = $1 AND category = $2`,
        [OWNER_ID, FURNITURE],
      ),
    );
    try {
      await regenerate(charges.depreciation2025);
      const withoutRow = writeOff(await ledgerLines(charges.depreciation2025));
      await setAccount(FURNITURE, 2025, 'accumulatedFurniture');
      const result = await regenerate(charges.depreciation2025);
      const withRow = writeOff(await ledgerLines(charges.depreciation2025));

      expect(result.errors).toBeUndefined();
      expect(withoutRow.map(([, debit]) => debit)).toContain('accumulated');
      expect(withRow.map(([, debit]) => debit)).toContain('accumulatedFurniture');
      expect(withRow.map(([, debit]) => debit)).not.toContain('accumulated');
      // the same amounts, on another account
      expect(withRow.map(([, , , amount]) => amount)).toEqual(
        withoutRow.map(([, , , amount]) => amount),
      );
    } finally {
      await withSuperuserClient(client =>
        client.query(`DELETE FROM ${qualifyTable('depreciation_disposals')} WHERE owner_id = $1`, [
          OWNER_ID,
        ]),
      );
    }
  });

  it("does not book by another business's rows", async () => {
    await generateBothYears();
    const stored = await ledgerLines(charges.depreciation2025);
    await seedRow(COMPUTERS, 2025, 'othersAccumulated', OTHER_OWNER_ID);

    await regenerate(charges.depreciation2025);

    expect(await ledgerLines(charges.depreciation2025)).toEqual(stored);
  });
});
