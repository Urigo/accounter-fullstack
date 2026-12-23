import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyAdminContext } from '../../../__tests__/helpers/admin-context-builder.js';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { qualifyTable } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import { agentPlugins } from '../../../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';

/**
 * Discussions survive merges and moves, and go with a deleted charge only when the caller says how
 * many (`docs/charge-discussions/design.md` §6), end to end through the real application.
 *
 * Nothing in the API writes a discussion yet, so the tests insert them with SQL.
 *
 * The suite has a business of its own: `autoMatchCharges` merges any matching charges of the
 * caller's business, and must not reach the charges other suites create meanwhile.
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
                throw new Error(`${String(key)} is stubbed in the charge discussions test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'charge-discussions-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'charge-discussions-user');
const COUNTERPARTY = makeUUID('business', 'charge-discussions-counterparty');
const ACCOUNT_ID = makeUUID('financial-account', 'charge-discussions-account');
const AGENT_HEADERS = { 'x-agent-client': 'mcp/test; client=vitest' };

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{
    message: string;
    extensions?: { code?: string; discussions?: number };
  }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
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
  mutation DeleteCharge($chargeId: UUID!, $discussionsToDelete: Int) {
    deleteCharge(chargeId: $chargeId, discussionsToDelete: $discussionsToDelete)
  }
`;

const MERGE_CHARGES = /* GraphQL */ `
  mutation MergeCharges($base: UUID!, $merged: [UUID!]!) {
    mergeCharges(baseChargeID: $base, chargeIdsToMerge: $merged) {
      __typename
      ... on CommonError {
        message
      }
    }
  }
`;

const AUTO_MATCH = /* GraphQL */ `
  mutation AutoMatch {
    autoMatchCharges {
      totalMatches
      mergedCharges {
        chargeId
      }
      errors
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

/** A day a few weeks back: auto-match only looks at charges of the last year */
const RECENT_DATE = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function insertCharge(description: string | null = 'charge-discussions charge') {
  const id = randomUUID();
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [id, OWNER_ID, description],
    ),
  );
  return id;
}

/** An invoice the owner owes the counterparty: 100 ILS, on `RECENT_DATE` */
async function insertDocument(chargeId: string) {
  const id = randomUUID();
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('documents')}
         (id, charge_id, owner_id, type, serial_number, date, total_amount, currency_code,
          creditor_id, debtor_id)
       VALUES ($1, $2, $3, 'INVOICE', $4, $5, 100, 'ILS', $6, $3)`,
      [id, chargeId, OWNER_ID, `cd-${id.slice(0, 8)}`, RECENT_DATE, COUNTERPARTY],
    ),
  );
  return id;
}

/** A bank transaction paying the counterparty 100 ILS, on `RECENT_DATE` */
async function insertTransaction(chargeId: string) {
  const id = randomUUID();
  const originKey = randomUUID();
  await withSuperuserClient(async client => {
    // A raw row with only an etherscan id starts none of the bank or card handlers, which would
    // create charges of their own.
    const {
      rows: [raw],
    } = await client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id) VALUES ($1) RETURNING id`,
      [originKey],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('transactions')} (
         id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
         currency, event_date, debit_date, amount, current_balance, is_fee, currency_rate,
         business_id, owner_id
       )
       VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', $7, $7, -100, 0, false, 1, $8, $9)`,
      [
        id,
        ACCOUNT_ID,
        chargeId,
        raw!.id,
        `cd-${originKey.slice(0, 8)}`,
        originKey,
        RECENT_DATE,
        COUNTERPARTY,
        OWNER_ID,
      ],
    );
  });
  return id;
}

