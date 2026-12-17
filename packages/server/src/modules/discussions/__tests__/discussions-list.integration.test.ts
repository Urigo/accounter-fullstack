import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { copyAdminContext } from '../../../__tests__/helpers/admin-context-builder.js';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { qualifyTable } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import {
  BUSINESS_SCOPE_HEADER,
  parseBusinessScopeHeader,
} from '../../../plugins/business-scope-header.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';

/**
 * Listing and searching discussions (`Query.discussions`), end to end through the real application
 * and a real database: the Discussions page's open issues, "mentions me" and search (spec V4, M1,
 * S2), what an assistant may find (A1) and which businesses a list reaches (B1).
 *
 * The suite has businesses of its own: it lists every discussion of a business, so no other suite
 * may write discussions there meanwhile. The discussions are inserted with SQL, each message at a
 * fixed time, so the order is known: writing them through the API is covered by
 * `discussions.integration.test.ts`. The last test writes through the API, and runs last.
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
                throw new Error(`${String(key)} is stubbed in the discussions list test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business `db.seedAdmin()` creates; its admin context is the template for the suite's own */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
/** The member's primary business */
const BUSINESS_A = makeUUID('business', 'discussions-list-a');
/** A second business of the member, as an accountant */
const BUSINESS_B = makeUUID('business', 'discussions-list-b');
/** A business the member is not in */
const BUSINESS_C = makeUUID('business', 'discussions-list-c');
/** A business the member is in as an employee, who is no member of its discussions */
const BUSINESS_D = makeUUID('business', 'discussions-list-d');
const BUSINESSES = [BUSINESS_A, BUSINESS_B, BUSINESS_C, BUSINESS_D];

/** Owner of A (primary), accountant of B, employee of D */
const MEMBER = makeUUID('user', 'discussions-list-member');
/** Accountant of A only */
const OTHER_MEMBER = makeUUID('user', 'discussions-list-other-member');
/** Owner of C only */
const MEMBER_OF_C = makeUUID('user', 'discussions-list-member-of-c');
const USERS = [MEMBER, OTHER_MEMBER, MEMBER_OF_C];

const ACCOUNT_A = makeUUID('financial-account', 'discussions-list-account-a');

/** A charge of A with a document and a transaction */
const CHARGE_A1 = makeUUID('charge', 'discussions-list-a1');
const DOCUMENT_A1 = makeUUID('document', 'discussions-list-document-a1');
const TRANSACTION_A1 = makeUUID('transaction', 'discussions-list-transaction-a1');
const CHARGE_A2 = makeUUID('charge', 'discussions-list-a2');
/** A charge of A that holds nothing: it is kept for its discussion */
const EMPTY_CHARGE = makeUUID('charge', 'discussions-list-empty');
/** A document of A in no charge */
const UNCHARGED_DOCUMENT = makeUUID('document', 'discussions-list-uncharged');
const CHARGE_B = makeUUID('charge', 'discussions-list-b');
const CHARGE_C = makeUUID('charge', 'discussions-list-c');
const CHARGE_D = makeUUID('charge', 'discussions-list-d');

/** The discussions, by name; their ids are known once seeded */
const ids: Record<string, string> = {};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type RequestOptions = { user?: string; scope?: string[]; headers?: Record<string, string> };

const VIA_ASSISTANT = { 'x-agent-client': 'accounter-mcp/test' };

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  { user = MEMBER, scope, headers = {} }: RequestOptions = {},
): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-test-user': user,
      ...(scope ? { [BUSINESS_SCOPE_HEADER]: scope.join(',') } : {}),
      ...headers,
    },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function executeOk<T>(
  query: string,
  variables: Record<string, unknown> = {},
  options: RequestOptions = {},
): Promise<T> {
  const result = await execute<T>(query, variables, options);
  expect(result.errors).toBeUndefined();
  return result.data!;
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

async function insertCharge(client: PoolClient, id: string, ownerId: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
    [id, ownerId, 'discussions list integration test'],
  );
}

async function insertDocument(
  client: PoolClient,
  id: string,
  chargeId: string | null,
  ownerId: string,
) {
  await client.query(
    `INSERT INTO ${qualifyTable('documents')}
       (id, charge_id, owner_id, type, serial_number, date, total_amount, currency_code)
     VALUES ($1, $2, $3, 'INVOICE', $4, '2026-05-01', 100, 'ILS')`,
    [id, chargeId, ownerId, `dl-${id.slice(0, 8)}`],
  );
}

