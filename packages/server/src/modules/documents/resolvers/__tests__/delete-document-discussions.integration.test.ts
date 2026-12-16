import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyAdminContext } from '../../../../__tests__/helpers/admin-context-builder.js';
import { TestDatabase } from '../../../../__tests__/helpers/db-setup.js';
import { qualifyTable } from '../../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../../environment.js';
import { createGraphQLApp } from '../../../../modules-app.js';
import { agentPlugins } from '../../../../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../../../../plugins/db-cleanup-plugin.js';

/**
 * A deleted document's discussions are kept: they move up to its charge with a label naming the
 * document, and go with a document that has no charge only when the caller says how many
 * (`docs/charge-discussions/design.md` §6), end to end through the real application.
 *
 * Nothing in the API writes a discussion yet, so the tests insert them with SQL. The suite has a
 * business of its own, so cleaning up never reaches the rows other suites create meanwhile.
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
                throw new Error(`${String(key)} is stubbed in the document discussions test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'document-discussions-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'document-discussions-user');
const COUNTERPARTY = makeUUID('business', 'document-discussions-counterparty');
const AGENT_HEADERS = { 'x-agent-client': 'mcp/test; client=vitest' };
const DOCUMENT_DATE = '2026-03-01';

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{
    message: string;
    extensions?: { code?: string; discussions?: number };
  }>;
};

type DeleteDocumentResult = {
  deleteDocument: { success: boolean; chargeId: string | null; deletedChargeId: string | null };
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

const DELETE_DOCUMENT = /* GraphQL */ `
  mutation DeleteDocument($documentId: UUID!, $discussionsToDelete: Int) {
    deleteDocument(documentId: $documentId, discussionsToDelete: $discussionsToDelete) {
      success
      chargeId
      deletedChargeId
    }
  }
`;

async function insertCharge(description = 'document-discussions charge') {
  const id = randomUUID();
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [id, OWNER_ID, description],
    ),
  );
  return id;
}

/** An invoice the owner owes the counterparty, on `DOCUMENT_DATE`; returns its id and serial */
async function insertDocument(chargeId: string | null) {
  const id = randomUUID();
  const serialNumber = `dd-${id.slice(0, 8)}`;
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('documents')}
         (id, charge_id, owner_id, type, serial_number, date, total_amount, currency_code,
          creditor_id, debtor_id)
       VALUES ($1, $2, $3, 'INVOICE', $4, $5, 100, 'ILS', $6, $3)`,
      [id, chargeId, OWNER_ID, serialNumber, DOCUMENT_DATE, COUNTERPARTY],
    ),
  );
  return { id, serialNumber };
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

/** Where each discussion is now, by id: its charge or its document, and its label */
async function discussionItems(discussionIds: string[]) {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{
      id: string;
      charge_id: string | null;
      document_id: string | null;
      removed_item_label: string | null;
    }>(
      `SELECT id, charge_id, document_id, removed_item_label FROM ${qualifyTable('discussions')}
       WHERE id = ANY($1)`,
      [discussionIds],
    );
    return Object.fromEntries(
      rows.map(row => [
        row.id,
        {
          ...(row.charge_id ? { chargeId: row.charge_id } : { documentId: row.document_id }),
          removedItemLabel: row.removed_item_label,
        },
      ]),
    );
  });
}

/** Everything stored about a document and its discussions, so two snapshots compare as equal */
async function documentSnapshot(documentId: string) {
  return withSuperuserClient(async client => {
    const rowsOf = async (sql: string) => {
      const { rows } = await client.query<{ row: Record<string, unknown> }>(sql, [documentId]);
      return rows.map(({ row }) => row);
    };
    return {
      document: await rowsOf(
        `SELECT to_jsonb(d) AS row FROM ${qualifyTable('documents')} d WHERE d.id = $1`,
      ),
      discussions: await rowsOf(
        `SELECT to_jsonb(d) AS row FROM ${qualifyTable('discussions')} d WHERE d.document_id = $1
         ORDER BY d.id`,
      ),
      messages: await rowsOf(
        `SELECT to_jsonb(m) AS row FROM ${qualifyTable('discussion_messages')} m
         JOIN ${qualifyTable('discussions')} d ON d.id = m.discussion_id
         WHERE d.document_id = $1
         ORDER BY m.id`,
      ),
    };
  });
}

async function exists(table: 'charges' | 'documents', id: string): Promise<boolean> {
  return withSuperuserClient(async client => {
    const { rowCount } = await client.query(`SELECT 1 FROM ${qualifyTable(table)} WHERE id = $1`, [
      id,
    ]);
    return rowCount === 1;
  });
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
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = $1`, [OWNER_ID]);
  });
}

