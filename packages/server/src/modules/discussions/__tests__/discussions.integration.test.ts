import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { ensureUserAccount } from '../../../__tests__/helpers/seed-helpers.js';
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
/** A member of A whose account has no name or address, and no invitation: nothing to call them by. */
const NAMELESS_MEMBER = makeUUID('user', 'discussions-nameless-member');
/** A member of A who writes and then leaves the business. */
const FORMER_MEMBER = makeUUID('user', 'discussions-former-member');
const FORMER_MEMBER_EMAIL = 'discussions-former-member@example.com';
/** A user of A as an employee: not a member of its discussions (spec §3). */
const EMPLOYEE = makeUUID('user', 'discussions-employee');
/** A member of B only. */
const MEMBER_OF_B = makeUUID('user', 'discussions-member-of-b');
/** Nobody's user id. */
const STRANGER = makeUUID('user', 'discussions-stranger');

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
/** A document that is in no charge. */
const UNCHARGED_DOCUMENT = makeUUID('document', 'discussions-uncharged-document');
const ALL_DOCUMENTS = [DOCUMENT, STAYING_DOCUMENT, SPLIT_DOCUMENT, UNCHARGED_DOCUMENT];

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

async function insertDocument(client: PoolClient, id: string, chargeId: string | null) {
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
    await insertDocument(client, UNCHARGED_DOCUMENT, null);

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
    await client.query(`DELETE FROM ${qualifyTable('invitations')} WHERE user_id = ANY($1)`, [
      [MEMBER, FORMER_MEMBER],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      [MEMBER, NAMELESS_MEMBER, FORMER_MEMBER, EMPLOYEE, MEMBER_OF_B],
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
    for (const userId of [MEMBER, NAMELESS_MEMBER, EMPLOYEE, MEMBER_OF_B]) {
      await ensureUserAccount(client, userId);
    }
    // The most recently updated membership is the primary one: A.
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id, updated_at)
       VALUES ($1, $2, 'accountant', now() - interval '1 day'),
              ($1, $3, 'business_owner', now()),
              ($4, $3, 'accountant', now()),
              ($5, $3, 'employee', now()),
              ($6, $2, 'accountant', now())`,
      [MEMBER, OWNER_B, OWNER_A, NAMELESS_MEMBER, EMPLOYEE, MEMBER_OF_B],
    );
    // The account has no name: the member is named by the email they were invited with.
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

const DISCUSSION_FIELDS = /* GraphQL */ `
  fragment ReadDiscussion on Discussion {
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
    startedBy {
      userId
      name
      isFormerMember
    }
    messages {
      content
      contentState
      byAssistant
      createdAt
      author {
        userId
        name
        isFormerMember
      }
    }
  }
`;

const REPLY = /* GraphQL */ `
  mutation Reply($input: ReplyToDiscussionInput!) {
    replyToDiscussion(input: $input) {
      ...ReadDiscussion
    }
  }
  ${DISCUSSION_FIELDS}
`;

/** For the second business, which has no admin context here: its charge cannot be read. */
const REPLY_BRIEF = /* GraphQL */ `
  mutation ReplyBrief($input: ReplyToDiscussionInput!) {
    replyToDiscussion(input: $input) {
      id
    }
  }
`;

const DOCUMENT_DISCUSSIONS = /* GraphQL */ `
  query DocumentDiscussions($documentId: UUID!) {
    documentById(documentId: $documentId) {
      id
      discussions {
        ...ReadDiscussion
      }
    }
  }
  ${DISCUSSION_FIELDS}
`;

const TRANSACTION_DISCUSSIONS = /* GraphQL */ `
  query TransactionDiscussions($transactionIds: [UUID!]!) {
    transactionsByIDs(transactionIDs: $transactionIds) {
      id
      discussions {
        ...ReadDiscussion
      }
    }
  }
  ${DISCUSSION_FIELDS}
`;

const CHARGE_DISCUSSIONS_WITH_PEOPLE = /* GraphQL */ `
  query ChargeDiscussionsWithPeople($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussions {
        ...ReadDiscussion
      }
    }
  }
  ${DISCUSSION_FIELDS}
`;

type Person = { userId: string; name: string; isFormerMember: boolean };
type ReadDiscussion = Omit<DiscussionResult, 'startedBy' | 'messages' | 'removedItemLabel' | 'createdAt'> & {
  startedBy: Person;
  messages: Array<{
    content: string | null;
    contentState: string;
    byAssistant: boolean;
    createdAt: string;
    author: Person;
  }>;
};

async function reply(discussionId: string, content: string, options?: Parameters<typeof execute>[2]) {
  return execute<{ replyToDiscussion: ReadDiscussion }>(
    REPLY,
    { input: { discussionId, content } },
    options,
  );
}

async function replyOk(discussionId: string, content: string, options?: Parameters<typeof execute>[2]) {
  const result = await reply(discussionId, content, options);
  expect(result.errors).toBeUndefined();
  return result.data!.replyToDiscussion;
}

async function readChargeDiscussions(chargeId: string, options?: Parameters<typeof execute>[2]) {
  const result = await execute<{ charge: { discussions: ReadDiscussion[] } }>(
    CHARGE_DISCUSSIONS_WITH_PEOPLE,
    { chargeId },
    options,
  );
  expect(result.errors).toBeUndefined();
  return result.data!.charge.discussions;
}

async function storedMessageCount(discussionId: string): Promise<number> {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{ count: string }>(
      `SELECT count(*) FROM ${qualifyTable('discussion_messages')} WHERE discussion_id = $1`,
      [discussionId],
    );
    return Number(rows[0]!.count);
  });
}

const member: Person = { userId: MEMBER, name: MEMBER_EMAIL, isFormerMember: false };
const namelessMember: Person = {
  userId: NAMELESS_MEMBER,
  name: 'Unknown member',
  isFormerMember: false,
};

describe('replying to a discussion', () => {
  it('returns the replies under the discussion, in the order written, with their authors (W4)', async () => {
    const started = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Which contract is this for?');

    await replyOk(started.id, 'The one signed in March', { user: NAMELESS_MEMBER });
    const replied = await replyOk(started.id, '  Thanks, that settles it  ');

    // a reply leaves the issue open (spec §8.1)
    expect(replied).toMatchObject({ id: started.id, kind: 'ISSUE', isOpen: true });
    expect(replied.messages.map(({ content, author }) => ({ content, author }))).toEqual([
      { content: 'Which contract is this for?', author: member },
      { content: 'The one signed in March', author: namelessMember },
      { content: 'Thanks, that settles it', author: member },
    ]);
    const times = replied.messages.map(message => Date.parse(message.createdAt));
    expect(times).toEqual([...times].sort((a, b) => a - b));

    const [read] = await readChargeDiscussions(CHARGE);
    expect(read!.messages).toEqual(replied.messages);
  });

  it("refuses a reply on another business's discussion (B1)", async () => {
    const onB = await start({ chargeId: CHARGE_OF_B }, 'ISSUE', 'Asked in the second business', {
      headers: { [BUSINESS_SCOPE_HEADER]: OWNER_B },
    });
    expect(onB.errors).toBeUndefined();
    const discussionId = onB.data!.startDiscussion.id;

    const replyBrief = (content: string, options?: Parameters<typeof execute>[2]) =>
      execute<{ replyToDiscussion: { id: string } }>(
        REPLY_BRIEF,
        { input: { discussionId, content } },
        options,
      );

    // the member reads B, but this request writes to A
    const refused = await replyBrief('Written on the wrong business');
    expect(refused.data).toBeNull();
    expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(refused.errors?.[0]?.message).toContain('another of your businesses');

    expect(await storedMessageCount(discussionId)).toBe(1);

    // the same member, writing for that business, can
    const forB = await replyBrief('Written for the second business', {
      headers: { [BUSINESS_SCOPE_HEADER]: OWNER_B },
    });
    expect(forB.errors).toBeUndefined();
    expect(forB.data?.replyToDiscussion.id).toBe(discussionId);
    expect(await storedMessageCount(discussionId)).toBe(2);
  });

  it('answers NOT_FOUND for a discussion outside the read scope (B1)', async () => {
    const onB = await start({ chargeId: CHARGE_OF_B }, 'ISSUE', 'Asked in the second business', {
      headers: { [BUSINESS_SCOPE_HEADER]: OWNER_B },
    });
    expect(onB.errors).toBeUndefined();
    const discussionId = onB.data!.startDiscussion.id;

    for (const options of [
      // a member of A only
      { user: NAMELESS_MEMBER },
      // a member of both, whose request reads A only
      { headers: { [BUSINESS_SCOPE_HEADER]: OWNER_A } },
    ]) {
      const refused = await execute(
        REPLY_BRIEF,
        { input: { discussionId, content: 'Not mine to answer' } },
        options,
      );
      expect(refused.data).toBeNull();
      expect(refused.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    }
    expect(await storedMessageCount(discussionId)).toBe(1);
  });

  it('marks a reply written through an assistant, and withholds it from assistants only (A1, A2)', async () => {
    const assistant = { headers: { 'x-agent-client': 'accounter-mcp/test' } };
    const started = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Asked by a person');
    const fromAssistant = await replyOk(started.id, 'Answered through an assistant', assistant);

    // the assistant's own response withholds the assistant's text too
    expect(fromAssistant.messages.map(({ content, contentState, byAssistant }) => ({ content, contentState, byAssistant }))).toEqual([
      { content: 'Asked by a person', contentState: 'SHOWN', byAssistant: false },
      { content: null, contentState: 'WITHHELD', byAssistant: true },
    ]);
    expect(fromAssistant.messages[1]!.author).toEqual(member);

    const [forPerson] = await readChargeDiscussions(CHARGE);
    expect(forPerson!.messages[1]).toMatchObject({
      content: 'Answered through an assistant',
      contentState: 'SHOWN',
      byAssistant: true,
      author: member,
    });
  });
});

describe("members' names", () => {
  it('shows a current member under their name as it is now', async () => {
    const started = await startOk({ chargeId: CHARGE }, 'NOTE', 'Written before a rename');
    await withSuperuserClient(client =>
      client.query(
        `UPDATE ${qualifyTable('discussion_messages')} SET author_name = 'An earlier name'
         WHERE discussion_id = $1`,
        [started.id],
      ),
    );

    const [read] = await readChargeDiscussions(CHARGE);
    expect(read!.startedBy).toEqual(member);
    expect(read!.messages[0]!.author).toEqual(member);
  });

  it('keeps the name a member wrote under after they leave, and marks them as a former member', async () => {
    await addFormerMemberToA();
    const started = await start({ chargeId: CHARGE }, 'ISSUE', 'Asked before leaving', {
      user: FORMER_MEMBER,
    });
    expect(started.errors).toBeUndefined();
    await replyOk(started.data!.startDiscussion.id, 'Answered by someone who stays');

    await removeFormerMemberFromA();

    const formerMember: Person = {
      userId: FORMER_MEMBER,
      name: FORMER_MEMBER_EMAIL,
      isFormerMember: true,
    };
    const [read] = await readChargeDiscussions(CHARGE);
    expect(read!.startedBy).toEqual(formerMember);
    expect(read!.messages.map(message => message.author)).toEqual([formerMember, member]);
  });
});

describe("a document's and a transaction's own discussions", () => {
  it('lists the discussions on one document, and not those on its charge or other documents', async () => {
    const onDocument = await startOk({ documentId: DOCUMENT }, 'ISSUE', 'Is this the final invoice?');
    await startOk({ documentId: STAYING_DOCUMENT }, 'NOTE', 'About the other document');
    await startOk({ chargeId: CHARGE }, 'NOTE', 'About the charge');

    const result = await execute<{ documentById: { discussions: ReadDiscussion[] } }>(
      DOCUMENT_DISCUSSIONS,
      { documentId: DOCUMENT },
    );
    expect(result.errors).toBeUndefined();
    const [discussion, ...others] = result.data!.documentById.discussions;
    expect(others).toEqual([]);
    expect(discussion).toMatchObject({
      id: onDocument.id,
      onDocument: { id: DOCUMENT },
      charge: { id: CHARGE },
      startedBy: member,
    });
    expect(discussion!.messages.map(message => message.content)).toEqual([
      'Is this the final invoice?',
    ]);
  });

  it('lists the discussions on a document that is in no charge', async () => {
    const onDocument = await startOk({ documentId: UNCHARGED_DOCUMENT }, 'NOTE', 'Not booked yet');

    const result = await execute<{ documentById: { discussions: ReadDiscussion[] } }>(
      DOCUMENT_DISCUSSIONS,
      { documentId: UNCHARGED_DOCUMENT },
    );
    expect(result.errors).toBeUndefined();
    expect(result.data!.documentById.discussions).toMatchObject([
      { id: onDocument.id, onDocument: { id: UNCHARGED_DOCUMENT }, charge: null },
    ]);
  });

  it('lists the discussions on one transaction, and not those on its charge', async () => {
    const onTransaction = await startOk({ transactionId: TRANSACTION }, 'ISSUE', 'Is this a refund?');
    await startOk({ chargeId: SPLIT_CHARGE }, 'NOTE', 'About the charge');

    const result = await execute<{ transactionsByIDs: Array<{ discussions: ReadDiscussion[] }> }>(
      TRANSACTION_DISCUSSIONS,
      { transactionIds: [TRANSACTION] },
    );
    expect(result.errors).toBeUndefined();
    const [transaction] = result.data!.transactionsByIDs;
    expect(transaction!.discussions).toMatchObject([
      {
        id: onTransaction.id,
        isOpen: true,
        onTransaction: { id: TRANSACTION },
        charge: { id: SPLIT_CHARGE },
      },
    ]);
  });
});

const RESOLUTION_FIELDS = /* GraphQL */ `
  fragment Resolution on Discussion {
    id
    kind
    isOpen
    resolvedAt
    resolvedBy {
      userId
      name
      isFormerMember
    }
    canChangeKind
    messages {
      content
    }
  }
`;

const RESOLVE = /* GraphQL */ `
  mutation Resolve($discussionId: UUID!) {
    resolveDiscussion(discussionId: $discussionId) {
      ...Resolution
    }
  }
  ${RESOLUTION_FIELDS}
`;

const REOPEN = /* GraphQL */ `
  mutation Reopen($discussionId: UUID!) {
    reopenDiscussion(discussionId: $discussionId) {
      ...Resolution
    }
  }
  ${RESOLUTION_FIELDS}
`;

const SET_KIND = /* GraphQL */ `
  mutation SetKind($discussionId: UUID!, $kind: DiscussionKind!) {
    setDiscussionKind(discussionId: $discussionId, kind: $kind) {
      ...Resolution
    }
  }
  ${RESOLUTION_FIELDS}
`;

const CHARGE_RESOLUTIONS = /* GraphQL */ `
  query ChargeResolutions($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussions {
        ...Resolution
      }
    }
  }
  ${RESOLUTION_FIELDS}