async function insertTransaction(client: PoolClient, id: string, chargeId: string) {
  // A raw row with only an etherscan id starts none of the bank or card handlers.
  const {
    rows: [raw],
  } = await client.query<{ id: string }>(
    `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id) VALUES ($1) RETURNING id`,
    [id],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('transactions')} (
       id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
       currency, event_date, debit_date, amount, current_balance, is_fee, currency_rate, owner_id
     )
     VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', '2026-05-01', '2026-05-01', -100, 0, false, 1, $7)`,
    [id, ACCOUNT_A, chargeId, raw!.id, `dl-${id.slice(0, 8)}`, id, BUSINESS_A],
  );
}

type Item = { chargeId: string } | { documentId: string } | { transactionId: string };
type State = 'note' | 'open' | 'resolved';
type Message = {
  text: string;
  /** The day of May 2026 it was written on */
  day: number;
  mentions?: string[];
  byAssistant?: boolean;
};

const mention = (userId: string) => `@[Member](user:${userId})`;
const onDay = (day: number) => new Date(Date.UTC(2026, 4, day, 9));

/** A discussion on one item, in the given state, started on its first message's day */
async function insertDiscussion(
  client: PoolClient,
  name: string,
  ownerId: string,
  item: Item,
  state: State,
  messages: Message[],
) {
  const {
    rows: [discussion],
  } = await client.query<{ id: string }>(
    `INSERT INTO ${qualifyTable('discussions')}
       (owner_id, charge_id, document_id, transaction_id, kind, started_by, resolved_at,
        resolved_by, resolved_by_name, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      ownerId,
      'chargeId' in item ? item.chargeId : null,
      'documentId' in item ? item.documentId : null,
      'transactionId' in item ? item.transactionId : null,
      state === 'note' ? 'note' : 'issue',
      MEMBER,
      state === 'resolved' ? onDay(28) : null,
      state === 'resolved' ? MEMBER : null,
      state === 'resolved' ? 'Test member' : null,
      onDay(messages[0]!.day),
    ],
  );
  for (const { text, day, mentions = [], byAssistant = false } of messages) {
    await client.query(
      `INSERT INTO ${qualifyTable('discussion_messages')}
         (owner_id, discussion_id, author_id, author_name, agent_client, content, mentions,
          created_at)
       VALUES ($1, $2, $3, 'Test member', $4, $5, $6, $7)`,
      [
        ownerId,
        discussion!.id,
        MEMBER,
        byAssistant ? 'accounter-mcp/test' : null,
        [...mentions.map(mention), text].join(' '),
        mentions,
        onDay(day),
      ],
    );
  }
  ids[name] = discussion!.id;
}

/** Deletes everything the suite's businesses hold; safe to run when nothing exists */
async function removeBusinesses() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('discussions')} WHERE owner_id = ANY($1)`, [
      BUSINESSES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('documents')} WHERE owner_id = ANY($1)`, [
      BUSINESSES,
    ]);
    const { rows } = await client.query<{ source_id: string }>(
      `DELETE FROM ${qualifyTable('transactions')} WHERE owner_id = ANY($1) RETURNING source_id`,
      [BUSINESSES],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [
      rows.map(row => row.source_id),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = ANY($1)`, [
      BUSINESSES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE id = $1`, [
      ACCOUNT_A,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      USERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      BUSINESSES,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [BUSINESSES],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      BUSINESSES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      BUSINESSES,
    ]);
  });
}

/**
 * Seven discussions in A and B, the member's businesses, listed in this order (open issues
 * first, then by their latest message, newest first):
 *
 * | name          | on                       | state    | latest message | mentions     |
 * | ------------- | ------------------------ | -------- | -------------- | ------------ |
 * | inB           | a charge of B            | open     | May 8          | member       |
 * | onCharge      | charge A1                | open     | May 5 (reply)  |              |
 * | byAssistant   | charge A2                | open     | May 4 (reply)  |              |
 * | uncharged     | a document in no charge  | open     | May 3          | member       |
 * | onTransaction | the transaction of A1    | resolved | May 7          | member       |
 * | onDocument    | the document of A1       | note     | May 6          | other member |
 * | keptEmpty     | a charge with no items   | note     | May 2          |              |
 *
 * And one open issue each in C (the member is not in it) and D (the member is an employee there,
 * no member of its discussions), both mentioning the member and both about a laptop.
 */
async function seedDiscussions() {
  await withSuperuserClient(async client => {
    for (const [id, ownerId] of [
      [CHARGE_A1, BUSINESS_A],
      [CHARGE_A2, BUSINESS_A],
      [EMPTY_CHARGE, BUSINESS_A],
      [CHARGE_B, BUSINESS_B],
      [CHARGE_C, BUSINESS_C],
      [CHARGE_D, BUSINESS_D],
    ] as const) {
      await insertCharge(client, id, ownerId);
    }
    await insertDocument(client, DOCUMENT_A1, CHARGE_A1, BUSINESS_A);
    await insertDocument(client, UNCHARGED_DOCUMENT, null, BUSINESS_A);
    await insertTransaction(client, TRANSACTION_A1, CHARGE_A1);

    const a = BUSINESS_A;
    await insertDiscussion(client, 'onCharge', a, { chargeId: CHARGE_A1 }, 'open', [
      { text: 'Where is the receipt for the laptop?', day: 1 },
      { text: 'The supplier will send it next week', day: 5 },
    ]);
    await insertDiscussion(client, 'onDocument', a, { documentId: DOCUMENT_A1 }, 'note', [
      { text: 'Paid 50% now and the rest later', day: 6, mentions: [OTHER_MEMBER] },
    ]);
    await insertDiscussion(
      client,
      'onTransaction',
      a,
      { transactionId: TRANSACTION_A1 },
      'resolved',
      [{ text: 'please confirm the bank fee', day: 7, mentions: [MEMBER] }],
    );
    await insertDiscussion(client, 'uncharged', a, { documentId: UNCHARGED_DOCUMENT }, 'open', [
      { text: 'Which charge does this invoice belong to?', day: 3, mentions: [MEMBER] },
    ]);
    await insertDiscussion(client, 'keptEmpty', a, { chargeId: EMPTY_CHARGE }, 'note', [
      { text: 'Its documents moved to another charge', day: 2 },
    ]);
    await insertDiscussion(client, 'byAssistant', a, { chargeId: CHARGE_A2 }, 'open', [
      { text: 'Is the pelican invoice a duplicate?', day: 1, byAssistant: true },
      { text: 'Answered by a person', day: 4 },
    ]);
    await insertDiscussion(client, 'inB', BUSINESS_B, { chargeId: CHARGE_B }, 'open', [
      { text: 'A laptop question in the second business', day: 8, mentions: [MEMBER] },
    ]);
    await insertDiscussion(client, 'inC', BUSINESS_C, { chargeId: CHARGE_C }, 'open', [
      { text: 'A laptop question in a business of someone else', day: 9, mentions: [MEMBER] },
    ]);
    await insertDiscussion(client, 'inD', BUSINESS_D, { chargeId: CHARGE_D }, 'open', [
      { text: 'A laptop question where the member is an employee', day: 9, mentions: [MEMBER] },
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeBusinesses();

  await withSuperuserClient(async client => {
    for (const [index, id] of BUSINESSES.entries()) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', NULL)`,
        [id, `Discussions list business ${index + 1}`],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
        [id],
      );
      await client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
        [id],
      );
      await copyAdminContext(client, SEEDED_ADMIN_ID, id);
    }
    // The most recently updated membership is the primary one: A for the member.
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id, updated_at)
       VALUES ($1, $2, 'business_owner', now()),
              ($1, $3, 'accountant', now() - interval '1 day'),
              ($1, $7, 'employee', now() - interval '2 days'),
              ($4, $2, 'accountant', now()),
              ($5, $6, 'business_owner', now())`,
      [MEMBER, BUSINESS_A, BUSINESS_B, OTHER_MEMBER, MEMBER_OF_C, BUSINESS_C, BUSINESS_D],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner_id)
       VALUES ($1, 'discussions-list', 'BANK_ACCOUNT', $2)`,
      [ACCOUNT_A, BUSINESS_A],
    );
  });
  await seedDiscussions();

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

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeBusinesses();
});

