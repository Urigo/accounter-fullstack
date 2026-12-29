import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { qualifyTable } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import { agentPlugins } from '../../../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import { queryPastLedgerLockTrigger } from '../../../__tests__/helpers/locked-ledger-records.js';
import { ensureUserAccount } from '../../../__tests__/helpers/seed-helpers.js';

/**
 * Deleting a charge is one transaction, end to end through the real application
 * (`createGraphQLApp`), for each way a charge gets deleted: `deleteCharge`, `mergeCharges`, and the
 * cleanup of a charge a move left empty (`updateDocument`, through `deleteChargesIfEmpty`).
 *
 * A charge is deleted with the records that only annotate it: its tags, business trip link, ledger
 * records, spread, unbalanced businesses, balance cancellations and bank deposit link. When the
 * final delete of the charge is refused — here by a foreign key violation raised inside the
 * deletion's own transaction, as a row referencing the charge with ON DELETE RESTRICT (the planned
 * charge discussions) would — the charge and every one of those records must be left exactly as
 * they were. The same holds when the deletion runs inside a larger transaction (`mutation @atomic`):
 * only the deletion's own savepoint rolls back, and the rest of the operation commits.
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
                throw new Error(`${String(key)} is stubbed in the delete charges test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/**
 * The seeded admin business (`db.seedAdmin()`): deleting ledger records needs a complete admin
 * context. Shared with suites running in parallel, so this suite never removes it and only removes
 * the rows it created.
 */
const OWNER_ID = makeUUID('business', 'Admin Business');
const OWNER_USER = makeUUID('user', 'delete-charges-owner');
const COUNTERPARTY = makeUUID('business', 'delete-charges-counterparty');
const BANK_ACCOUNT = makeUUID('financial-account', 'delete-charges-bank');
const TAG_ID = makeUUID('tag', 'delete-charges-tag');
const BUSINESS_TRIP_ID = makeUUID('business-trip', 'delete-charges-trip');

const CHARGE = makeUUID('charge', 'delete-charges-charge');
const BASE_CHARGE = makeUUID('charge', 'delete-charges-base');
const MERGED_CHARGE = makeUUID('charge', 'delete-charges-merged');
const MOVED_FROM_CHARGE = makeUUID('charge', 'delete-charges-moved-from');
const MOVED_TO_CHARGE = makeUUID('charge', 'delete-charges-moved-to');
const SECOND_MERGED_CHARGE = makeUUID('charge', 'delete-charges-second-merged');
const ALL_CHARGES = [
  CHARGE,
  BASE_CHARGE,
  MERGED_CHARGE,
  SECOND_MERGED_CHARGE,
  MOVED_FROM_CHARGE,
  MOVED_TO_CHARGE,
];

const MERGED_DOCUMENT = makeUUID('document', 'delete-charges-merged-document');
const SECOND_MERGED_DOCUMENT = makeUUID('document', 'delete-charges-second-merged-document');
const MOVED_DOCUMENT = makeUUID('document', 'delete-charges-moved-document');
const ALL_DOCUMENTS = [MERGED_DOCUMENT, SECOND_MERGED_DOCUMENT, MOVED_DOCUMENT];

/**
 * Charges whose final delete is refused. The refusal is injected rather than set up in the
 * database: a test-only table with a foreign key to `charges` would need DDL on `charges`, whose
 * lock deadlocks the other suites that delete charges on the shared test database at the same time.
 */
const blockedCharges = new Set<string>();
const deleteChargesByIds = ChargesProvider.prototype.deleteChargesByIds;

/** Every table holding a record that only annotates a charge, with the column naming the charge. */
const ANNOTATIONS = [
  ['charge_tags', 'charge_id'],
  ['business_trip_charges', 'charge_id'],
  ['ledger_records', 'charge_id'],
  ['charge_spread', 'charge_id'],
  ['charge_unbalanced_ledger_businesses', 'charge_id'],
  ['charge_balance_cancellation', 'charge_id'],
  ['charges_bank_deposits', 'id'],
] as const;

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
  extensions?: { transaction?: { mode: string; committed: boolean } };
};
type App = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let yoga: App;

async function execute<T>(query: string, variables = {}): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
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

const DELETE_CHARGE = /* GraphQL */ `
  mutation DeleteCharge($chargeId: UUID!) {
    deleteCharge(chargeId: $chargeId)
  }
`;

