import { createRequire } from 'node:module';
import type { PoolClient } from 'pg';
import { createYoga } from 'graphql-yoga';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OtsarHahayalCreditCardTransactionInput } from '../../../__generated__/types.js';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import {
  ensureBusinessForEntity,
  ensureFinancialEntity,
} from '../../../__tests__/helpers/seed-helpers.js';
import { qualifyTable } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';

/**
 * Otsar Hahayal credit-card restatements, end to end: the upload mutation (resolver transaction +
 * accountant-approval reset), the provider's restatement pairing, and the migration triggers that
 * create and then rewrite the linked transaction.
 *
 * All data is synthetic.
 */

// See timeless-dates.integration.test.ts: keep graphql and graphql-modules in one module realm.
vi.mock('graphql', () => createRequire(import.meta.url)('graphql'));

// Workspace packages the app imports but this suite never reaches (and the test job doesn't build).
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
                throw new Error(`${String(key)} is stubbed in the Otsar restatement test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);
vi.mock('@accounter/shaam6111-generator', unbuiltPackageStub);

const ADMIN_ID = makeUUID('business', 'Admin Business');
const SCRAPER_USER_ID = makeUUID('user', 'otsar-restatement-scraper');
const RESOURCE_ID = makeUUID('otsar-card-resource', 'otsar-restatement-card');
const CARD_PAN = 'OTSAR-RESTATEMENT-CARD-1';
const REPLACEMENT_CARD_PAN = 'OTSAR-RESTATEMENT-CARD-2';
const SUPPLIER_NAME = 'Otsar Restatement Supplier';

const ILS = 'שקל חדש';

/** The deal as first scraped: name truncated and upper-cased, no notes. */
const provisionalDeal: OtsarHahayalCreditCardTransactionInput = {
  resourceId: RESOURCE_ID,
  maskedPan: CARD_PAN,
  cardType: 1,
  dealGroup: 'localDeals',
  date: '2026-01-15',
  chargeDate: '2026-02-02',
  name: 'ACME HARDWARE',
  dealAmount: 120.5,
  chargeAmount: 120.5,
  notes: '',
  walletType: 0,
  chargeCurrency: ILS,
  dealCurrency: ILS,
  counter: 0,
};

/** The same deal after the bank's restatement: a day earlier, full name, notes filled in. */
const restatedDeal: OtsarHahayalCreditCardTransactionInput = {
  ...provisionalDeal,
  date: '2026-01-14',
  name: 'Acme Hardware Supplies',
  notes: 'Order 1',
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let supplierId: string;
let createdUserAccountRow = false;
let createdBusinessUserRow = false;
let createdBusinessesAdminRow = false;

type ChangedTransactions = { id: string; changedFields: { field: string }[] }[];

type UploadResult = {
  inserted: number;
  skipped: number;
  insertedIds: string[];
  changedTransactions: ChangedTransactions;
  pendingRestatements: {
    id: string;
    incomingIndex: number;
    changedFields: { field: string }[];
  }[];
};

type ApplyResult = { changedTransactions: ChangedTransactions };

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: { message: string; extensions?: { code?: string } }[];
};

const UPLOAD_MUTATION = /* GraphQL */ `
  mutation UploadOtsarCreditCard($transactions: [OtsarHahayalCreditCardTransactionInput!]!) {
    uploadOtsarHahayalCreditCardTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      changedTransactions {
        id
        changedFields {
          field
        }
      }
      pendingRestatements {
        id
        incomingIndex
        changedFields {
          field
        }
      }
    }
  }
`;

const APPLY_MUTATION = /* GraphQL */ `
  mutation ApplyOtsarCreditCardRestatements(
    $restatements: [OtsarHahayalCreditCardRestatementInput!]!
  ) {
    applyOtsarHahayalCreditCardRestatements(restatements: $restatements) {
      changedTransactions {
        id
        changedFields {
          field
        }
      }
    }
  }
