import { createRequire } from 'node:module';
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
import { BUSINESS_SCOPE_HEADER, parseBusinessScopeHeader } from '../../../plugins/business-scope-header.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';

/**
 * Starting a discussion and reading it, end to end through the real application
 * (`createGraphQLApp`) and a real database (spec W1–W3, F1, F2, F4, B1).
 *
 * The test pool is a superuser's, so row-level security does not apply here: what keeps a
 * member of two businesses from writing on the other one's item is the server's own check, which
 * is what these tests exercise. The policies themselves are covered by the RLS catalog tests.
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
                throw new Error(`${String(key)} is stubbed in the discussions test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/**
 * The seeded admin business (`db.seedAdmin()`), whose complete admin context the split needs.
 * Shared with suites running in parallel, so this suite never removes it and only removes the
 * rows it created.
 */
const OWNER_A = makeUUID('business', 'Admin Business');
/** A second business, of which the member below is also a member. */
const OWNER_B = makeUUID('business', 'discussions-second-business');

/** A member of both businesses; A is their primary one, so A is what their requests write to. */
const MEMBER = makeUUID('user', 'discussions-member');
const MEMBER_EMAIL = 'discussions-member@example.com';
/** A member of A with no Auth0 profile and no invitation: no name is known for them. */
const NAMELESS_MEMBER = makeUUID('user', 'discussions-nameless-member');

const BANK_ACCOUNT = makeUUID('financial-account', 'discussions-bank');

const CHARGE = makeUUID('charge', 'discussions-charge');
const OTHER_CHARGE = makeUUID('charge', 'discussions-other-charge');
const SPLIT_CHARGE = makeUUID('charge', 'discussions-split-charge');
const CHARGE_OF_B = makeUUID('charge', 'discussions-charge-of-b');
const ALL_CHARGES = [CHARGE, OTHER_CHARGE, SPLIT_CHARGE, CHARGE_OF_B];

const DOCUMENT = makeUUID('document', 'discussions-document');
/** Keeps CHARGE from being emptied (and deleted) when DOCUMENT moves away. */
const STAYING_DOCUMENT = makeUUID('document', 'discussions-staying-document');
/** Keeps SPLIT_CHARGE from being emptied when its transaction is split off. */
const SPLIT_DOCUMENT = makeUUID('document', 'discussions-split-document');
const ALL_DOCUMENTS = [DOCUMENT, STAYING_DOCUMENT, SPLIT_DOCUMENT];

const TRANSACTION = makeUUID('transaction', 'discussions-transaction');
const RAW_TRANSACTION_KEY = makeUUID('raw-transaction', 'discussions-raw-transaction');

const EMPTY_UUID = '00000000-0000-0000-0000-000000000000';

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type App = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let yoga: App;

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  { user = MEMBER, headers = {} }: { user?: string; headers?: Record<string, string> } = {},
): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': user, ...headers },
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

const START_DISCUSSION = /* GraphQL */ `
  mutation StartDiscussion($input: StartDiscussionInput!) {
    startDiscussion(input: $input) {
      id
      kind
      isOpen
    }
  }
`;

const CHARGE_DISCUSSIONS = /* GraphQL */ `
  query ChargeDiscussions($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussions {
        id
        kind
        isOpen
        onCharge {
          id
        }
        onDocument {
          id
        }
        onTransaction {
          id
        }
        charge {
          id
        }
        removedItemLabel
        createdAt
        startedBy {
          userId
          name
        }
        messages {
          content
          contentState
          byAssistant
          createdAt
          author {
            userId
            name
          }
        }
      }
    }
  }
`;

const MOVE_DOCUMENT = /* GraphQL */ `
  mutation MoveDocument($documentId: UUID!, $chargeId: UUID!) {
    updateDocument(documentId: $documentId, fields: { chargeId: $chargeId }) {
      __typename
      ... on CommonError {
        message
      }
    }
  }
`;

const SPLIT_TRANSACTION = /* GraphQL */ `
  mutation SplitTransaction($transactionIds: [UUID!]!, $chargeId: UUID!) {
    updateTransactions(transactionIds: $transactionIds, fields: { chargeId: $chargeId }) {
      __typename
      ... on CommonError {
        message
      }
    }
  }
`;

type DiscussionResult = {
  id: string;
  kind: 'NOTE' | 'ISSUE';
  isOpen: boolean;
  onCharge: { id: string } | null;
  onDocument: { id: string } | null;
  onTransaction: { id: string } | null;
  charge: { id: string } | null;
  removedItemLabel: string | null;
  createdAt: string;
  startedBy: { userId: string; name: string };
  messages: Array<{
    content: string | null;
    contentState: string;
    byAssistant: boolean;
    createdAt: string;
    author: { userId: string; name: string };
  }>;
};