const MERGE_CHARGES = /* GraphQL */ `
  mutation MergeCharges($base: UUID!, $merged: [UUID!]!, $description: String) {
    mergeCharges(
      baseChargeID: $base
      chargeIdsToMerge: $merged
      fields: { userDescription: $description }
    ) {
      __typename
      ... on MergeChargeSuccessfulResult {
        charge {
          id
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

const MOVE_DOCUMENT = /* GraphQL */ `
  mutation MoveDocument($documentId: UUID!, $chargeId: UUID!) {
    updateDocument(documentId: $documentId, fields: { chargeId: $chargeId }) {
      __typename
      ... on UpdateDocumentSuccessfulResult {
        deletedChargeId
      }
      ... on CommonError {
        message
      }
    }
  }
`;

async function insertCharge(client: PoolClient, id: string, description: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
    [id, OWNER_ID, description],
  );
}

/** Gives a charge one record of every kind that `deleteCharges` clears with it. */
async function annotateCharge(client: PoolClient, chargeId: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('charge_tags')} (charge_id, tag_id, owner_id) VALUES ($1, $2, $3)`,
    [chargeId, TAG_ID, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('business_trip_charges')} (charge_id, business_trip_id, owner_id)
     VALUES ($1, $2, $3)`,
    [chargeId, BUSINESS_TRIP_ID, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (charge_id, owner_id, currency, invoice_date, value_date, debit_entity1, debit_local_amount1,
        credit_entity1, credit_local_amount1)
     VALUES ($1, $2, 'ILS', '2026-03-01', '2026-03-01', $3, 100, $2, 100)`,
    [chargeId, OWNER_ID, COUNTERPARTY],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('charge_spread')} (charge_id, year_of_relevance, amount, owner_id)
     VALUES ($1, '2026-01-01', 100, $2)`,
    [chargeId, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('charge_unbalanced_ledger_businesses')}
       (charge_id, business_id, owner_id)
     VALUES ($1, $2, $3)`,
    [chargeId, COUNTERPARTY, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('charge_balance_cancellation')} (charge_id, business_id, owner_id)
     VALUES ($1, $2, $3)`,
    [chargeId, COUNTERPARTY, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('charges_bank_deposits')} (id, account_id, owner_id)
     VALUES ($1, $2, $3)`,
    [chargeId, BANK_ACCOUNT, OWNER_ID],
  );
}

/** Locks the ledger records of a charge, as closing a period does. */
async function lockLedger(chargeId: string) {
  await withSuperuserClient(client =>
    client.query(`UPDATE ${qualifyTable('ledger_records')} SET locked = TRUE WHERE charge_id = $1`, [
      chargeId,
    ]),
  );
}

async function insertDocument(client: PoolClient, id: string, chargeId: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('documents')} (id, charge_id, owner_id) VALUES ($1, $2, $3)`,
    [id, chargeId, OWNER_ID],
  );
}

/**
 * Makes the final delete of the given charges fail the way a row still referencing them would:
 * Postgres raises a foreign key violation on the deletion's own connection, after every annotation
 * delete before it has run, and the transaction is aborted.
 */
function refuseDeletesOfBlockedCharges() {
  vi.spyOn(ChargesProvider.prototype, 'deleteChargesByIds').mockImplementation(async function (
    this: ChargesProvider,
    params: Parameters<ChargesProvider['deleteChargesByIds']>[0],
    client?: PoolClient,
  ) {
    if (params.chargeIds.some(id => !!id && blockedCharges.has(id))) {
      if (!client) {
        throw new Error('deleteCharges is expected to delete the charges on its transaction client');
      }
      await client.query(
        `DO $$ BEGIN
           RAISE foreign_key_violation USING MESSAGE = 'delete-charges test: charge is still referenced';
         END $$`,
      );
    }
    return deleteChargesByIds.call(this, params, client);
  });
}

function blockDelete(chargeId: string) {
  blockedCharges.add(chargeId);
}

function unblockDelete(chargeId: string) {
  blockedCharges.delete(chargeId);
}

/**
 * Everything stored about a charge: its own row and every row of each annotation table, in a
 * stable order, so that two snapshots are equal exactly when nothing about the charge changed.
 */
async function chargeSnapshot(chargeId: string) {
  return withSuperuserClient(async client => {
    const rowsOf = async (table: string, column: string) => {
      const { rows } = await client.query<{ row: Record<string, unknown> }>(
        `SELECT to_jsonb(t) AS row FROM ${qualifyTable(table)} t WHERE t.${column} = $1
         ORDER BY to_jsonb(t)::text`,
        [chargeId],
      );
      return rows.map(({ row }) => row);
    };
    const snapshot: Record<string, Record<string, unknown>[]> = {
      charges: await rowsOf('charges', 'id'),
    };
    for (const [table, column] of ANNOTATIONS) {
      snapshot[table] = await rowsOf(table, column);
    }
    return snapshot;
  });
}

function annotationCounts(snapshot: Record<string, unknown[]>) {
  return Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, rows.length]));
}

const ONE_OF_EACH = {
  charges: 1,
  ...Object.fromEntries(ANNOTATIONS.map(([table]) => [table, 1])),
};
const NONE = Object.fromEntries(Object.keys(ONE_OF_EACH).map(table => [table, 0]));

async function documentChargeId(documentId: string): Promise<string | null> {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{ charge_id: string | null }>(
      `SELECT charge_id FROM ${qualifyTable('documents')} WHERE id = $1`,
      [documentId],
    );
    return rows[0]?.charge_id ?? null;
  });
}

async function removeTestRows() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('documents')} WHERE id = ANY($1)`, [
      ALL_DOCUMENTS,
    ]);
    for (const [table, column] of ANNOTATIONS) {
      const sql = `DELETE FROM ${qualifyTable(table)} WHERE ${column} = ANY($1)`;
      await (table === 'ledger_records'
        ? queryPastLedgerLockTrigger(client, sql, [ALL_CHARGES])
        : client.query(sql, [ALL_CHARGES]));
    }
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [ALL_CHARGES]);
  });
}

