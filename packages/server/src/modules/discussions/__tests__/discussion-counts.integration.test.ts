import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { DiscussionsProvider } from '../providers/discussions.provider.js';

/**
 * The counts behind the markers and the header, and the "has open issues" charges filter, end to
 * end through the real application and a real database (spec V1–V4, S1, M2).
 *
 * The suite has businesses of its own: it counts every open issue of a business, so no other
 * suite may write discussions there meanwhile. The discussions are inserted with SQL: writing
 * them through the API is covered by `discussions.integration.test.ts`.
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
                throw new Error(`${String(key)} is stubbed in the discussion counts test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business `db.seedAdmin()` creates; its admin context is the template for the suite's own */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
/** The member's primary business */
const BUSINESS_A = makeUUID('business', 'discussion-counts-a');
/** A second business of the member */
const BUSINESS_B = makeUUID('business', 'discussion-counts-b');
/** A business the member is not in */
const BUSINESS_C = makeUUID('business', 'discussion-counts-c');
const BUSINESSES = [BUSINESS_A, BUSINESS_B, BUSINESS_C];

/** Owner of A (primary) and accountant of B */
const MEMBER = makeUUID('user', 'discussion-counts-member');
/** Accountant of A only */
const OTHER_MEMBER = makeUUID('user', 'discussion-counts-other-member');
/** Owner of C only */
const MEMBER_OF_C = makeUUID('user', 'discussion-counts-member-of-c');
const USERS = [MEMBER, OTHER_MEMBER, MEMBER_OF_C];

const ACCOUNT_A = makeUUID('financial-account', 'discussion-counts-account-a');

/**
 * Charges of A, each placed on a day by its earliest document, or else its earliest transaction.
 * The summary charge holds a document and a transaction with discussions on each.
 */
/** 2026-04-10 */
const SUMMARY_CHARGE = makeUUID('charge', 'discussion-counts-summary');
/** 2026-01-15 */
const ISSUE_ON_CHARGE = makeUUID('charge', 'discussion-counts-issue-on-charge');
/** 2026-02-10 */
const ISSUE_ON_DOCUMENT = makeUUID('charge', 'discussion-counts-issue-on-document');
/** 2026-03-05 */
const ISSUE_ON_TRANSACTION = makeUUID('charge', 'discussion-counts-issue-on-transaction');
/** 2026-01-20 */
const NOTES_AND_RESOLVED = makeUUID('charge', 'discussion-counts-notes-and-resolved');
/** 2026-01-25 */
const NO_DISCUSSIONS = makeUUID('charge', 'discussion-counts-no-discussions');
/** Charges of B and C, with an open issue each */
const CHARGE_OF_B = makeUUID('charge', 'discussion-counts-charge-of-b');
const CHARGE_OF_C = makeUUID('charge', 'discussion-counts-charge-of-c');

const SUMMARY_DOCUMENT = makeUUID('document', 'discussion-counts-summary-document');
/** A second document of the summary charge, with no discussions */
const QUIET_DOCUMENT = makeUUID('document', 'discussion-counts-quiet-document');
const SUMMARY_TRANSACTION = makeUUID('transaction', 'discussion-counts-summary-transaction');
const DOCUMENT_WITH_ISSUE = makeUUID('document', 'discussion-counts-document-with-issue');
const TRANSACTION_WITH_ISSUE = makeUUID('transaction', 'discussion-counts-transaction-with-issue');
/** A document in no charge, with an open issue: counted for the business, on no charge */
const UNCHARGED_DOCUMENT = makeUUID('document', 'discussion-counts-uncharged-document');

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type Summary = { total: number; open: number };
type RequestOptions = { user?: string; scope?: string[] };

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  { user = MEMBER, scope }: RequestOptions = {},
): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-test-user': user,
      ...(scope ? { [BUSINESS_SCOPE_HEADER]: scope.join(',') } : {}),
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
    [id, ownerId, 'discussion counts integration test'],
  );
}