async function start(
  item: Record<string, string>,
  kind: 'NOTE' | 'ISSUE',
  content: string,
  options?: Parameters<typeof execute>[2],
) {
  return execute<{ startDiscussion: { id: string; kind: string; isOpen: boolean } }>(
    START_DISCUSSION,
    { input: { item, kind, content } },
    options,
  );
}

async function startOk(item: Record<string, string>, kind: 'NOTE' | 'ISSUE', content: string) {
  const result = await start(item, kind, content);
  expect(result.errors).toBeUndefined();
  return result.data!.startDiscussion;
}

async function discussionsOf(chargeId: string, options?: Parameters<typeof execute>[2]) {
  const result = await execute<{ charge: { discussions: DiscussionResult[] } }>(
    CHARGE_DISCUSSIONS,
    { chargeId },
    options,
  );
  expect(result.errors).toBeUndefined();
  return result.data!.charge.discussions;
}

async function transactionChargeId(): Promise<string> {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{ charge_id: string }>(
      `SELECT charge_id FROM ${qualifyTable('transactions')} WHERE id = $1`,
      [TRANSACTION],
    );
    return rows[0]!.charge_id;
  });
}

async function storedDiscussionCount(column: string, ids: string[]): Promise<number> {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{ count: string }>(
      `SELECT count(*) FROM ${qualifyTable('discussions')} WHERE ${column} = ANY($1)`,
      [ids],
    );
    return Number(rows[0]!.count);
  });
}

async function insertCharge(client: PoolClient, id: string, ownerId: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
    [id, ownerId, 'discussions integration test'],
  );
}

async function insertDocument(client: PoolClient, id: string, chargeId: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('documents')} (id, charge_id, owner_id) VALUES ($1, $2, $3)`,
    [id, chargeId, OWNER_A],
  );
}

/** Deletes the rows each test creates; safe to run when nothing exists. */
async function removeTestRows() {
  await withSuperuserClient(async client => {
    const { rows } = await client.query<{ charge_id: string }>(
      `SELECT charge_id FROM ${qualifyTable('transactions')} WHERE id = $1`,
      [TRANSACTION],
    );
    // the charge a split created for the transaction
    const charges = [...ALL_CHARGES, ...rows.map(row => row.charge_id)];
    await client.query(
      `DELETE FROM ${qualifyTable('discussions')}
       WHERE charge_id = ANY($1) OR document_id = ANY($2) OR transaction_id = $3`,
      [charges, ALL_DOCUMENTS, TRANSACTION],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions')} WHERE id = $1`, [TRANSACTION]);
    await client.query(
      `DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE etherscan_id = $1`,
      [RAW_TRANSACTION_KEY],
    );
    await client.query(`DELETE FROM ${qualifyTable('documents')} WHERE id = ANY($1)`, [
      ALL_DOCUMENTS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [charges]);
  });
}

async function seedTestRows() {
  await withSuperuserClient(async client => {
    await insertCharge(client, CHARGE, OWNER_A);
    await insertCharge(client, OTHER_CHARGE, OWNER_A);
    await insertCharge(client, SPLIT_CHARGE, OWNER_A);
    await insertCharge(client, CHARGE_OF_B, OWNER_B);
    await insertDocument(client, DOCUMENT, CHARGE);
    await insertDocument(client, STAYING_DOCUMENT, CHARGE);
    await insertDocument(client, SPLIT_DOCUMENT, SPLIT_CHARGE);

    const {
      rows: [raw],
    } = await client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id) VALUES ($1) RETURNING id`,
      [RAW_TRANSACTION_KEY],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('transactions')} (
         id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
         currency, event_date, debit_date, amount, current_balance, is_fee, currency_rate, owner_id
       )
       VALUES ($1, $2, $3, $4, 'discussions-ref', 'TEST', $5, 'ILS', '2026-03-01', '2026-03-02',
               -100, 0, false, 1, $6)`,
      [TRANSACTION, BANK_ACCOUNT, SPLIT_CHARGE, raw!.id, RAW_TRANSACTION_KEY, OWNER_A],
    );
  });
}