`;

type Resolution = {
  id: string;
  kind: 'NOTE' | 'ISSUE';
  isOpen: boolean;
  resolvedAt: string | null;
  resolvedBy: Person | null;
  canChangeKind: boolean;
  messages: Array<{ content: string | null }>;
};

type Options = Parameters<typeof execute>[2];

async function resolve(discussionId: string, options?: Options) {
  return execute<{ resolveDiscussion: Resolution }>(RESOLVE, { discussionId }, options);
}

async function reopen(discussionId: string, options?: Options) {
  return execute<{ reopenDiscussion: Resolution }>(REOPEN, { discussionId }, options);
}

async function setKind(discussionId: string, kind: 'NOTE' | 'ISSUE', options?: Options) {
  return execute<{ setDiscussionKind: Resolution }>(SET_KIND, { discussionId, kind }, options);
}

function ok<T>(result: GraphQLResponse<T>): T {
  expect(result.errors).toBeUndefined();
  return result.data!;
}

async function resolutionsOf(chargeId: string, options?: Options) {
  const result = await execute<{ charge: { discussions: Resolution[] } }>(
    CHARGE_RESOLUTIONS,
    { chargeId },
    options,
  );
  return ok(result).charge.discussions;
}

/** The discussion row as stored, for what a refused write must leave unchanged. */
async function storedDiscussion(discussionId: string) {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<Record<string, unknown>>(
      `SELECT kind, resolved_at, resolved_by, resolved_by_name, updated_at
       FROM ${qualifyTable('discussions')} WHERE id = $1`,
      [discussionId],
    );
    return rows[0];
  });
}

/** Makes FORMER_MEMBER a member of A, named by the email they were invited with. */
async function addFormerMemberToA() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('invitations')} WHERE user_id = $1`, [
      FORMER_MEMBER,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      FORMER_MEMBER,
    ]);
    await ensureUserAccount(client, FORMER_MEMBER);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'accountant')`,
      [FORMER_MEMBER, OWNER_A],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('invitations')}
         (business_id, email, role_id, user_id, token_hash, expires_at, accepted_at)
       VALUES ($1, $2, 'accountant', $3, 'discussions-former-token', now() + interval '1 day', now())`,
      [OWNER_A, FORMER_MEMBER_EMAIL, FORMER_MEMBER],
    );
  });
}