/** A discussion on one item, with as many messages as asked for; returns its id */
async function insertDiscussion(
  item: { chargeId: string } | { documentId: string },
  messages = 1,
): Promise<string> {
  return withSuperuserClient(async client => {
    const {
      rows: [discussion],
    } = await client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('discussions')} (owner_id, charge_id, document_id, kind, started_by)
       VALUES ($1, $2, $3, 'issue', $4) RETURNING id`,
      [
        OWNER_ID,
        'chargeId' in item ? item.chargeId : null,
        'documentId' in item ? item.documentId : null,
        USER_ID,
      ],
    );
    for (let i = 0; i < messages; i++) {
      await client.query(
        `INSERT INTO ${qualifyTable('discussion_messages')}
           (owner_id, discussion_id, author_id, author_name, content)
         VALUES ($1, $2, $3, 'Test member', $4)`,
        [OWNER_ID, discussion!.id, USER_ID, `message ${i + 1}`],
      );
    }
    return discussion!.id;
  });
}

/** Where each discussion is now, by id: its charge or its document */
async function discussionItems(discussionIds: string[]) {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{
      id: string;
      charge_id: string | null;
      document_id: string | null;
    }>(
      `SELECT id, charge_id, document_id FROM ${qualifyTable('discussions')} WHERE id = ANY($1)`,
      [discussionIds],
    );
    return Object.fromEntries(
      rows.map(row => [
        row.id,
        row.charge_id ? { chargeId: row.charge_id } : { documentId: row.document_id },
      ]),
    );
  });
}

/** Everything stored about a charge and its discussions, so two snapshots compare as equal */
async function chargeSnapshot(chargeId: string) {
  return withSuperuserClient(async client => {
    const rowsOf = async (sql: string) => {
      const { rows } = await client.query<{ row: Record<string, unknown> }>(sql, [chargeId]);
      return rows.map(({ row }) => row);
    };
    return {
      charge: await rowsOf(
        `SELECT to_jsonb(c) AS row FROM ${qualifyTable('charges')} c WHERE c.id = $1`,
      ),
      discussions: await rowsOf(
        `SELECT to_jsonb(d) AS row FROM ${qualifyTable('discussions')} d WHERE d.charge_id = $1
         ORDER BY d.id`,
      ),
      messages: await rowsOf(
        `SELECT to_jsonb(m) AS row FROM ${qualifyTable('discussion_messages')} m
         JOIN ${qualifyTable('discussions')} d ON d.id = m.discussion_id
         WHERE d.charge_id = $1
         ORDER BY m.id`,
      ),
    };
  });
}

async function chargeExists(chargeId: string): Promise<boolean> {
  return (await chargeSnapshot(chargeId)).charge.length === 1;
}

async function messageCount(discussionIds: string[]): Promise<number> {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{ count: string }>(
      `SELECT count(*) FROM ${qualifyTable('discussion_messages')} WHERE discussion_id = ANY($1)`,
      [discussionIds],
    );
    return Number(rows[0]!.count);
  });
}

/** Deletes everything the suite's business holds; safe to run when nothing exists */
async function removeOwnerRows() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('discussions')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('documents')} WHERE owner_id = $1`, [OWNER_ID]);
    const { rows: rawRows } = await client.query<{ source_id: string }>(
      `DELETE FROM ${qualifyTable('transactions')} WHERE owner_id = $1 RETURNING source_id`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [
      rawRows.map(row => row.source_id),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = $1`, [OWNER_ID]);
  });
}

async function removeOwner() {
  await removeOwnerRows();
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [COUNTERPARTY]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      COUNTERPARTY,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_ID]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OWNER_ID,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwner();

  await withSuperuserClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Charge discussions owner', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    // Mutations resolve the write target through the owner's admin context.
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Charge discussions counterparty', 'business', $2)`,
      [COUNTERPARTY, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
      [COUNTERPARTY, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner_id)
       VALUES ($1, 'charge-discussions', 'BANK_ACCOUNT', $2)`,
      [ACCOUNT_ID, OWNER_ID],
    );
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      // Same order as the server: before the modules plugin, so the transaction runs inside
      // the execution graphql-modules sets up.
      ...agentPlugins(transformedSchema, { confirmationSecret: 'charge-discussions-test-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(async () => {
  await removeOwnerRows();
  // the refusals below are expected; their logs are noise here
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(async () => {
  if (!db) {
    return;
  }
  vi.restoreAllMocks();
  await removeOwner();
});

describe('discussions through merges', () => {
  it('mergeCharges moves the merged charges’ own discussions to the base charge', async () => {
    const base = await insertCharge('charge-discussions base');
    const merged = await insertCharge('charge-discussions merged');
    const document = await insertDocument(merged);
    const onBase = await insertDiscussion({ chargeId: base });
    const onMerged = [
      await insertDiscussion({ chargeId: merged }, 2),
      await insertDiscussion({ chargeId: merged }),
    ];
    const onDocument = await insertDiscussion({ documentId: document });

    const result = await execute<{ mergeCharges: { __typename: string; message?: string } }>(
      MERGE_CHARGES,
      { base, merged: [merged] },
    );

    expect(result.errors).toBeUndefined();
    expect(result.data?.mergeCharges.__typename).toBe('MergeChargeSuccessfulResult');
    expect(await chargeExists(merged)).toBe(false);
    expect(await discussionItems([onBase, ...onMerged, onDocument])).toEqual({
      [onBase]: { chargeId: base },
      [onMerged[0]!]: { chargeId: base },
      [onMerged[1]!]: { chargeId: base },
      // a document's discussion stays on the document, which moved with the merge
      [onDocument]: { documentId: document },
    });
    expect(await messageCount([onBase, ...onMerged, onDocument])).toBe(5);
  });

  it('autoMatchCharges moves the merged-away charge’s discussions to the charge it keeps', async () => {
    // Both unmatched and described: the transaction charge is the one kept.
    const transactionCharge = await insertCharge('charge-discussions paid');
    const documentCharge = await insertCharge('charge-discussions invoiced');
    await insertTransaction(transactionCharge);
    await insertDocument(documentCharge);
    const onKept = await insertDiscussion({ chargeId: transactionCharge });
    const onMergedAway = await insertDiscussion({ chargeId: documentCharge }, 2);

    const result = await execute<{
      autoMatchCharges: {
        totalMatches: number;
        mergedCharges: Array<{ chargeId: string }>;
        errors: string[];
      };
    }>(AUTO_MATCH);

    expect(result.errors).toBeUndefined();
    expect(result.data?.autoMatchCharges).toEqual({
      totalMatches: 1,
      mergedCharges: [{ chargeId: transactionCharge }],
      errors: [],
    });
    expect(await chargeExists(documentCharge)).toBe(false);
    expect(await discussionItems([onKept, onMergedAway])).toEqual({
      [onKept]: { chargeId: transactionCharge },
      [onMergedAway]: { chargeId: transactionCharge },
    });
    expect(await messageCount([onKept, onMergedAway])).toBe(3);
  });
});

describe('a move that empties a charge with discussions', () => {
  it('keeps the charge, with its discussions', async () => {
    const from = await insertCharge('charge-discussions moved from');
    const to = await insertCharge('charge-discussions moved to');
    const document = await insertDocument(from);
    const discussion = await insertDiscussion({ chargeId: from });

    const result = await execute<{
      updateDocument: { __typename: string; deletedChargeId?: string | null };
    }>(MOVE_DOCUMENT, { documentId: document, chargeId: to });

    expect(result.errors).toBeUndefined();
    expect(result.data?.updateDocument).toMatchObject({
      __typename: 'UpdateDocumentSuccessfulResult',
      deletedChargeId: null,
    });
    expect(await chargeExists(from)).toBe(true);
    expect(await discussionItems([discussion])).toEqual({ [discussion]: { chargeId: from } });
  });

  it('is not refused to an agent, since nothing is deleted', async () => {
    const from = await insertCharge('charge-discussions agent moved from');
    const to = await insertCharge('charge-discussions agent moved to');
    const document = await insertDocument(from);
    await insertDiscussion({ chargeId: from });

    const result = await execute<{
      updateDocument: { __typename: string; deletedChargeId?: string | null };
    }>(MOVE_DOCUMENT, { documentId: document, chargeId: to }, AGENT_HEADERS);

    expect(result.errors).toBeUndefined();
    expect(result.data?.updateDocument).toMatchObject({ deletedChargeId: null });
    expect(await chargeExists(from)).toBe(true);
  });
});

describe('deleteCharge on a charge with discussions', () => {
  async function seedCharge() {
    const chargeId = await insertCharge('charge-discussions to delete');
    const discussions = [
      await insertDiscussion({ chargeId }, 2),
      await insertDiscussion({ chargeId }),
    ];
    return { chargeId, discussions, before: await chargeSnapshot(chargeId) };
  }

  it('is refused without discussionsToDelete, with the number, and changes nothing', async () => {
    const { chargeId, before } = await seedCharge();

    const result = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, { chargeId });

    expect(result.data?.deleteCharge ?? null).toBeNull();
    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'DISCUSSIONS_TO_DELETE_MISMATCH',
      discussions: 2,
    });
    expect(result.errors?.[0]?.message).toContain('2 discussions');
    expect(await chargeSnapshot(chargeId)).toEqual(before);
  });

  it('is refused with a wrong number, which the error corrects, and changes nothing', async () => {
    const { chargeId, before } = await seedCharge();

    const result = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, {
      chargeId,
      discussionsToDelete: 1,
    });

    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'DISCUSSIONS_TO_DELETE_MISMATCH',
      discussions: 2,
    });
    expect(result.errors?.[0]?.message).toContain('2 discussions');
    expect(await chargeSnapshot(chargeId)).toEqual(before);
  });

  it('deletes the charge with its discussions and their messages given the right number', async () => {
    const { chargeId, discussions } = await seedCharge();

    const result = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, {
      chargeId,
      discussionsToDelete: 2,
    });

    expect(result.errors).toBeUndefined();
    expect(result.data?.deleteCharge).toBe(true);
    expect(await chargeSnapshot(chargeId)).toEqual({ charge: [], discussions: [], messages: [] });
    expect(await messageCount(discussions)).toBe(0);
  });

  it('refuses a number given for a charge that has no discussions', async () => {
    const chargeId = await insertCharge('charge-discussions none');

    const result = await execute<{ deleteCharge: boolean }>(DELETE_CHARGE, {
      chargeId,
      discussionsToDelete: 1,
    });

    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'DISCUSSIONS_TO_DELETE_MISMATCH',
      discussions: 0,
    });
    expect(await chargeExists(chargeId)).toBe(true);
  });

  it('shows an agent the number in its preview, and deletes nothing', async () => {
    const { chargeId, before } = await seedCharge();

    const refused = await execute<{ deleteCharge: boolean }>(
      DELETE_CHARGE,
      { chargeId },
      AGENT_HEADERS,
    );
    expect(refused.errors?.map(error => error.extensions)).toContainEqual(
      expect.objectContaining({ code: 'DISCUSSIONS_TO_DELETE_MISMATCH', discussions: 2 }),
    );

    const preview = await execute<{ deleteCharge: boolean }>(
      DELETE_CHARGE,
      { chargeId, discussionsToDelete: 2 },
      AGENT_HEADERS,
    );
    expect(preview.data).toEqual({ deleteCharge: true });
    expect(preview.errors?.[0]?.extensions?.code).toBe('AGENT_CONFIRMATION_REQUIRED');

    expect(await chargeSnapshot(chargeId)).toEqual(before);
  });
});