async function removeFixtures() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE id = $1`, [
      BANK_ACCOUNT,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('invitations')} WHERE user_id = $1`, [MEMBER]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      [MEMBER, NAMELESS_MEMBER],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_B]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER_B],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_B]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OWNER_B,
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
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Discussions second business', 'business', NULL)`,
      [OWNER_B],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [OWNER_B],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_B],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
      [OWNER_B],
    );
    // The most recently updated membership is the primary one: A.
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id, updated_at)
       VALUES ($1, $2, 'accountant', now() - interval '1 day'),
              ($1, $3, 'business_owner', now()),
              ($4, $3, 'accountant', now())`,
      [MEMBER, OWNER_B, OWNER_A, NAMELESS_MEMBER],
    );
    // No Auth0 here: the member is named by the email they were invited with.
    await client.query(
      `INSERT INTO ${qualifyTable('invitations')}
         (business_id, email, role_id, user_id, token_hash, expires_at, accepted_at)
       VALUES ($1, $2, 'business_owner', $3, 'discussions-test-token', now() + interval '1 day', now())`,
      [OWNER_A, MEMBER_EMAIL, MEMBER],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner_id)
       VALUES ($1, 'discussions-0001', 'BANK_ACCOUNT', $2)`,
      [BANK_ACCOUNT, OWNER_A],
    );
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: ({ request }) => {
      const scope = parseBusinessScopeHeader(request.headers.get(BUSINESS_SCOPE_HEADER));
      return {
        env,
        pool,
        rawAuth: {
          authType: 'devBypass',
          token: request.headers.get('x-test-user'),
          ...(scope.kind === 'absent' ? {} : { requestedBusinessScope: scope }),
        },
      };
    },
  });
});