const LIST_DISCUSSIONS = /* GraphQL */ `
  query ListDiscussions($filter: DiscussionFilter!, $first: Int, $after: String) {
    discussions(filter: $filter, first: $first, after: $after) {
      totalCount
      pageInfo {
        hasNextPage
        hasPreviousPage
        startCursor
        endCursor
      }
      edges {
        cursor
        node {
          id
          isOpen
          charge {
            id
          }
        }
      }
    }
  }
`;

type Listing = {
  totalCount: number;
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
  edges: Array<{
    cursor: string;
    node: { id: string; isOpen: boolean; charge: { id: string } | null };
  }>;
};

async function list(
  filter: Record<string, unknown> = {},
  options: RequestOptions = {},
  paging: { first?: number; after?: string } = {},
): Promise<Listing> {
  return (
    await executeOk<{ discussions: Listing }>(LIST_DISCUSSIONS, { filter, ...paging }, options)
  ).discussions;
}

/** The names of the discussions listed, in order */
async function listed(
  filter: Record<string, unknown> = {},
  options: RequestOptions = {},
): Promise<string[]> {
  const { totalCount, edges } = await list(filter, options);
  expect(totalCount).toBe(edges.length);
  const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));
  return edges.map(edge => names[edge.node.id] ?? edge.node.id);
}