/** An invoice of `ownerId` dated `date`, which places its charge on that day */
async function insertDocument(
  client: PoolClient,
  id: string,
  chargeId: string | null,
  ownerId: string,
  date: string,
) {
  await client.query(
    `INSERT INTO ${qualifyTable('documents')}
       (id, charge_id, owner_id, type, serial_number, date, total_amount, currency_code)
     VALUES ($1, $2, $3, 'INVOICE', $4, $5, 100, 'ILS')`,
    [id, chargeId, ownerId, `dc-${id.slice(0, 8)}`, date],
  );
}

/** A bank transaction of A on `date`, which places a charge with no documents on that day */
async function insertTransaction(client: PoolClient, id: string, chargeId: string, date: string) {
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
     VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', $7, $7, -100, 0, false, 1, $8)`,
    [id, ACCOUNT_A, chargeId, raw!.id, `dc-${id.slice(0, 8)}`, id, date, BUSINESS_A],
  );
}

type Item = { chargeId: string } | { documentId: string } | { transactionId: string };
type State = 'note' | 'open' | 'resolved';
type Message = { mentions?: string[]; removed?: boolean };

const mention = (userId: string) => `@[Member](user:${userId})`;

/** A discussion on one item, in the given state, with one message per entry of `messages` */
async function insertDiscussion(
  client: PoolClient,
  ownerId: string,
  item: Item,
  state: State,
  messages: Message[] = [{}],
): Promise<string> {
  const {
    rows: [discussion],
  } = await client.query<{ id: string }>(
    `INSERT INTO ${qualifyTable('discussions')}
       (owner_id, charge_id, document_id, transaction_id, kind, started_by, resolved_at,
        resolved_by, resolved_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      ownerId,
      'chargeId' in item ? item.chargeId : null,
      'documentId' in item ? item.documentId : null,
      'transactionId' in item ? item.transactionId : null,
      state === 'note' ? 'note' : 'issue',
      MEMBER,
      state === 'resolved' ? new Date() : null,
      state === 'resolved' ? MEMBER : null,
      state === 'resolved' ? 'Test member' : null,
    ],
  );
  for (const { mentions = [], removed = false } of messages) {
    await client.query(
      `INSERT INTO ${qualifyTable('discussion_messages')}
         (owner_id, discussion_id, author_id, author_name, content, mentions, removed_at)
       VALUES ($1, $2, $3, 'Test member', $4, $5, $6)`,
      [
        ownerId,
        discussion!.id,
        MEMBER,
        removed ? null : `${mentions.map(mention).join(' ')} please check`.trim(),
        removed ? [] : mentions,
        removed ? new Date() : null,
      ],
    );
  }
  return discussion!.id;
}

/** Deletes everything the suite's businesses hold; safe to run when nothing exists */
async function removeBusinessRows(client: PoolClient) {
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
}

async function removeBusinesses() {
  await withSuperuserClient(async client => {
    await removeBusinessRows(client);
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
 * Open issues: three on the summary charge (its own, its document's, its transaction's), one on
 * each of three other charges of A, and one on a document in no charge: 7 in A. One in B, one in
 * C. The member is mentioned in two open issues of A, one of B and one of C (where they are not a
 * member), and in a note, a resolved issue and a removed message, none of which count.
 */
async function seedDiscussions() {
  await withSuperuserClient(async client => {
    for (const [id, ownerId] of [
      [SUMMARY_CHARGE, BUSINESS_A],
      [ISSUE_ON_CHARGE, BUSINESS_A],
      [ISSUE_ON_DOCUMENT, BUSINESS_A],
      [ISSUE_ON_TRANSACTION, BUSINESS_A],
      [NOTES_AND_RESOLVED, BUSINESS_A],
      [NO_DISCUSSIONS, BUSINESS_A],
      [CHARGE_OF_B, BUSINESS_B],
      [CHARGE_OF_C, BUSINESS_C],
    ] as const) {
      await insertCharge(client, id, ownerId);
    }
    const documents: Array<[string, string | null, string, string]> = [
      [SUMMARY_DOCUMENT, SUMMARY_CHARGE, BUSINESS_A, '2026-04-10'],
      [QUIET_DOCUMENT, SUMMARY_CHARGE, BUSINESS_A, '2026-04-10'],
      [makeUUID('document', 'discussion-counts-1'), ISSUE_ON_CHARGE, BUSINESS_A, '2026-01-15'],
      [DOCUMENT_WITH_ISSUE, ISSUE_ON_DOCUMENT, BUSINESS_A, '2026-02-10'],
      [makeUUID('document', 'discussion-counts-2'), NOTES_AND_RESOLVED, BUSINESS_A, '2026-01-20'],
      [makeUUID('document', 'discussion-counts-3'), NO_DISCUSSIONS, BUSINESS_A, '2026-01-25'],
      [UNCHARGED_DOCUMENT, null, BUSINESS_A, '2026-01-01'],
      [makeUUID('document', 'discussion-counts-4'), CHARGE_OF_B, BUSINESS_B, '2026-01-15'],
      [makeUUID('document', 'discussion-counts-5'), CHARGE_OF_C, BUSINESS_C, '2026-01-15'],
    ];
    for (const [id, chargeId, ownerId, date] of documents) {
      await insertDocument(client, id, chargeId, ownerId, date);
    }
    await insertTransaction(client, SUMMARY_TRANSACTION, SUMMARY_CHARGE, '2026-04-12');
    await insertTransaction(client, TRANSACTION_WITH_ISSUE, ISSUE_ON_TRANSACTION, '2026-03-05');

    const a = BUSINESS_A;
    // the summary charge: two discussions on each of the charge, its document and its transaction
    await insertDiscussion(client, a, { chargeId: SUMMARY_CHARGE }, 'note', [
      { mentions: [MEMBER] },
    ]);
    await insertDiscussion(client, a, { chargeId: SUMMARY_CHARGE }, 'open');
    await insertDiscussion(client, a, { documentId: SUMMARY_DOCUMENT }, 'open', [
      { mentions: [MEMBER], removed: true },
      {},
    ]);
    await insertDiscussion(client, a, { documentId: SUMMARY_DOCUMENT }, 'resolved');
    await insertDiscussion(client, a, { transactionId: SUMMARY_TRANSACTION }, 'open');
    await insertDiscussion(client, a, { transactionId: SUMMARY_TRANSACTION }, 'note');

    await insertDiscussion(client, a, { chargeId: ISSUE_ON_CHARGE }, 'open', [
      { mentions: [MEMBER, OTHER_MEMBER] },
    ]);
    await insertDiscussion(client, a, { documentId: DOCUMENT_WITH_ISSUE }, 'open', [
      { mentions: [MEMBER] },
      { mentions: [MEMBER] },
    ]);
    await insertDiscussion(client, a, { transactionId: TRANSACTION_WITH_ISSUE }, 'open', [
      { mentions: [OTHER_MEMBER] },
    ]);
    await insertDiscussion(client, a, { chargeId: NOTES_AND_RESOLVED }, 'note');
    await insertDiscussion(client, a, { chargeId: NOTES_AND_RESOLVED }, 'resolved', [
      { mentions: [MEMBER] },
    ]);
    await insertDiscussion(client, a, { documentId: UNCHARGED_DOCUMENT }, 'open');

    await insertDiscussion(client, BUSINESS_B, { chargeId: CHARGE_OF_B }, 'open', [
      { mentions: [MEMBER] },
    ]);
    await insertDiscussion(client, BUSINESS_B, { chargeId: CHARGE_OF_B }, 'resolved');
    await insertDiscussion(client, BUSINESS_C, { chargeId: CHARGE_OF_C }, 'open', [
      { mentions: [MEMBER] },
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
        [id, `Discussion counts business ${index + 1}`],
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
              ($4, $2, 'accountant', now()),
              ($5, $6, 'business_owner', now())`,
      [MEMBER, BUSINESS_A, BUSINESS_B, OTHER_MEMBER, MEMBER_OF_C, BUSINESS_C],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner_id)
       VALUES ($1, 'discussion-counts', 'BANK_ACCOUNT', $2)`,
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

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeBusinesses();
});

const CHARGE_SUMMARY = /* GraphQL */ `
  query ChargeSummary($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussionSummary {
        total
        open
      }
    }
  }