beforeEach(async () => {
  await removeTestRows();
  await seedTestRows();
  // the refusals below are expected; their logs are noise here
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

describe('starting a discussion and reading it', () => {
  it('shows a note on a document on its charge, with no open or resolved state (W1, F1)', async () => {
    const started = await startOk(
      { documentId: DOCUMENT },
      'NOTE',
      '  VAT is zero here: the supplier is abroad.  ',
    );
    expect(started).toMatchObject({ kind: 'NOTE', isOpen: false });

    const [discussion, ...others] = await discussionsOf(CHARGE);
    expect(others).toEqual([]);
    expect(discussion).toMatchObject({
      id: started.id,
      kind: 'NOTE',
      isOpen: false,
      onCharge: null,
      onDocument: { id: DOCUMENT },
      onTransaction: null,
      charge: { id: CHARGE },
      removedItemLabel: null,
      startedBy: { userId: MEMBER, name: MEMBER_EMAIL },
    });
    expect(discussion!.messages).toEqual([
      {
        content: 'VAT is zero here: the supplier is abroad.',
        contentState: 'SHOWN',
        byAssistant: false,
        createdAt: expect.any(String),
        author: { userId: MEMBER, name: MEMBER_EMAIL },
      },
    ]);
  });

  it('starts an issue open, on a transaction (W2)', async () => {
    const started = await startOk({ transactionId: TRANSACTION }, 'ISSUE', 'Which invoice is this?');
    expect(started).toMatchObject({ kind: 'ISSUE', isOpen: true });

    const [discussion] = await discussionsOf(SPLIT_CHARGE);
    expect(discussion).toMatchObject({
      id: started.id,
      isOpen: true,
      onTransaction: { id: TRANSACTION },
      charge: { id: SPLIT_CHARGE },
    });
  });

  it('holds two issues and a note on one charge at once, each with its own messages (W3)', async () => {
    const first = await startOk({ chargeId: OTHER_CHARGE }, 'ISSUE', 'First question');
    const note = await startOk({ chargeId: OTHER_CHARGE }, 'NOTE', 'Some context');
    const second = await startOk({ chargeId: OTHER_CHARGE }, 'ISSUE', 'Second question');

    const discussions = await discussionsOf(OTHER_CHARGE);
    expect(
      discussions.map(({ id, kind, isOpen, onCharge, messages }) => ({
        id,
        kind,
        isOpen,
        onCharge,
        texts: messages.map(message => message.content),
      })),
    ).toEqual([
      { id: first.id, kind: 'ISSUE', isOpen: true, onCharge: { id: OTHER_CHARGE }, texts: ['First question'] },
      { id: note.id, kind: 'NOTE', isOpen: false, onCharge: { id: OTHER_CHARGE }, texts: ['Some context'] },
      { id: second.id, kind: 'ISSUE', isOpen: true, onCharge: { id: OTHER_CHARGE }, texts: ['Second question'] },
    ]);
  });

  it("moves a document's discussion with the document to another charge (F2)", async () => {
    const own = await startOk({ chargeId: CHARGE }, 'NOTE', "The charge's own note");
    const onDocument = await startOk({ documentId: DOCUMENT }, 'ISSUE', 'About this document');

    const moved = await execute<{ updateDocument: { __typename: string } }>(MOVE_DOCUMENT, {
      documentId: DOCUMENT,
      chargeId: OTHER_CHARGE,
    });
    expect(moved.errors).toBeUndefined();
    expect(moved.data?.updateDocument.__typename).toBe('UpdateDocumentSuccessfulResult');

    expect((await discussionsOf(CHARGE)).map(d => d.id)).toEqual([own.id]);
    const [arrived, ...others] = await discussionsOf(OTHER_CHARGE);
    expect(others).toEqual([]);
    expect(arrived).toMatchObject({
      id: onDocument.id,
      onDocument: { id: DOCUMENT },
      charge: { id: OTHER_CHARGE },
    });
  });

  it("leaves the charge's own discussion where it was when the charge is split (F4)", async () => {
    const own = await startOk({ chargeId: SPLIT_CHARGE }, 'NOTE', 'Why these belong together');
    const onTransaction = await startOk({ transactionId: TRANSACTION }, 'ISSUE', 'Is this a refund?');

    const split = await execute<{ updateTransactions: { __typename: string } }>(SPLIT_TRANSACTION, {
      transactionIds: [TRANSACTION],
      chargeId: EMPTY_UUID,
    });
    expect(split.errors).toBeUndefined();
    expect(split.data?.updateTransactions.__typename).toBe('UpdatedTransactionsSuccessfulResult');
    const newChargeId = await transactionChargeId();
    expect(newChargeId).not.toBe(SPLIT_CHARGE);

    expect((await discussionsOf(SPLIT_CHARGE)).map(d => d.id)).toEqual([own.id]);
    const [followed, ...others] = await discussionsOf(newChargeId);
    expect(others).toEqual([]);
    expect(followed).toMatchObject({ id: onTransaction.id, charge: { id: newChargeId } });
  });

  it("refuses a member of two businesses on the other business's item (B1)", async () => {
    const refused = await start({ chargeId: CHARGE_OF_B }, 'NOTE', 'Written on the wrong business');

    expect(refused.data).toBeNull();
    expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(refused.errors?.[0]?.message).toContain('another of your businesses');
    expect(await storedDiscussionCount('charge_id', [CHARGE_OF_B])).toBe(0);

    // the same member, writing for that business, can
    const forB = await start({ chargeId: CHARGE_OF_B }, 'NOTE', 'Written for the second business', {
      headers: { [BUSINESS_SCOPE_HEADER]: OWNER_B },
    });
    expect(forB.errors).toBeUndefined();
    expect(await storedDiscussionCount('charge_id', [CHARGE_OF_B])).toBe(1);
  });

  it('stores "Unknown member" for a member with no known name', async () => {
    const started = await start({ chargeId: CHARGE }, 'NOTE', 'Written by someone unnamed', {
      user: NAMELESS_MEMBER,
    });
    expect(started.errors).toBeUndefined();

    const [discussion] = await discussionsOf(CHARGE);
    expect(discussion!.messages[0]!.author).toEqual({
      userId: NAMELESS_MEMBER,
      name: 'Unknown member',
    });
    const stored = await withSuperuserClient(client =>
      client.query<{ author_name: string }>(
        `SELECT author_name FROM ${qualifyTable('discussion_messages')} WHERE discussion_id = $1`,
        [started.data!.startDiscussion.id],
      ),
    );
    expect(stored.rows).toEqual([{ author_name: 'Unknown member' }]);
  });

  it("marks a message written through an assistant, and withholds it from assistants only (A1, A2)", async () => {
    const assistant = { headers: { 'x-agent-client': 'accounter-mcp/test' } };
    const started = await start({ chargeId: CHARGE }, 'ISSUE', 'Asked through an assistant', assistant);
    expect(started.errors).toBeUndefined();

    const [forPerson] = await discussionsOf(CHARGE);
    expect(forPerson!.messages[0]).toMatchObject({
      content: 'Asked through an assistant',
      contentState: 'SHOWN',
      byAssistant: true,
    });

    const [forAssistant] = await discussionsOf(CHARGE, assistant);
    expect(forAssistant!.messages[0]).toMatchObject({
      content: null,
      contentState: 'WITHHELD',
      byAssistant: true,
      author: { userId: MEMBER, name: MEMBER_EMAIL },
    });
  });
});