`;

async function execute<T>(query: string, variables: object): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function uploadOk(transactions: OtsarHahayalCreditCardTransactionInput[]) {
  const json = await execute<{ uploadOtsarHahayalCreditCardTransactions: UploadResult }>(
    UPLOAD_MUTATION,
    { transactions },
  );
  expect(json.errors).toBeUndefined();
  return json.data!.uploadOtsarHahayalCreditCardTransactions;
}

type Approval = { storedId: string; transaction: OtsarHahayalCreditCardTransactionInput };

function apply(restatements: Approval[]) {
  return execute<{ applyOtsarHahayalCreditCardRestatements: ApplyResult }>(APPLY_MUTATION, {
    restatements,
  });
}

async function applyOk(restatements: Approval[]) {
  const json = await apply(restatements);
  expect(json.errors).toBeUndefined();
  return json.data!.applyOtsarHahayalCreditCardRestatements;
}

/** Uploads `deals` and approves every restatement it holds back, the way scraper-app does. */
async function uploadAndApproveAll(deals: OtsarHahayalCreditCardTransactionInput[]) {
  const { pendingRestatements } = await uploadOk(deals);
  return applyOk(
    pendingRestatements.map(p => ({ storedId: p.id, transaction: deals[p.incomingIndex] })),
  );
}

async function withAdminClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [ADMIN_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

type StoredState = {
  sourceRows: { id: string; date: string; name: string; notes: string }[];
  transactions: {
    id: string;
    charge_id: string;
    account_id: string;
    business_id: string | null;
    event_date: string;
    debit_date: string;
    debit_date_override: string | null;
    source_description: string | null;
    is_fee: boolean;
    accountant_status: string;
  }[];
};

async function readState(): Promise<StoredState> {
  return withAdminClient(async client => {
    const { rows: sourceRows } = await client.query(
      `SELECT id, date::text AS date, name, notes
       FROM ${qualifyTable('otsar_hahayal_creditcard_transactions')}
       WHERE resource_id = $1
       ORDER BY date`,
      [RESOURCE_ID],
    );
    const { rows: transactions } = await client.query(
      `SELECT t.id, t.charge_id, t.account_id, t.business_id, t.event_date::text AS event_date,
              t.debit_date::text AS debit_date, t.debit_date_override::text AS debit_date_override,
              t.source_description, t.is_fee, c.accountant_status
       FROM ${qualifyTable('transactions')} t
       JOIN ${qualifyTable('charges')} c ON c.id = t.charge_id
       WHERE t.origin_key = ANY($1::text[])
       ORDER BY t.event_date`,
      [sourceRows.map(row => row.id)],
    );
    return { sourceRows, transactions } as StoredState;
  });
}

async function accountIdFor(maskedPan: string): Promise<string> {
  return withAdminClient(async client => {
    const { rows } = await client.query(
      `SELECT id FROM ${qualifyTable('financial_accounts')} WHERE account_number = $1`,
      [maskedPan],
    );
    return rows[0].id as string;
  });
}

/** Classifies and approves a transaction the way a user would after the first upload. */
async function classifyAndApprove(transactionId: string, chargeId: string) {
  await withAdminClient(async client => {
    await client.query(
      `UPDATE ${qualifyTable('transactions')}
       SET business_id = $2, debit_date_override = '2026-02-03', is_fee = true
       WHERE id = $1`,
      [transactionId, supplierId],
    );
    await client.query(
      `UPDATE ${qualifyTable('charges')} SET accountant_status = 'APPROVED' WHERE id = $1`,
      [chargeId],
    );
  });
}

/** Removes the uploaded deals and everything their triggers created. */
async function removeUploads() {
  await withAdminClient(async client => {
    const { rows } = await client.query<{ id: string; charge_id: string | null }>(
      `SELECT s.id, t.charge_id
       FROM ${qualifyTable('otsar_hahayal_creditcard_transactions')} s
       LEFT JOIN ${qualifyTable('transactions')} t ON t.origin_key = s.id::text
       WHERE s.resource_id = $1`,
      [RESOURCE_ID],
    );
    const sourceIds = rows.map(row => row.id);
    const chargeIds = rows.map(row => row.charge_id).filter(Boolean);
    // transactions.source_id has no cascade; the raw list cascades from the source rows.
    await client.query(`DELETE FROM ${qualifyTable('transactions')} WHERE origin_key = ANY($1)`, [
      sourceIds,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('otsar_hahayal_creditcard_transactions')} WHERE id = ANY($1)`,
      [sourceIds],
    );
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [chargeIds]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();

  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [ADMIN_ID]);
    // business_users references businesses_admin, which the admin seed doesn't create.
    const adminRow = await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
       ON CONFLICT DO NOTHING`,
      [ADMIN_ID],
    );
    createdBusinessesAdminRow = adminRow.rowCount === 1;
    // The upload mutation requires the `scraper` role. Every membership references an account.
    const accountRow = await client.query(
      `INSERT INTO ${qualifyTable('user_accounts')} (id) VALUES ($1) ON CONFLICT DO NOTHING`,
      [SCRAPER_USER_ID],
    );
    createdUserAccountRow = accountRow.rowCount === 1;
    const { rowCount } = await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'scraper') ON CONFLICT DO NOTHING`,
      [SCRAPER_USER_ID, ADMIN_ID],
    );
    createdBusinessUserRow = rowCount === 1;
    for (const pan of [CARD_PAN, REPLACEMENT_CARD_PAN]) {
      const existing = await client.query(
        `SELECT 1 FROM ${qualifyTable('financial_accounts')} WHERE account_number = $1`,
        [pan],
      );
      if (existing.rowCount === 0) {
        await client.query(
          `INSERT INTO ${qualifyTable('financial_accounts')}
             (account_number, account_name, private_business, owner, type, owner_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [pan, pan, 'BUSINESS', ADMIN_ID, 'CREDIT_CARD', ADMIN_ID],
        );
      }
    }
    const supplier = await ensureFinancialEntity(client, {
      name: SUPPLIER_NAME,
      type: 'business',
      ownerId: ADMIN_ID,
    });
    await ensureBusinessForEntity(client, supplier.id, { ownerId: ADMIN_ID });
    supplierId = supplier.id;
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: SCRAPER_USER_ID } }),
  });
});

beforeEach(removeUploads);

afterAll(async () => {
  // The shared pool itself is closed by the vitest global teardown.
  if (!db) return;
  await removeUploads();
  await withAdminClient(async client => {
    await client.query(
      `DELETE FROM ${qualifyTable('financial_accounts')} WHERE account_number = ANY($1)`,
      [[CARD_PAN, REPLACEMENT_CARD_PAN]],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [supplierId]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      supplierId,
    ]);
    if (createdBusinessUserRow) {
      await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
        SCRAPER_USER_ID,
      ]);
    }
    if (createdUserAccountRow) {
      await client.query(`DELETE FROM ${qualifyTable('user_accounts')} WHERE id = $1`, [
        SCRAPER_USER_ID,
      ]);
    }
    if (createdBusinessesAdminRow) {
      await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [
        ADMIN_ID,
      ]);
    }
  });
});

describe('Otsar Hahayal credit-card restatements', () => {
  it('holds a restated deal back for approval and changes nothing until it is applied', async () => {
    const first = await uploadOk([provisionalDeal]);
    expect(first.inserted).toBe(1);
    const before = await readState();
    const [original] = before.transactions;
    await classifyAndApprove(original.id, original.charge_id);

    const second = await uploadOk([restatedDeal]);
    expect(second).toMatchObject({ inserted: 0, skipped: 1, changedTransactions: [] });
    expect(second.pendingRestatements).toHaveLength(1);
    expect(second.pendingRestatements[0]).toMatchObject({
      id: before.sourceRows[0].id,
      incomingIndex: 0,
    });
    expect(second.pendingRestatements[0].changedFields.map(f => f.field)).toEqual(
      expect.arrayContaining(['date', 'name', 'notes']),
    );

    // Nothing was written: no second copy, the stored row and its transaction as they were.
    const held = await readState();
    expect(held.sourceRows).toHaveLength(1);
    expect(held.sourceRows[0]).toMatchObject({ date: '2026-01-15', name: 'ACME HARDWARE' });
    expect(held.transactions).toHaveLength(1);
    expect(held.transactions[0]).toMatchObject({
      id: original.id,
      event_date: '2026-01-15',
      accountant_status: 'APPROVED',
    });

    // Skipped: the next upload offers it again.
    const again = await uploadOk([restatedDeal]);
    expect(again.pendingRestatements).toHaveLength(1);
  });

  it('rewrites an approved restatement in place, keeps its classification and re-flags its charge', async () => {
    await uploadOk([provisionalDeal]);
    const [original] = (await readState()).transactions;
    await classifyAndApprove(original.id, original.charge_id);

    const applied = await uploadAndApproveAll([restatedDeal]);
    expect(applied.changedTransactions).toHaveLength(1);
    expect(applied.changedTransactions[0].changedFields.map(f => f.field)).toEqual(
      expect.arrayContaining(['date', 'name', 'notes']),
    );

    const { sourceRows, transactions } = await readState();
    expect(sourceRows).toHaveLength(1);
    expect(sourceRows[0]).toMatchObject({
      date: '2026-01-14',
      name: 'Acme Hardware Supplies',
      notes: 'Order 1',
    });
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toEqual({
      // Same row, same charge and account; source-derived fields follow the restatement.
      id: original.id,
      charge_id: original.charge_id,
      account_id: original.account_id,
      event_date: '2026-01-14',
      debit_date: '2026-02-02',
      source_description: 'Acme Hardware Supplies Order 1',
      // User edits survive.
      business_id: supplierId,
      debit_date_override: '2026-02-03',
      is_fee: true,
      // The charge's data changed under the accountant: back to review.
      accountant_status: 'PENDING',
    });
  });

  it('treats the restated deal as an existing row once applied, and refuses applying it again', async () => {
    await uploadOk([provisionalDeal]);
    await uploadAndApproveAll([restatedDeal]);
    const { sourceRows, transactions } = await readState();
    await classifyAndApprove(transactions[0].id, transactions[0].charge_id);

    const again = await uploadOk([restatedDeal]);
    expect(again).toMatchObject({
      inserted: 0,
      skipped: 1,
      changedTransactions: [],
      pendingRestatements: [],
    });

    const repeated = await apply([{ storedId: sourceRows[0].id, transaction: restatedDeal }]);
    expect(repeated.errors?.[0]?.extensions?.code).toBe('RESTATEMENT_NOT_APPLICABLE');

    const after = await readState();
    expect(after.sourceRows).toHaveLength(1);
    expect(after.transactions).toHaveLength(1);
    expect(after.transactions[0]).toMatchObject({
      id: transactions[0].id,
      event_date: '2026-01-14',
      accountant_status: 'APPROVED',
    });
  });

  it('refuses a transaction that does not restate the stored deal', async () => {
    await uploadOk([provisionalDeal]);
    const { sourceRows } = await readState();

    const refused = await apply([
      { storedId: sourceRows[0].id, transaction: { ...restatedDeal, chargeAmount: 999 } },
    ]);
    expect(refused.errors?.[0]?.extensions?.code).toBe('RESTATEMENT_NOT_APPLICABLE');

    const after = await readState();
    expect(after.sourceRows[0]).toMatchObject({ date: '2026-01-15', name: 'ACME HARDWARE' });
    expect(after.transactions[0].event_date).toBe('2026-01-15');
  });

  it('moves the transaction to the new card account when the restated deal has another PAN', async () => {
    await uploadOk([provisionalDeal]);
    const [original] = (await readState()).transactions;
    expect(original.account_id).toBe(await accountIdFor(CARD_PAN));

    await uploadAndApproveAll([{ ...restatedDeal, maskedPan: REPLACEMENT_CARD_PAN }]);

    const { transactions } = await readState();
    expect(transactions).toHaveLength(1);
    expect(transactions[0].id).toBe(original.id);
    expect(transactions[0].account_id).toBe(await accountIdFor(REPLACEMENT_CARD_PAN));
  });

  it('rolls the whole approval back on failure, so a retry still re-flags the charge', async () => {
    const otherProvisional: OtsarHahayalCreditCardTransactionInput = {
      ...provisionalDeal,
      name: 'OTHER SHOP',
      dealAmount: 7,
      chargeAmount: 7,
    };
    const otherRestated = { ...otherProvisional, date: '2026-01-14', name: 'Other Shop Ltd' };
    await uploadOk([provisionalDeal, otherProvisional]);
    const before = await readState();
    const acme = before.transactions.find(t => t.source_description === 'ACME HARDWARE')!;
    await classifyAndApprove(acme.id, acme.charge_id);

    const { pendingRestatements } = await uploadOk([restatedDeal, otherRestated]);
    expect(pendingRestatements).toHaveLength(2);
    const storedIdFor = (deal: OtsarHahayalCreditCardTransactionInput) =>
      pendingRestatements.find(p => [restatedDeal, otherRestated][p.incomingIndex] === deal)!.id;
    const acmeApproval = { storedId: storedIdFor(restatedDeal), transaction: restatedDeal };
    const otherApproval = { storedId: storedIdFor(otherRestated), transaction: otherRestated };

    // A row with exactly the second restatement's key appears meanwhile, so rewriting the second
    // stored row violates the dedup key after the first one has been written.
    await withAdminClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('otsar_hahayal_creditcard_transactions')}
           (owner_id, resource_id, masked_pan, card_type, billing_period, date, charge_date, name,
            deal_amount, charge_amount, notes, wallet_type, charge_currency, deal_currency, counter)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          ADMIN_ID,
          RESOURCE_ID,
          otherRestated.maskedPan,
          otherRestated.cardType,
          otherRestated.dealGroup,
          otherRestated.date,
          otherRestated.chargeDate,
          otherRestated.name,
          otherRestated.dealAmount,
          otherRestated.chargeAmount,
          otherRestated.notes,
          otherRestated.walletType,
          otherRestated.chargeCurrency,
          otherRestated.dealCurrency,
          otherRestated.counter,
        ],
      ),
    );

    const failing = await apply([acmeApproval, otherApproval]);
    expect(failing.errors?.length).toBeGreaterThan(0);

    const afterFailure = await readState();
    expect(afterFailure.sourceRows.find(r => r.id === acmeApproval.storedId)).toMatchObject({
      date: '2026-01-15',
      name: 'ACME HARDWARE',
    });
    expect(afterFailure.transactions.find(t => t.id === acme.id)).toMatchObject({
      event_date: '2026-01-15',
      accountant_status: 'APPROVED',
    });

    await applyOk([acmeApproval]);

    const afterRetry = await readState();
    expect(afterRetry.transactions.find(t => t.id === acme.id)).toMatchObject({
      event_date: '2026-01-14',
      accountant_status: 'PENDING',
    });
  });
});