`;

async function chargeSummary(chargeId: string): Promise<Summary> {
  const data = await executeOk<{ charge: { discussionSummary: Summary } }>(CHARGE_SUMMARY, {
    chargeId,
  });
  return data.charge.discussionSummary;
}

describe('discussionSummary', () => {
  it("counts a charge's own discussions and those on its documents and transactions (V1, V2)", async () => {
    expect(await chargeSummary(SUMMARY_CHARGE)).toEqual({ total: 6, open: 3 });
    expect(await chargeSummary(ISSUE_ON_DOCUMENT)).toEqual({ total: 1, open: 1 });
    expect(await chargeSummary(ISSUE_ON_TRANSACTION)).toEqual({ total: 1, open: 1 });
  });

  it('counts notes and resolved issues in the total only, and zero for none (V3)', async () => {
    expect(await chargeSummary(NOTES_AND_RESOLVED)).toEqual({ total: 2, open: 0 });
    expect(await chargeSummary(NO_DISCUSSIONS)).toEqual({ total: 0, open: 0 });
  });

  it("counts a document's own discussions only", async () => {
    const query = /* GraphQL */ `
      query DocumentSummary($documentId: UUID!) {
        documentById(documentId: $documentId) {
          id
          discussionSummary {
            total
            open
          }
        }
      }
    `;
    const summaryOf = async (documentId: string) =>
      (await executeOk<{ documentById: { discussionSummary: Summary } }>(query, { documentId }))
        .documentById.discussionSummary;

    expect(await summaryOf(SUMMARY_DOCUMENT)).toEqual({ total: 2, open: 1 });
    expect(await summaryOf(QUIET_DOCUMENT)).toEqual({ total: 0, open: 0 });
    expect(await summaryOf(UNCHARGED_DOCUMENT)).toEqual({ total: 1, open: 1 });
  });

  it("counts a transaction's own discussions only", async () => {
    const data = await executeOk<{
      transactionsByIDs: Array<{ id: string; discussionSummary: Summary }>;
    }>(
      /* GraphQL */ `
        query TransactionSummaries($transactionIds: [UUID!]!) {
          transactionsByIDs(transactionIDs: $transactionIds) {
            id
            discussionSummary {
              total
              open
            }
          }
        }
      `,
      { transactionIds: [SUMMARY_TRANSACTION, TRANSACTION_WITH_ISSUE] },
    );
    expect(
      Object.fromEntries(data.transactionsByIDs.map(t => [t.id, t.discussionSummary])),
    ).toEqual({
      [SUMMARY_TRANSACTION]: { total: 2, open: 1 },
      [TRANSACTION_WITH_ISSUE]: { total: 1, open: 1 },
    });
  });

  it('reads the summaries of a page of charges in one batch', async () => {
    const batch = vi.spyOn(
      DiscussionsProvider.prototype as unknown as {
        batchSummariesByChargeIds: (ids: readonly string[]) => Promise<unknown>;
      },
      'batchSummariesByChargeIds',
    );

    const data = await executeOk<{
      charges: { edges: Array<{ node: { id: string; discussionSummary: Summary } }> };
    }>(
      /* GraphQL */ `
        query ChargesPage($filters: ChargeFilter) {
          charges(filters: $filters, first: 10) {
            edges {
              node {
                id
                discussionSummary {
                  total
                  open
                }
              }
            }
          }
        }
      `,
      { filters: { byOwners: [BUSINESS_A] } },
    );

    expect(data.charges.edges).toHaveLength(6);
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0]![0]).toHaveLength(6);
  });
});

const DISCUSSION_COUNTS = /* GraphQL */ `
  query DiscussionCounts {
    discussionCounts {
      openIssues
      openIssuesMentioningMe
    }
  }