async function removeOwner() {
  await removeOwnerRows();
  await withSuperuserClient(async client => {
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
       VALUES ($1, 'Document discussions owner', 'business', NULL)`,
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
       VALUES ($1, 'Document discussions counterparty', 'business', $2)`,
      [COUNTERPARTY, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
      [COUNTERPARTY, OWNER_ID],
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
      ...agentPlugins(transformedSchema, { confirmationSecret: 'document-discussions-test-secret' }),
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

describe('deleteDocument on a document with a charge', () => {
  it('moves its discussions to its charge, labelled with the document', async () => {
    const chargeId = await insertCharge();
    const { id: documentId, serialNumber } = await insertDocument(chargeId);
    const { id: otherDocumentId } = await insertDocument(chargeId);
    const onDocument = [
      await insertDiscussion({ documentId }, 2),
      await insertDiscussion({ documentId }),
    ];
    const onOtherDocument = await insertDiscussion({ documentId: otherDocumentId });
    const onCharge = await insertDiscussion({ chargeId });

    const result = await execute<DeleteDocumentResult>(DELETE_DOCUMENT, { documentId });

    expect(result.errors).toBeUndefined();
    expect(result.data?.deleteDocument).toEqual({
      success: true,
      chargeId,
      deletedChargeId: null,
    });
    expect(await exists('documents', documentId)).toBe(false);
    const label = `Invoice ${serialNumber}, ${DOCUMENT_DATE}`;
    expect(await discussionItems([...onDocument, onOtherDocument, onCharge])).toEqual({
      [onDocument[0]!]: { chargeId, removedItemLabel: label },
      [onDocument[1]!]: { chargeId, removedItemLabel: label },
      [onOtherDocument]: { documentId: otherDocumentId, removedItemLabel: null },
      [onCharge]: { chargeId, removedItemLabel: null },
    });
    expect(await messageCount([...onDocument, onOtherDocument, onCharge])).toBe(5);
  });

  it('keeps the charge when its last document goes, since its discussions moved up to it', async () => {
    const chargeId = await insertCharge();
    const { id: documentId } = await insertDocument(chargeId);
    const discussion = await insertDiscussion({ documentId }, 2);

    const result = await execute<DeleteDocumentResult>(DELETE_DOCUMENT, { documentId });

    expect(result.errors).toBeUndefined();
    expect(result.data?.deleteDocument).toEqual({
      success: true,
      chargeId,
      deletedChargeId: null,
    });
    expect(await exists('charges', chargeId)).toBe(true);
    expect(await discussionItems([discussion])).toMatchObject({ [discussion]: { chargeId } });
    expect(await messageCount([discussion])).toBe(2);
  });

  it('still deletes a charge its last document leaves with nothing, discussions included', async () => {
    const chargeId = await insertCharge();
    const { id: documentId } = await insertDocument(chargeId);

    const result = await execute<DeleteDocumentResult>(DELETE_DOCUMENT, { documentId });

    expect(result.errors).toBeUndefined();
    expect(result.data?.deleteDocument).toEqual({
      success: true,
      chargeId,
      deletedChargeId: chargeId,
    });
    expect(await exists('charges', chargeId)).toBe(false);
  });
});

describe('deleteDocument on a document with no charge', () => {
  async function seedDocument() {
    const { id: documentId } = await insertDocument(null);
    const discussions = [
      await insertDiscussion({ documentId }, 2),
      await insertDiscussion({ documentId }),
    ];
    return { documentId, discussions, before: await documentSnapshot(documentId) };
  }

  it('is refused without discussionsToDelete, with the number, and changes nothing', async () => {
    const { documentId, before } = await seedDocument();

    const result = await execute<DeleteDocumentResult>(DELETE_DOCUMENT, { documentId });

    expect(result.data?.deleteDocument ?? null).toBeNull();
    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'DISCUSSIONS_TO_DELETE_MISMATCH',
      discussions: 2,
    });
    expect(result.errors?.[0]?.message).toContain('2 discussions');
    expect(await documentSnapshot(documentId)).toEqual(before);
  });

  it('is refused with a wrong number, which the error corrects, and changes nothing', async () => {
    const { documentId, before } = await seedDocument();

    const result = await execute<DeleteDocumentResult>(DELETE_DOCUMENT, {
      documentId,
      discussionsToDelete: 3,
    });

    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'DISCUSSIONS_TO_DELETE_MISMATCH',
      discussions: 2,
    });
    expect(result.errors?.[0]?.message).toContain('2 discussions');
    expect(await documentSnapshot(documentId)).toEqual(before);
  });

  it('deletes the document with its discussions and their messages given the right number', async () => {
    const { documentId, discussions } = await seedDocument();

    const result = await execute<DeleteDocumentResult>(DELETE_DOCUMENT, {
      documentId,
      discussionsToDelete: 2,
    });

    expect(result.errors).toBeUndefined();
    expect(result.data?.deleteDocument).toEqual({
      success: true,
      chargeId: null,
      deletedChargeId: null,
    });
    expect(await documentSnapshot(documentId)).toEqual({
      document: [],
      discussions: [],
      messages: [],
    });
    expect(await discussionItems(discussions)).toEqual({});
    expect(await messageCount(discussions)).toBe(0);
  });

  it('deletes a document with no discussions as before', async () => {
    const { id: documentId } = await insertDocument(null);

    const result = await execute<DeleteDocumentResult>(DELETE_DOCUMENT, { documentId });

    expect(result.errors).toBeUndefined();
    expect(result.data?.deleteDocument.success).toBe(true);
    expect(await exists('documents', documentId)).toBe(false);
  });

  it('shows an agent the refusal in its preview, and deletes nothing', async () => {
    const { documentId, before } = await seedDocument();

    const refused = await execute<DeleteDocumentResult>(
      DELETE_DOCUMENT,
      { documentId },
      AGENT_HEADERS,
    );
    expect(refused.errors?.map(error => error.extensions)).toContainEqual(
      expect.objectContaining({ code: 'DISCUSSIONS_TO_DELETE_MISMATCH', discussions: 2 }),
    );

    const preview = await execute<DeleteDocumentResult>(
      DELETE_DOCUMENT,
      { documentId, discussionsToDelete: 2 },
      AGENT_HEADERS,
    );
    expect(preview.data?.deleteDocument).toMatchObject({ success: true, chargeId: null });
    expect(preview.errors?.[0]?.extensions?.code).toBe('AGENT_CONFIRMATION_REQUIRED');

    expect(await documentSnapshot(documentId)).toEqual(before);
  });
});