const ALL_IN_ORDER = [
  'inB',
  'onCharge',
  'byAssistant',
  'uncharged',
  'onTransaction',
  'onDocument',
  'keptEmpty',
];

describe('Query.discussions', () => {
  it("lists every discussion of the caller's businesses, open issues first, then the latest message first (V4, S2)", async () => {
    expect(await listed()).toEqual(ALL_IN_ORDER);
  });

  it('lists only open issues with openOnly', async () => {
    expect(await listed({ openOnly: true })).toEqual([
      'inB',
      'onCharge',
      'byAssistant',
      'uncharged',
    ]);
    expect(await listed({ openOnly: false })).toEqual(ALL_IN_ORDER);
  });

  it('lists every discussion that mentions the caller, open issues first, with mentionsMe (M1)', async () => {
    expect(await listed({ mentionsMe: true })).toEqual(['inB', 'uncharged', 'onTransaction']);
    expect(await listed({ mentionsMe: true }, { user: OTHER_MEMBER })).toEqual(['onDocument']);
  });

  it('finds a word in a reply, in any case, with text (S2)', async () => {
    expect(await listed({ text: 'supplier' })).toEqual(['onCharge']);
    expect(await listed({ text: 'SUPPLIER WILL' })).toEqual(['onCharge']);
    expect(await listed({ text: 'laptop' })).toEqual(['inB', 'onCharge']);
  });

  it('matches the text as written: % and _ are not wildcards', async () => {
    expect(await listed({ text: '50%' })).toEqual(['onDocument']);
    expect(await listed({ text: '%' })).toEqual(['onDocument']);
    expect(await listed({ text: 'b_nk' })).toEqual([]);
  });

  it('treats empty text as no search', async () => {
    expect(await listed({ text: '   ' })).toEqual(ALL_IN_ORDER);
  });

  it('combines the filters', async () => {
    expect(await listed({ openOnly: true, mentionsMe: true })).toEqual(['inB', 'uncharged']);
    expect(await listed({ openOnly: true, text: 'laptop' })).toEqual(['inB', 'onCharge']);
    expect(await listed({ mentionsMe: true, text: 'fee' })).toEqual(['onTransaction']);
    expect(await listed({ openOnly: true, mentionsMe: true, text: 'fee' })).toEqual([]);
    expect(await listed({ openOnly: true, mentionsMe: true, text: 'invoice' })).toEqual([
      'uncharged',
    ]);
  });

  it("never lists another business's discussions (B1)", async () => {
    // C is not the member's, and in D they are an employee: neither is listed, searched or mentioned
    const everything = await listed({ text: 'laptop' });
    expect(everything).not.toContain('inC');
    expect(everything).not.toContain('inD');
    expect(await listed({ mentionsMe: true })).not.toContain('inD');
    expect(await listed({}, { user: MEMBER_OF_C })).toEqual(['inC']);
    expect(await listed({ text: 'second business' }, { user: OTHER_MEMBER })).toEqual([]);
  });

  it('follows the businesses the request reads', async () => {
    expect(await listed({}, { scope: [BUSINESS_B] })).toEqual(['inB']);
    expect(await listed({ mentionsMe: true }, { scope: [BUSINESS_A] })).toEqual([
      'uncharged',
      'onTransaction',
    ]);
  });

  it("does not find an assistant's text for an assistant, and finds people's text (A1)", async () => {
    expect(await listed({ text: 'pelican' })).toEqual(['byAssistant']);
    expect(await listed({ text: 'pelican' }, { headers: VIA_ASSISTANT })).toEqual([]);
    expect(await listed({ text: 'answered by a person' }, { headers: VIA_ASSISTANT })).toEqual([
      'byAssistant',
    ]);
    // the discussion itself is listed for the assistant, without the text it may not read
    expect(await listed({}, { headers: VIA_ASSISTANT })).toEqual(ALL_IN_ORDER);
  });

  it('gives the charge each discussion shows on, for any item it is on', async () => {
    const { edges } = await list();
    const chargeOf = Object.fromEntries(
      edges.map(edge => [edge.node.id, edge.node.charge?.id ?? null]),
    );
    expect(chargeOf[ids.onCharge!]).toBe(CHARGE_A1);
    expect(chargeOf[ids.onDocument!]).toBe(CHARGE_A1);
    expect(chargeOf[ids.onTransaction!]).toBe(CHARGE_A1);
    expect(chargeOf[ids.keptEmpty!]).toBe(EMPTY_CHARGE);
    expect(chargeOf[ids.uncharged!]).toBeNull();
    expect(chargeOf[ids.inB!]).toBe(CHARGE_B);
  });

  it('pages with first and after', async () => {
    const first = await list({}, {}, { first: 3 });
    expect(first.totalCount).toBe(7);
    expect(first.edges.map(edge => edge.node.id)).toEqual(
      ALL_IN_ORDER.slice(0, 3).map(name => ids[name]),
    );
    expect(first.pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: false });
    expect(first.pageInfo.endCursor).toBe(first.edges[2]!.cursor);

    const rest = await list({}, {}, { first: 10, after: first.pageInfo.endCursor! });
    expect(rest.totalCount).toBe(7);
    expect(rest.edges.map(edge => edge.node.id)).toEqual(
      ALL_IN_ORDER.slice(3).map(name => ids[name]),
    );
    expect(rest.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: true });

    const past = await list({}, {}, { first: 10, after: rest.pageInfo.endCursor! });
    expect(past).toMatchObject({ totalCount: 7, edges: [] });
    expect(past.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: true });
  });

  it('counts without listing with first: 0', async () => {
    const counted = await list({ openOnly: true }, {}, { first: 0 });
    expect(counted).toMatchObject({ totalCount: 4, edges: [] });
    expect(counted.pageInfo.hasNextPage).toBe(false);
  });

  it('refuses a page size out of range and a cursor it did not give', async () => {
    const tooMany = await execute(LIST_DISCUSSIONS, { filter: {}, first: 201 });
    expect(tooMany.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    const badCursor = await execute(LIST_DISCUSSIONS, { filter: {}, after: 'not-a-cursor' });
    expect(badCursor.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  // Writes through the API, so it runs last: the reply moves the discussion up.
  it('finds a reply written through the API, and never its text once removed (S2, E2)', async () => {
    const reply = await executeOk<{
      replyToDiscussion: { messages: Array<{ id: string; content: string | null }> };
    }>(
      /* GraphQL */ `
        mutation Reply($input: ReplyToDiscussionInput!) {
          replyToDiscussion(input: $input) {
            messages {
              id
              content
            }
          }
        }
      `,
      { input: { discussionId: ids.keptEmpty, content: 'The zebra crossing invoice' } },
    );
    const written = reply.replyToDiscussion.messages.at(-1)!;
    expect(written.content).toBe('The zebra crossing invoice');
    expect(await listed({ text: 'zebra' })).toEqual(['keptEmpty']);

    await executeOk(
      /* GraphQL */ `
        mutation Remove($messageId: UUID!) {
          removeDiscussionMessage(messageId: $messageId) {
            id
          }
        }
      `,
      { messageId: written.id },
    );
    expect(await listed({ text: 'zebra' })).toEqual([]);
    // the discussion and its other message are still there
    expect(await listed({ text: 'moved to another charge' })).toEqual(['keptEmpty']);
  });
});