`;

type Counts = { openIssues: number; openIssuesMentioningMe: number };

async function counts(options?: RequestOptions): Promise<Counts> {
  return (await executeOk<{ discussionCounts: Counts }>(DISCUSSION_COUNTS, {}, options))
    .discussionCounts;
}

describe('discussionCounts', () => {
  it("counts the open issues of the caller's businesses, and those that mention them (V4, M2)", async () => {
    // A: 7 open issues, two mentioning the member; B: 1, mentioning them. C is not theirs.
    expect(await counts()).toEqual({ openIssues: 8, openIssuesMentioningMe: 3 });
  });

  it('follows the businesses the request reads', async () => {
    expect(await counts({ scope: [BUSINESS_A] })).toEqual({
      openIssues: 7,
      openIssuesMentioningMe: 2,
    });
    expect(await counts({ scope: [BUSINESS_B] })).toEqual({
      openIssues: 1,
      openIssuesMentioningMe: 1,
    });
  });

  it('counts only the mentions of the caller', async () => {
    expect(await counts({ user: OTHER_MEMBER })).toEqual({
      openIssues: 7,
      openIssuesMentioningMe: 2,
    });
    expect(await counts({ user: MEMBER_OF_C })).toEqual({
      openIssues: 1,
      openIssuesMentioningMe: 0,
    });
  });
});

const CHARGES_WITH_OPEN_ISSUES = /* GraphQL */ `
  query ChargesWithOpenIssues($filters: ChargeFilter) {
    charges(filters: $filters, first: 50) {
      totalCount
      edges {
        node {
          id
        }
      }
    }
  }