async function removeFormerMemberFromA() {
  await withSuperuserClient(client =>
    client.query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1 AND business_id = $2`,
      [FORMER_MEMBER, OWNER_A],
    ),
  );
}

describe('resolving and reopening an issue', () => {
  it('shows who resolved it and when, and keeps it with its messages (R1, R4)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Which contract is this for?');
    const before = Date.now();

    const resolved = ok(await resolve(issue.id, { user: NAMELESS_MEMBER })).resolveDiscussion;

    expect(resolved).toMatchObject({
      id: issue.id,
      kind: 'ISSUE',
      isOpen: false,
      resolvedBy: namelessMember,
      messages: [{ content: 'Which contract is this for?' }],
    });
    const resolvedAt = Date.parse(resolved.resolvedAt!);
    expect(resolvedAt).toBeGreaterThanOrEqual(before - 1000);
    expect(resolvedAt).toBeLessThanOrEqual(Date.now() + 1000);

    const [read] = await resolutionsOf(CHARGE);
    expect(read).toEqual({ ...resolved, canChangeKind: true });
  });

  it('reopens a resolved issue, clearing who resolved it (R2)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Is VAT right here?');
    ok(await resolve(issue.id));

    const reopened = ok(await reopen(issue.id, { user: NAMELESS_MEMBER })).reopenDiscussion;
    expect(reopened).toMatchObject({ isOpen: true, resolvedAt: null, resolvedBy: null });
    expect(await storedDiscussion(issue.id)).toMatchObject({
      resolved_at: null,
      resolved_by: null,
      resolved_by_name: null,
    });
  });

  it('refuses to resolve a resolved issue or a note, and to reopen an open issue', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Open question');
    const note = await startOk({ chargeId: CHARGE }, 'NOTE', 'Some context');

    const reopenOpen = await reopen(issue.id);
    expect(reopenOpen.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(reopenOpen.errors?.[0]?.message).toContain('already open');

    ok(await resolve(issue.id));
    const stored = await storedDiscussion(issue.id);
    const twice = await resolve(issue.id, { user: NAMELESS_MEMBER });
    expect(twice.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(twice.errors?.[0]?.message).toContain('already resolved');
    expect(await storedDiscussion(issue.id)).toEqual(stored);

    for (const refused of [await resolve(note.id), await reopen(note.id)]) {
      expect(refused.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(refused.errors?.[0]?.message).toContain('is a note');
    }
  });

  it('leaves another issue on the same item open (R3)', async () => {
    const first = await startOk({ documentId: DOCUMENT }, 'ISSUE', 'First question');
    const second = await startOk({ documentId: DOCUMENT }, 'ISSUE', 'Second question');

    ok(await resolve(first.id));

    const read = await resolutionsOf(CHARGE);
    expect(read.map(({ id, isOpen }) => ({ id, isOpen }))).toEqual([
      { id: first.id, isOpen: false },
      { id: second.id, isOpen: true },
    ]);
  });

  it('is not reopened by a reply (spec §8.1)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Which invoice is this?');
    ok(await resolve(issue.id));

    const replied = await replyOk(issue.id, 'Thanks, that settles it', { user: NAMELESS_MEMBER });
    expect(replied.isOpen).toBe(false);

    const [read] = await resolutionsOf(CHARGE);
    expect(read).toMatchObject({ isOpen: false, resolvedBy: member });
    expect(read!.messages).toHaveLength(2);
  });

  it('keeps the name of a resolver who left, marked as a former member', async () => {
    await addFormerMemberToA();
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Resolved by someone who leaves');
    ok(await resolve(issue.id, { user: FORMER_MEMBER }));
    await removeFormerMemberFromA();

    const [read] = await resolutionsOf(CHARGE);
    expect(read!.resolvedBy).toEqual({
      userId: FORMER_MEMBER,
      name: FORMER_MEMBER_EMAIL,
      isFormerMember: true,
    });
  });
});

describe("changing a discussion's kind", () => {
  it('turns a note into an open issue (W5)', async () => {
    const note = await startOk({ chargeId: CHARGE }, 'NOTE', 'This needs an answer after all');

    const changed = ok(await setKind(note.id, 'ISSUE')).setDiscussionKind;
    expect(changed).toMatchObject({ kind: 'ISSUE', isOpen: true, resolvedAt: null });
  });

  it('turns a resolved issue into a note that is no longer open or resolved (W5)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Only context, really');
    const openIssue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Also only context');
    ok(await resolve(issue.id, { user: NAMELESS_MEMBER }));

    for (const id of [issue.id, openIssue.id]) {
      const changed = ok(await setKind(id, 'NOTE')).setDiscussionKind;
      expect(changed).toMatchObject({
        kind: 'NOTE',
        isOpen: false,
        resolvedAt: null,
        resolvedBy: null,
      });
    }
    expect(await storedDiscussion(issue.id)).toMatchObject({
      kind: 'note',
      resolved_at: null,
      resolved_by: null,
      resolved_by_name: null,
    });
  });

  it('refuses any member but the one who started it (W6)', async () => {
    const note = await startOk({ chargeId: CHARGE }, 'NOTE', 'Started by the first member');
    const stored = await storedDiscussion(note.id);

    const [read] = await resolutionsOf(CHARGE, { user: NAMELESS_MEMBER });
    expect(read!.canChangeKind).toBe(false);

    const refused = await setKind(note.id, 'ISSUE', { user: NAMELESS_MEMBER });
    expect(refused.data).toBeNull();
    expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(refused.errors?.[0]?.message).toContain('Only the member who started');
    expect(await storedDiscussion(note.id)).toEqual(stored);
  });
});

describe('resolve, reopen and change kind across businesses (B1)', () => {
  it("refuses another business's discussion and changes nothing", async () => {
    const forB = { headers: { [BUSINESS_SCOPE_HEADER]: OWNER_B } };
    const onB = await start({ chargeId: CHARGE_OF_B }, 'ISSUE', 'Asked in the second business', forB);
    expect(onB.errors).toBeUndefined();
    const discussionId = onB.data!.startDiscussion.id;
    const stored = await storedDiscussion(discussionId);

    const brief = (mutation: string) => /* GraphQL */ `
      mutation ($discussionId: UUID!) {
        ${mutation}
      }
    `;
    const attempts = [
      brief('resolveDiscussion(discussionId: $discussionId) { id }'),
      brief('reopenDiscussion(discussionId: $discussionId) { id }'),
      brief('setDiscussionKind(discussionId: $discussionId, kind: NOTE) { id }'),
    ];
    for (const query of attempts) {
      // the member reads B, but this request writes to A
      const refused = await execute(query, { discussionId });
      expect(refused.data).toBeNull();
      expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
      expect(refused.errors?.[0]?.message).toContain('another of your businesses');

      // a member of A only does not see it at all
      const unseen = await execute(query, { discussionId }, { user: NAMELESS_MEMBER });
      expect(unseen.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    }
    expect(await storedDiscussion(discussionId)).toEqual(stored);

    // the same member, writing for that business, can
    const resolved = await execute(attempts[0]!, { discussionId }, forB);
    expect(resolved.errors).toBeUndefined();
  });
});

describe('the charge itself (R5)', () => {
  it('is not changed by any discussion mutation, nor is its accountant approval', async () => {
    const chargeRow = () =>
      withSuperuserClient(async client => {
        const { rows } = await client.query<{ charge: Record<string, unknown> }>(
          `SELECT to_jsonb(c) AS charge FROM ${qualifyTable('charges')} c WHERE id = $1`,
          [CHARGE],
        );
        return rows[0]!.charge;
      });
    await withSuperuserClient(client =>
      client.query(
        `UPDATE ${qualifyTable('charges')} SET accountant_status = 'APPROVED' WHERE id = $1`,
        [CHARGE],
      ),
    );
    const before = await chargeRow();
    expect(before['accountant_status']).toBe('APPROVED');

    const onCharge = await startOk({ chargeId: CHARGE }, 'ISSUE', 'On the charge');
    const onDocument = await startOk({ documentId: DOCUMENT }, 'NOTE', 'On its document');
    await replyOk(onCharge.id, 'A reply');
    ok(await resolve(onCharge.id));
    ok(await reopen(onCharge.id));
    ok(await setKind(onCharge.id, 'NOTE'));
    ok(await setKind(onDocument.id, 'ISSUE'));
    ok(await resolve(onDocument.id));
    const [firstMessage, replyMessage] = await messagesOf(onCharge.id);
    ok(await editMessage(firstMessage!.id, 'On the charge, edited'));
    ok(await removeMessage(replyMessage!.id));

    expect(await chargeRow()).toEqual(before);
  });
});

const MESSAGE_STATE_FIELDS = /* GraphQL */ `
  fragment MessageState on Discussion {
    id
    kind
    isOpen
    startedBy {
      userId
    }
    messages {
      id
      content
      contentState
      byAssistant
      isMine
      editedAt
      removedAt
      author {
        userId
      }
    }
  }
`;

const EDIT_MESSAGE = /* GraphQL */ `
  mutation EditMessage($messageId: UUID!, $content: String!) {
    editDiscussionMessage(messageId: $messageId, content: $content) {
      ...MessageState
    }
  }
  ${MESSAGE_STATE_FIELDS}
`;

const REMOVE_MESSAGE = /* GraphQL */ `
  mutation RemoveMessage($messageId: UUID!) {
    removeDiscussionMessage(messageId: $messageId) {
      ...MessageState
    }
  }
  ${MESSAGE_STATE_FIELDS}
`;

const CHARGE_MESSAGE_STATES = /* GraphQL */ `
  query ChargeMessageStates($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussions {
        ...MessageState
      }
    }
  }
  ${MESSAGE_STATE_FIELDS}
`;

type MessageState = {
  id: string;
  kind: 'NOTE' | 'ISSUE';
  isOpen: boolean;
  startedBy: { userId: string };
  messages: Array<{
    id: string;
    content: string | null;
    contentState: string;
    byAssistant: boolean;
    isMine: boolean;
    editedAt: string | null;
    removedAt: string | null;
    author: { userId: string };
  }>;
};

async function editMessage(messageId: string, content: string, options?: Options) {
  return execute<{ editDiscussionMessage: MessageState }>(
    EDIT_MESSAGE,
    { messageId, content },
    options,
  );
}

async function removeMessage(messageId: string, options?: Options) {
  return execute<{ removeDiscussionMessage: MessageState }>(REMOVE_MESSAGE, { messageId }, options);
}

/** The discussions on CHARGE, as the given caller reads them. */
async function messageStatesOf(options?: Options) {
  const result = await execute<{ charge: { discussions: MessageState[] } }>(
    CHARGE_MESSAGE_STATES,
    { chargeId: CHARGE },
    options,
  );
  return ok(result).charge.discussions;
}

/** One discussion's messages, as the member reads them. */
async function messagesOf(discussionId: string, options?: Options) {
  const discussion = (await messageStatesOf(options)).find(({ id }) => id === discussionId);
  expect(discussion).toBeDefined();
  return discussion!.messages;
}

/** The message row as stored: the database, not the API, is what must have lost the text. */
async function storedMessage(messageId: string) {
  return withSuperuserClient(async client => {
    const { rows } = await client.query<{
      content: string | null;
      mentions: string[];
      agent_client: string | null;
      edited_at: Date | null;
      removed_at: Date | null;
    }>(
      `SELECT content, mentions::text[] AS mentions, agent_client, edited_at, removed_at
       FROM ${qualifyTable('discussion_messages')} WHERE id = $1`,
      [messageId],
    );
    return rows[0];
  });
}

function expectRecent(timestamp: string | null, since: number) {
  expect(timestamp).not.toBeNull();
  const at = Date.parse(timestamp!);
  expect(at).toBeGreaterThanOrEqual(since - 1000);
  expect(at).toBeLessThanOrEqual(Date.now() + 1000);
}

describe('editing a message', () => {
  it('shows the edit as edited, to everyone (E1)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Which contract is this for?');
    await replyOk(issue.id, 'The one signed in March', { user: NAMELESS_MEMBER });
    const [first, answer] = await messagesOf(issue.id);
    const before = Date.now();

    const edited = ok(
      await editMessage(first!.id, '  Which contract is this for, March or April?  '),
    ).editDiscussionMessage;

    expect(edited).toMatchObject({ id: issue.id, kind: 'ISSUE', isOpen: true });
    expect(edited.messages[0]).toMatchObject({
      id: first!.id,
      content: 'Which contract is this for, March or April?',
      contentState: 'SHOWN',
      isMine: true,
      removedAt: null,
    });
    expectRecent(edited.messages[0]!.editedAt, before);
    // the other messages are untouched
    expect(edited.messages[1]).toEqual(answer);

    // another member sees it edited too, and cannot edit it
    const [read] = await messageStatesOf({ user: NAMELESS_MEMBER });
    expect(read!.messages[0]).toEqual({ ...edited.messages[0], isMine: false });
    expect(read!.messages[1]!.isMine).toBe(true);

    expect(await storedMessage(first!.id)).toMatchObject({
      content: 'Which contract is this for, March or April?',
      mentions: [],
      removed_at: null,
    });
  });

  it('refuses empty text and a removed message', async () => {
    const note = await startOk({ chargeId: CHARGE }, 'NOTE', 'Some context');
    const [message] = await messagesOf(note.id);

    const empty = await editMessage(message!.id, '   ');
    expect(empty.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');

    ok(await removeMessage(message!.id));
    const stored = await storedMessage(message!.id);
    const removed = await editMessage(message!.id, 'Back again');
    expect(removed.data).toBeNull();
    expect(removed.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(removed.errors?.[0]?.message).toContain('was removed');
    expect(await storedMessage(message!.id)).toEqual(stored);
  });
});

describe('removing a message', () => {
  it('erases its text and mentions from the database and keeps the replies around it (E2)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Is VAT right here?');
    await replyOk(issue.id, `I think it is zero-rated, @[Someone](user:${NAMELESS_MEMBER})?`);
    await replyOk(issue.id, 'It is, the client is abroad', { user: NAMELESS_MEMBER });
    const [, middle] = await messagesOf(issue.id);
    expect(await storedMessage(middle!.id)).toMatchObject({ mentions: [NAMELESS_MEMBER] });
    const before = Date.now();

    const removed = ok(await removeMessage(middle!.id)).removeDiscussionMessage;

    expect(removed.messages.map(({ content, contentState }) => ({ content, contentState }))).toEqual([
      { content: 'Is VAT right here?', contentState: 'SHOWN' },
      { content: null, contentState: 'REMOVED' },
      { content: 'It is, the client is abroad', contentState: 'SHOWN' },
    ]);
    expect(removed.messages[1]).toMatchObject({ id: middle!.id, isMine: true, author: { userId: MEMBER } });
    expectRecent(removed.messages[1]!.removedAt, before);

    const stored = await storedMessage(middle!.id);
    expect(stored).toMatchObject({ content: null, mentions: [] });
    expect(stored!.removed_at).not.toBeNull();

    // removing it again changes nothing
    const again = ok(await removeMessage(middle!.id)).removeDiscussionMessage;
    expect(again.messages[1]).toEqual(removed.messages[1]);
    expect(await storedMessage(middle!.id)).toEqual(stored);

    const [read] = await messageStatesOf({ user: NAMELESS_MEMBER });
    expect(read!.messages[1]).toMatchObject({ content: null, contentState: 'REMOVED', isMine: false });
  });

  it('keeps the discussion and its replies when the first message is removed (E3)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Which invoice is this?');
    await replyOk(issue.id, 'The one from the supplier', { user: NAMELESS_MEMBER });
    const [first] = await messagesOf(issue.id);

    ok(await removeMessage(first!.id));

    const [read] = await messageStatesOf();
    expect(read).toMatchObject({
      id: issue.id,
      kind: 'ISSUE',
      isOpen: true,
      startedBy: { userId: MEMBER },
    });
    expect(read!.messages.map(({ content, contentState }) => ({ content, contentState }))).toEqual([
      { content: null, contentState: 'REMOVED' },
      { content: 'The one from the supplier', contentState: 'SHOWN' },
    ]);
    expect(await storedMessageCount(issue.id)).toBe(2);
  });
});

describe("a message an assistant wrote for a member (A4)", () => {
  it('is edited and removed by that member as their own, and keeps its assistant mark', async () => {
    const assistant = { headers: { 'x-agent-client': 'accounter-mcp/test' } };
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Asked by a person');
    await replyOk(issue.id, 'Answered through an assistant', assistant);

    const [, byAssistant] = await messagesOf(issue.id);
    expect(byAssistant).toMatchObject({ byAssistant: true, isMine: true, author: { userId: MEMBER } });
    // through an assistant, which may not edit or remove, it is not offered
    const [viaAssistant] = await messageStatesOf(assistant);
    expect(viaAssistant!.messages[1]).toMatchObject({ byAssistant: true, isMine: false });

    const edited = ok(await editMessage(byAssistant!.id, 'Corrected by the member'))
      .editDiscussionMessage;
    expect(edited.messages[1]).toMatchObject({
      content: 'Corrected by the member',
      byAssistant: true,
      isMine: true,
    });
    expect(edited.messages[1]!.editedAt).not.toBeNull();
    expect(await storedMessage(byAssistant!.id)).toMatchObject({
      content: 'Corrected by the member',
      agent_client: 'accounter-mcp/test',
    });

    const removed = ok(await removeMessage(byAssistant!.id)).removeDiscussionMessage;
    expect(removed.messages[1]).toMatchObject({
      content: null,
      contentState: 'REMOVED',
      byAssistant: true,
    });
    expect(await storedMessage(byAssistant!.id)).toMatchObject({
      content: null,
      agent_client: 'accounter-mcp/test',
    });
  });
});

describe('who may edit or remove a message', () => {
  it('refuses any member but its author, and changes nothing (E1, E2)', async () => {
    const note = await startOk({ chargeId: CHARGE }, 'NOTE', 'Written by the first member');
    const [message] = await messagesOf(note.id);
    const stored = await storedMessage(message!.id);

    for (const refused of [
      await editMessage(message!.id, 'Rewritten by someone else', { user: NAMELESS_MEMBER }),
      await removeMessage(message!.id, { user: NAMELESS_MEMBER }),
    ]) {
      expect(refused.data).toBeNull();
      expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
      expect(refused.errors?.[0]?.message).toContain('Only the member who wrote');
    }
    expect(await storedMessage(message!.id)).toEqual(stored);
  });

  it("refuses another business's message, and one that does not exist (B1)", async () => {
    const forB = { headers: { [BUSINESS_SCOPE_HEADER]: OWNER_B } };
    const onB = await execute<{ startDiscussion: { messages: Array<{ id: string }> } }>(
      /* GraphQL */ `
        mutation StartOnB($input: StartDiscussionInput!) {
          startDiscussion(input: $input) {
            messages {
              id
            }
          }
        }
      `,
      { input: { item: { chargeId: CHARGE_OF_B }, kind: 'NOTE', content: 'Written in B' } },
      forB,
    );
    const [message] = ok(onB).startDiscussion.messages;
    const stored = await storedMessage(message!.id);

    const brief = {
      edit: /* GraphQL */ `
        mutation ($messageId: UUID!) {
          editDiscussionMessage(messageId: $messageId, content: "Rewritten") { id }
        }
      `,
      remove: /* GraphQL */ `
        mutation ($messageId: UUID!) {
          removeDiscussionMessage(messageId: $messageId) { id }
        }
      `,
    };
    for (const query of [brief.edit, brief.remove]) {
      // the member reads B, but this request writes to A
      const refused = await execute(query, { messageId: message!.id });
      expect(refused.data).toBeNull();
      expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
      expect(refused.errors?.[0]?.message).toContain('another of your businesses');

      // a member of A only does not see it at all
      const unseen = await execute(query, { messageId: message!.id }, { user: NAMELESS_MEMBER });
      expect(unseen.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

      const missing = await execute(query, { messageId: EMPTY_UUID });
      expect(missing.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    }
    expect(await storedMessage(message!.id)).toEqual(stored);

    // the same member, writing for that business, can
    const edited = await execute(brief.edit, { messageId: message!.id }, forB);
    expect(edited.errors).toBeUndefined();
    expect(await storedMessage(message!.id)).toMatchObject({ content: 'Rewritten' });
  });
});

const START_WITH_MESSAGES = /* GraphQL */ `
  mutation StartWithMessages($input: StartDiscussionInput!) {
    startDiscussion(input: $input) {
      id
      messages {
        id
        content
      }
    }
  }
`;

const DISCUSSION_MEMBERS = /* GraphQL */ `
  query DiscussionMembers($businessId: UUID!) {
    discussionMembers(businessId: $businessId) {
      userId
      name
      isFormerMember
    }
  }
`;

type StartedWithMessages = {
  startDiscussion: { id: string; messages: Array<{ id: string; content: string | null }> };
};

async function startWithMessages(
  item: Record<string, string>,
  content: string,
  options?: Options,
) {
  return execute<StartedWithMessages>(
    START_WITH_MESSAGES,
    { input: { item, kind: 'ISSUE', content } },
    options,
  );
}

async function membersOf(businessId: string, options?: Options) {
  return execute<{ discussionMembers: Person[] }>(DISCUSSION_MEMBERS, { businessId }, options);
}

function expectRefusedMention(result: GraphQLResponse<unknown>, userId: string) {
  expect(result.data).toBeNull();
  expect(result.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  expect(result.errors?.[0]?.message).toContain('can be mentioned');
  expect(result.errors?.[0]?.message).toContain(userId);
}

describe('mentions (C4, M1)', () => {
  it("rewrites each mention to the member's current name, and stores whom it mentions once", async () => {
    const started = ok(
      await startWithMessages(
        { chargeId: CHARGE },
        `@[Whoever](user:${MEMBER.toUpperCase()}) and @[Nobody known](user:${NAMELESS_MEMBER}), again @[M](user:${MEMBER})`,
      ),
    ).startDiscussion;
    const [first] = started.messages;
    const expected = `@[${MEMBER_EMAIL}](user:${MEMBER}) and @[Unknown member](user:${NAMELESS_MEMBER}), again @[${MEMBER_EMAIL}](user:${MEMBER})`;
    expect(first!.content).toBe(expected);
    expect(await storedMessage(first!.id)).toMatchObject({
      content: expected,
      mentions: [MEMBER, NAMELESS_MEMBER],
    });

    const replied = await replyOk(started.id, `Over to you, @[N](user:${NAMELESS_MEMBER})`, {
      user: MEMBER,
    });
    expect(replied.messages[1]!.content).toBe(
      `Over to you, @[Unknown member](user:${NAMELESS_MEMBER})`,
    );
    const [, answer] = await messagesOf(started.id);
    expect(await storedMessage(answer!.id)).toMatchObject({ mentions: [NAMELESS_MEMBER] });
  });

  it('leaves text that only looks like a mention as text, and mentions nobody', async () => {
    const text = `Ask @Dana or [Dana](user:${STRANGER}), or write to dana@example.com`;
    const [first] = ok(await startWithMessages({ chargeId: CHARGE }, text)).startDiscussion
      .messages;
    expect(await storedMessage(first!.id)).toMatchObject({ content: text, mentions: [] });
  });

  it('refuses anyone who is not an owner or accountant of the business, and writes nothing (C4, B1)', async () => {
    const issue = await startOk({ chargeId: CHARGE }, 'ISSUE', 'Who should look at this?');

    for (const [who, userId] of [
      ['Stranger', STRANGER],
      ['Employee', EMPLOYEE],
      ['Member of B', MEMBER_OF_B],
    ] as const) {
      const content = `@[Dana](user:${NAMELESS_MEMBER}) and @[${who}](user:${userId})`;
      const started = await startWithMessages({ chargeId: OTHER_CHARGE }, content);
      expectRefusedMention(started, userId);
      expect(started.errors?.[0]?.message).toContain(`@${who}`);
      expect(started.errors?.[0]?.message).not.toContain(NAMELESS_MEMBER);
      expectRefusedMention(await reply(issue.id, content), userId);
    }
    expect(await storedDiscussionCount('charge_id', [OTHER_CHARGE])).toBe(0);
    expect(await storedMessageCount(issue.id)).toBe(1);

    // a member of B is mentioned in B's discussions
    const onB = ok(
      await startWithMessages({ chargeId: CHARGE_OF_B }, `@[B](user:${MEMBER_OF_B})`, {
        headers: { [BUSINESS_SCOPE_HEADER]: OWNER_B },
      }),
    ).startDiscussion;
    expect(await storedMessage(onB.messages[0]!.id)).toMatchObject({
      content: `@[Unknown member](user:${MEMBER_OF_B})`,
      mentions: [MEMBER_OF_B],
    });
  });

  it('refuses a former member, whose earlier mentions stay as written (spec §8 item 5)', async () => {
    await addFormerMemberToA();
    const formerMember: Person = {
      userId: FORMER_MEMBER,
      name: FORMER_MEMBER_EMAIL,
      isFormerMember: false,
    };
    expect(ok(await membersOf(OWNER_A)).discussionMembers).toContainEqual(formerMember);
    const [mentioned] = ok(
      await startWithMessages({ chargeId: CHARGE }, `@[F](user:${FORMER_MEMBER}), please check`),
    ).startDiscussion.messages;
    const stored = await storedMessage(mentioned!.id);
    expect(stored).toMatchObject({
      content: `@[${FORMER_MEMBER_EMAIL}](user:${FORMER_MEMBER}), please check`,
      mentions: [FORMER_MEMBER],
    });

    await removeFormerMemberFromA();

    const members = ok(await membersOf(OWNER_A)).discussionMembers;
    expect(members.map(member => member.userId)).not.toContain(FORMER_MEMBER);
    expectRefusedMention(
      await startWithMessages({ chargeId: CHARGE }, `@[${FORMER_MEMBER_EMAIL}](user:${FORMER_MEMBER})`),
      FORMER_MEMBER,
    );
    expect(await storedMessage(mentioned!.id)).toEqual(stored);
  });

  it('changes the mentions with the text on an edit, and makes no edit of a name alone', async () => {
    const [message] = ok(
      await startWithMessages({ chargeId: CHARGE }, `@[N](user:${NAMELESS_MEMBER}), is this right?`),
    ).startDiscussion.messages;

    const edited = ok(
      await editMessage(message!.id, `@[Me](user:${MEMBER}), is this right?`),
    ).editDiscussionMessage;
    expect(edited.messages[0]!.content).toBe(`@[${MEMBER_EMAIL}](user:${MEMBER}), is this right?`);
    const afterEdit = await storedMessage(message!.id);
    expect(afterEdit).toMatchObject({ mentions: [MEMBER] });
    expect(afterEdit!.edited_at).not.toBeNull();

    // the same text once the name is rewritten: nothing changes, not even when it was edited
    ok(await editMessage(message!.id, `@[Someone else](user:${MEMBER}), is this right?`));
    expect(await storedMessage(message!.id)).toEqual(afterEdit);

    // an edit refused for its mention changes nothing either
    expectRefusedMention(
      await editMessage(message!.id, `@[S](user:${STRANGER}), is this right?`),
      STRANGER,
    );
    expect(await storedMessage(message!.id)).toEqual(afterEdit);

    ok(await editMessage(message!.id, 'Is this right?'));
    expect(await storedMessage(message!.id)).toMatchObject({
      content: 'Is this right?',
      mentions: [],
    });
  });

  it('applies the 10,000-character limit to the text with the names written in', async () => {
    const token = `@[M](user:${MEMBER})`;
    const content = 'x'.repeat(10_000 - token.length - 1) + ' ' + token;
    const refused = await startWithMessages({ chargeId: CHARGE }, content);
    expect(refused.data).toBeNull();
    expect(refused.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(refused.errors?.[0]?.message).toContain('The limit is 10000');
    expect(await storedDiscussionCount('charge_id', [CHARGE])).toBe(0);
  });
});

describe('discussionMembers: whom a message can mention (C4, B1)', () => {
  it("lists a business's owners and accountants by their current name, and not its employees", async () => {
    const members = ok(await membersOf(OWNER_A)).discussionMembers;
    // the seeded admin business is shared with other suites, which may add their own members
    expect(members).toContainEqual(member);
    expect(members).toContainEqual(namelessMember);
    const ids = members.map(person => person.userId);
    expect(ids).not.toContain(EMPLOYEE);
    expect(ids).not.toContain(MEMBER_OF_B);
    const names = members.map(person => person.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));

    // B's members, for a member of both businesses
    const ofB = ok(await membersOf(OWNER_B)).discussionMembers;
    expect(ofB).toEqual(
      [MEMBER, MEMBER_OF_B]
        .sort()
        .map(userId => ({ userId, name: 'Unknown member', isFormerMember: false })),
    );
  });

  it('refuses a business outside the caller\'s scope, and one the caller is no member of', async () => {
    for (const [businessId, options] of [
      // a member of A only
      [OWNER_B, { user: NAMELESS_MEMBER }],
      // a member of both, whose request reads A only
      [OWNER_B, { headers: { [BUSINESS_SCOPE_HEADER]: OWNER_A } }],
      // no business at all
      [STRANGER, {}],
    ] as const) {
      const refused = await membersOf(businessId, options);
      expect(refused.data).toBeNull();
      expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    }
  });
});