async function removeFixtures() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('business_trips')} WHERE id = $1`, [
      BUSINESS_TRIP_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('tags')} WHERE id = $1`, [TAG_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE id = $1`, [
      BANK_ACCOUNT,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      OWNER_USER,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [COUNTERPARTY]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      COUNTERPARTY,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();

  await removeTestRows();
  await removeFixtures();

  await withSuperuserClient(async client => {
    await ensureUserAccount(client, OWNER_USER);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
      [OWNER_USER, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Delete charges counterparty', 'business', $2)`,
      [COUNTERPARTY, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
      [COUNTERPARTY, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner_id)
       VALUES ($1, 'delete-charges-0001', 'BANK_ACCOUNT', $2)`,
      [BANK_ACCOUNT, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('tags')} (id, name, owner_id) VALUES ($1, $2, $3)`,
      [TAG_ID, 'delete-charges tag', OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips')} (id, name, owner_id) VALUES ($1, $2, $3)`,
      [BUSINESS_TRIP_ID, 'delete-charges trip', OWNER_ID],
    );
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      // for `mutation @atomic`: the whole operation in one transaction
      ...agentPlugins(transformedSchema, { confirmationSecret: 'delete-charges-test-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: OWNER_USER } }),
  });
});

beforeEach(async () => {
  await removeTestRows();
  blockedCharges.clear();
  refuseDeletesOfBlockedCharges();
  // the failures below are expected; their logs are noise here
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(async () => {
  if (!db) {
    return;
  }
  vi.restoreAllMocks();
  await removeTestRows();
  await removeFixtures();
});

describe('deleting a charge in one transaction', () => {
  describe('deleteCharge', () => {
    it('deletes an empty charge with everything that annotates it', async () => {
      await withSuperuserClient(async client => {
        await insertCharge(client, CHARGE, 'delete-charges: empty charge');
        await annotateCharge(client, CHARGE);
      });
      expect(annotationCounts(await chargeSnapshot(CHARGE))).toEqual(ONE_OF_EACH);

      const result = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, { chargeId: CHARGE });

      expect(result.errors).toBeUndefined();
      expect(result.data?.deleteCharge).toBe(true);
      expect(annotationCounts(await chargeSnapshot(CHARGE))).toEqual(NONE);
    });

    it('leaves the charge and all its records as they were when the delete is refused', async () => {
      await withSuperuserClient(async client => {
        await insertCharge(client, CHARGE, 'delete-charges: referenced charge');
        await annotateCharge(client, CHARGE);
      });
      blockDelete(CHARGE);
      const before = await chargeSnapshot(CHARGE);
      expect(annotationCounts(before)).toEqual(ONE_OF_EACH);

      const result = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, { chargeId: CHARGE });

      expect(result.errors?.[0]?.message).toMatch(/Failed to delete charge/);
      expect(await chargeSnapshot(CHARGE)).toEqual(before);

      // once nothing references it any more, the same charge deletes cleanly
      unblockDelete(CHARGE);
      const retry = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, { chargeId: CHARGE });
      expect(retry.errors).toBeUndefined();
      expect(annotationCounts(await chargeSnapshot(CHARGE))).toEqual(NONE);
    });

    it('refuses a charge with locked ledger records and leaves everything as it was', async () => {
      await withSuperuserClient(async client => {
        await insertCharge(client, CHARGE, 'delete-charges: locked ledger');
        await annotateCharge(client, CHARGE);
      });
      await lockLedger(CHARGE);
      const before = await chargeSnapshot(CHARGE);

      const result = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, { chargeId: CHARGE });

      expect(result.errors?.[0]).toMatchObject({
        message: 'Cannot adjust locked ledger records',
        extensions: { code: 'LEDGER_LOCK_ERROR' },
      });
      // tags and business trip link are cleared before the ledger step: rolled back with it
      expect(await chargeSnapshot(CHARGE)).toEqual(before);
    });
  });

  describe('mergeCharges', () => {
    async function seedMerge() {
      await withSuperuserClient(async client => {
        await insertCharge(client, BASE_CHARGE, 'delete-charges: base before merge');
        await insertCharge(client, MERGED_CHARGE, 'delete-charges: merged');
        await annotateCharge(client, MERGED_CHARGE);
        await insertDocument(client, MERGED_DOCUMENT, MERGED_CHARGE);
      });
    }

    it('moves nothing, changes nothing and deletes nothing when deleting the merged charge fails', async () => {
      await seedMerge();
      blockDelete(MERGED_CHARGE);
      const mergedBefore = await chargeSnapshot(MERGED_CHARGE);
      const baseBefore = await chargeSnapshot(BASE_CHARGE);

      const result = await execute<{ mergeCharges: { __typename: string } }>(MERGE_CHARGES, {
        base: BASE_CHARGE,
        merged: [MERGED_CHARGE],
        description: 'delete-charges: base after merge',
      });

      const failure = result.errors?.[0]?.message ?? JSON.stringify(result.data?.mergeCharges);
      expect(failure).toMatch(/Failed to delete charge/);
      // the document was not moved, the merged charge keeps all it had, and the base charge's own
      // change (its description) was rolled back with the rest
      expect(await documentChargeId(MERGED_DOCUMENT)).toBe(MERGED_CHARGE);
      expect(await chargeSnapshot(MERGED_CHARGE)).toEqual(mergedBefore);
      expect(await chargeSnapshot(BASE_CHARGE)).toEqual(baseBefore);
    });

    it('merges nothing when only the second of two merged charges cannot be deleted', async () => {
      await seedMerge();
      await withSuperuserClient(async client => {
        await insertCharge(client, SECOND_MERGED_CHARGE, 'delete-charges: second merged');
        await annotateCharge(client, SECOND_MERGED_CHARGE);
        await insertDocument(client, SECOND_MERGED_DOCUMENT, SECOND_MERGED_CHARGE);
      });
      blockDelete(SECOND_MERGED_CHARGE);
      const before = await Promise.all(
        [BASE_CHARGE, MERGED_CHARGE, SECOND_MERGED_CHARGE].map(chargeSnapshot),
      );

      const result = await execute<{ mergeCharges: { __typename: string } }>(MERGE_CHARGES, {
        base: BASE_CHARGE,
        merged: [MERGED_CHARGE, SECOND_MERGED_CHARGE],
        description: 'delete-charges: base after merge',
      });

      const failure = result.errors?.[0]?.message ?? JSON.stringify(result.data?.mergeCharges);
      expect(failure).toMatch(/Failed to delete charge/);
      expect(await documentChargeId(MERGED_DOCUMENT)).toBe(MERGED_CHARGE);
      expect(await documentChargeId(SECOND_MERGED_DOCUMENT)).toBe(SECOND_MERGED_CHARGE);
      expect(
        await Promise.all([BASE_CHARGE, MERGED_CHARGE, SECOND_MERGED_CHARGE].map(chargeSnapshot)),
      ).toEqual(before);
    });

    it('moves the records to the base charge and deletes the merged charge with its annotations', async () => {
      await seedMerge();

      const result = await execute<{
        mergeCharges: { __typename: string; charge?: { id: string } };
      }>(MERGE_CHARGES, {
        base: BASE_CHARGE,
        merged: [MERGED_CHARGE],
        description: 'delete-charges: base after merge',
      });

      expect(result.errors).toBeUndefined();
      expect(result.data?.mergeCharges).toMatchObject({
        __typename: 'MergeChargeSuccessfulResult',
        charge: { id: BASE_CHARGE },
      });
      expect(await documentChargeId(MERGED_DOCUMENT)).toBe(BASE_CHARGE);
      expect(annotationCounts(await chargeSnapshot(MERGED_CHARGE))).toEqual(NONE);
      const [base] = (await chargeSnapshot(BASE_CHARGE)).charges;
      expect(base).toMatchObject({ user_description: 'delete-charges: base after merge' });
    });
  });

  describe('a charge a move left empty (deleteChargesIfEmpty)', () => {
    async function seedMove() {
      await withSuperuserClient(async client => {
        await insertCharge(client, MOVED_FROM_CHARGE, 'delete-charges: moved from');
        await insertCharge(client, MOVED_TO_CHARGE, 'delete-charges: moved to');
        await annotateCharge(client, MOVED_FROM_CHARGE);
        await insertDocument(client, MOVED_DOCUMENT, MOVED_FROM_CHARGE);
      });
    }

    it('keeps the emptied charge whole when its delete is refused, and the move still applies', async () => {
      await seedMove();
      blockDelete(MOVED_FROM_CHARGE);
      const before = await chargeSnapshot(MOVED_FROM_CHARGE);

      const result = await execute<{
        updateDocument: { __typename: string; deletedChargeId?: string | null };
      }>(MOVE_DOCUMENT, { documentId: MOVED_DOCUMENT, chargeId: MOVED_TO_CHARGE });

      expect(result.errors).toBeUndefined();
      expect(result.data?.updateDocument).toMatchObject({
        __typename: 'UpdateDocumentSuccessfulResult',
        deletedChargeId: null,
      });
      expect(await documentChargeId(MOVED_DOCUMENT)).toBe(MOVED_TO_CHARGE);
      // the cleanup failed as a whole: the charge keeps its tags, ledger records and links
      expect(await chargeSnapshot(MOVED_FROM_CHARGE)).toEqual(before);
    });

    it('inside a larger transaction, rolls back only the failed cleanup and commits the rest', async () => {
      await seedMove();
      blockDelete(MOVED_FROM_CHARGE);
      const before = await chargeSnapshot(MOVED_FROM_CHARGE);

      const result = await execute<{
        updateCharge: { __typename: string };
        updateDocument: { __typename: string; deletedChargeId?: string | null };
      }>(
        /* GraphQL */ `
          mutation MoveAtomically($to: UUID!, $documentId: UUID!) @atomic {
            updateCharge(chargeId: $to, fields: { userDescription: "delete-charges: received" }) {
              __typename
            }
            updateDocument(documentId: $documentId, fields: { chargeId: $to }) {
              __typename
              ... on UpdateDocumentSuccessfulResult {
                deletedChargeId
              }
            }
          }
        `,
        { to: MOVED_TO_CHARGE, documentId: MOVED_DOCUMENT },
      );

      expect(result.errors).toBeUndefined();
      expect(result.extensions?.transaction).toEqual({ mode: 'atomic', committed: true });
      expect(result.data?.updateDocument).toMatchObject({ deletedChargeId: null });
      // the operation's other writes committed: the earlier field and the move itself
      const [movedTo] = (await chargeSnapshot(MOVED_TO_CHARGE)).charges;
      expect(movedTo).toMatchObject({ user_description: 'delete-charges: received' });
      expect(await documentChargeId(MOVED_DOCUMENT)).toBe(MOVED_TO_CHARGE);
      // and only the cleanup's savepoint rolled back: the emptied charge is whole
      expect(await chargeSnapshot(MOVED_FROM_CHARGE)).toEqual(before);
    });

    it('deletes the emptied charge with its annotations', async () => {
      await seedMove();

      const result = await execute<{
        updateDocument: { __typename: string; deletedChargeId?: string | null };
      }>(MOVE_DOCUMENT, { documentId: MOVED_DOCUMENT, chargeId: MOVED_TO_CHARGE });

      expect(result.errors).toBeUndefined();
      expect(result.data?.updateDocument).toMatchObject({ deletedChargeId: MOVED_FROM_CHARGE });
      expect(annotationCounts(await chargeSnapshot(MOVED_FROM_CHARGE))).toEqual(NONE);
    });
  });
});