`;

async function matching(filters: Record<string, unknown>): Promise<string[]> {
  const data = await executeOk<{
    charges: { totalCount: number; edges: Array<{ node: { id: string } }> };
  }>(CHARGES_WITH_OPEN_ISSUES, { filters: { byOwners: [BUSINESS_A], ...filters } });
  expect(data.charges.totalCount).toBe(data.charges.edges.length);
  return data.charges.edges.map(edge => edge.node.id).sort();
}

const sorted = (...ids: string[]) => [...ids].sort();

describe('ChargeFilter.withOpenIssues (S1)', () => {
  it('keeps the charges with an open issue on themselves, a document or a transaction', async () => {
    expect(await matching({ withOpenIssues: true })).toEqual(
      sorted(SUMMARY_CHARGE, ISSUE_ON_CHARGE, ISSUE_ON_DOCUMENT, ISSUE_ON_TRANSACTION),
    );
  });

  it('changes nothing when false', async () => {
    expect(await matching({ withOpenIssues: false })).toEqual(
      sorted(
        SUMMARY_CHARGE,
        ISSUE_ON_CHARGE,
        ISSUE_ON_DOCUMENT,
        ISSUE_ON_TRANSACTION,
        NOTES_AND_RESOLVED,
        NO_DISCUSSIONS,
      ),
    );
  });

  it('combines with fromDate', async () => {
    expect(await matching({ withOpenIssues: true, fromDate: '2026-02-01' })).toEqual(
      sorted(SUMMARY_CHARGE, ISSUE_ON_DOCUMENT, ISSUE_ON_TRANSACTION),
    );
  });

  it('combines with toDate', async () => {
    expect(await matching({ withOpenIssues: true, toDate: '2026-03-31' })).toEqual(
      sorted(ISSUE_ON_CHARGE, ISSUE_ON_DOCUMENT, ISSUE_ON_TRANSACTION),
    );
  });

  it('combines with a period', async () => {
    expect(await matching({ fromDate: '2026-01-01', toDate: '2026-01-31' })).toEqual(
      sorted(ISSUE_ON_CHARGE, NOTES_AND_RESOLVED, NO_DISCUSSIONS),
    );
    expect(
      await matching({ withOpenIssues: true, fromDate: '2026-01-01', toDate: '2026-01-31' }),
    ).toEqual([ISSUE_ON_CHARGE]);
    expect(
      await matching({ withOpenIssues: true, fromDate: '2026-02-01', toDate: '2026-03-31' }),
    ).toEqual(sorted(ISSUE_ON_DOCUMENT, ISSUE_ON_TRANSACTION));
  });
});
