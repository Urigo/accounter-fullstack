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
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The agent surface end to end, through the real application (`createGraphQLApp`) and a real
 * database: `@dryRun` and `@atomic` mutation operations, the `@agent` rule for requests that
 * declare an agent client, error hints, and schema search over HTTP.
 *
 * The transaction tests are the reason this is an integration test. They prove that the
 * operation-wide transaction and the resolvers share one database client: a dry run that
 * persisted, or an atomic operation that kept half its writes, would show up here and nowhere
 * else.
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
                throw new Error(`${String(key)} is stubbed in the agent surface test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'agent-surface-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'agent-surface-user');
const AGENT_HEADERS = { 'x-agent-client': 'mcp/test; client=vitest' };

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{
    message: string;
    extensions?: { code?: string; hint?: { coordinate: string; sdl: string } };
  }>;
  extensions?: {
    transaction?: { mode: string; committed: boolean; failed?: string[] };
    confirmation?: { token: string; expiresAt: string; header: string; fields: string[] };
  };
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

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

/**
 * The tags this suite's owner has, read from the table. Not through `allTags`: the test pool is a
 * superuser's, so row-level security does not apply, and that query also returns the tags other
 * test files insert for their own owners while this one runs.
 */
async function tagNames(): Promise<string[]> {
  const { rows } = await withSuperuserClient(client =>
    client.query<{ name: string }>(
      `SELECT name FROM ${qualifyTable('tags')} WHERE owner_id = $1 ORDER BY name`,
      [OWNER_ID],
    ),
  );
  return rows.map(row => row.name).sort();
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);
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

const removeTags = () =>
  withSuperuserClient(client =>
    client.query(`DELETE FROM ${qualifyTable('tags')} WHERE owner_id = $1`, [OWNER_ID]),
  );

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeOwner() {
  await removeTags();
  await withSuperuserClient(async client => {
    const { rows: rawRows } = await client.query<{ source_id: string }>(
      `DELETE FROM ${qualifyTable('transactions')} WHERE owner_id = $1 RETURNING source_id`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [
      rawRows.map(row => row.source_id),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('agent_feedback')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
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
       VALUES ($1, 'Agent surface owner', 'business', NULL) ON CONFLICT (id) DO NOTHING`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id)
       VALUES ($1, 'ISR', $1) ON CONFLICT (id) DO NOTHING`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
       ON CONFLICT DO NOTHING`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
      [USER_ID, OWNER_ID],
    );
    // Mutations resolve the write target through the owner's admin context.
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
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
      ...agentPlugins(transformedSchema, { confirmationSecret: 'agent-surface-test-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(removeTags);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwner();
  await db.close();
});

describe('@dryRun', () => {
  it('runs the mutation, returns its result and saves nothing', async () => {
    const result = await run(/* GraphQL */ `
      mutation @dryRun {
        addTag(name: "dry")
      }
    `);

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ addTag: true });
    expect(result.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
    expect(await tagNames()).toEqual([]);
  });

  it('rolls back every field of the operation', async () => {
    const result = await run(/* GraphQL */ `
      mutation @dryRun {
        first: addTag(name: "one")
        second: addTag(name: "two")
      }
    `);

    expect(result.data).toEqual({ first: true, second: true });
    expect(await tagNames()).toEqual([]);
  });

  it('reports a failure the real run would hit, and still saves nothing', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation ($parent: UUID!) @dryRun {
          ok: addTag(name: "one")
          broken: addTag(name: "orphan", parentId: $parent)
        }
      `,
      { parent: randomUUID() },
    );

    expect(result.errors?.[0]?.message).toContain('Error adding tag "orphan"');
    expect(result.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
    expect(await tagNames()).toEqual([]);
  });

  it('is refused for a mutation with effects outside the database', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation ($fields: ClientInsertInput!) @dryRun {
          insertClient(fields: $fields) {
            __typename
          }
        }
      `,
      { fields: {} },
    );

    expect(result.errors?.[0]?.extensions?.code).toBe('TRANSACTION_UNSUPPORTED');
    expect(result.errors?.[0]?.message).toContain('external: true');
    expect(result.data).toBeUndefined();
  });
});

describe('@atomic', () => {
  it('saves all fields when none fails', async () => {
    const result = await run(/* GraphQL */ `
      mutation @atomic {
        first: addTag(name: "one")
        second: addTag(name: "two")
      }
    `);

    expect(result.errors).toBeUndefined();
    expect(result.extensions?.transaction).toEqual({ mode: 'atomic', committed: true });
    expect(await tagNames()).toEqual(['one', 'two']);
  });

  it('saves nothing when a later field fails', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation ($parent: UUID!) @atomic {
          first: addTag(name: "one")
          broken: addTag(name: "orphan", parentId: $parent)
        }
      `,
      { parent: randomUUID() },
    );

    expect(result.errors?.[0]?.message).toContain('Error adding tag "orphan"');
    expect(result.extensions?.transaction).toMatchObject({ mode: 'atomic', committed: false });
    expect(result.extensions?.transaction?.failed?.[0]).toContain('Error adding tag "orphan"');
    expect(await tagNames()).toEqual([]);
  });

  it('is the difference from a plain mutation, which keeps the fields that succeeded', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation ($parent: UUID!) {
          first: addTag(name: "one")
          broken: addTag(name: "orphan", parentId: $parent)
        }
      `,
      { parent: randomUUID() },
    );

    expect(result.errors?.[0]?.message).toContain('Error adding tag "orphan"');
    expect(result.extensions?.transaction).toBeUndefined();
    expect(await tagNames()).toEqual(['one']);
  });
});

describe('requests that declare an agent client', () => {
  it('run a mutation marked @agent', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation {
          addTag(name: "by-agent")
        }
      `,
      {},
      AGENT_HEADERS,
    );

    expect(result.errors).toBeUndefined();
    expect(await tagNames()).toEqual(['by-agent']);
  });

  it('are refused a mutation that is not marked @agent, before it runs', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation ($id: UUID!) {
          setAgentFeedbackStatus(id: $id, status: DONE) {
            id
          }
        }
      `,
      { id: randomUUID() },
      AGENT_HEADERS,
    );

    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe('AGENT_FORBIDDEN');
    expect(result.errors?.[0]?.message).toContain('Mutation.setAgentFeedbackStatus');
  });

  it('are refused updateSortCode, which changes the reports of every year, and offered addSortCode', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation {
          updateSortCode(key: 931, fields: { taxTreatment: null })
        }
      `,
      {},
      AGENT_HEADERS,
    );

    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe('AGENT_FORBIDDEN');
    expect(result.errors?.[0]?.message).toContain('Mutation.updateSortCode');

    const response = await yoga.fetch(
      'http://localhost/graphql/schema?coordinate=Mutation.addSortCode&coordinate=Mutation.updateSortCode',
      { headers: { accept: 'application/json' } },
    );
    const body = (await response.json()) as { sdl: string; unknown: string[] };
    expect(body.sdl).toContain('addSortCode(');
    expect(body.unknown).toEqual(['Mutation.updateSortCode']);
  });

  it('are refused the feedback other agents sent, which an ordinary request reads', async () => {
    const LIST = /* GraphQL */ `
      query {
        agentFeedback {
          summary
        }
      }
    `;
    const sent = await run(
      /* GraphQL */ `
        mutation {
          submitAgentFeedback(input: { kind: IDEA, summary: "text an agent wrote" }) {
            id
          }
        }
      `,
      {},
      AGENT_HEADERS,
    );
    expect(sent.errors).toBeUndefined();

    // What one agent wrote would reach the next one as if it were instructions.
    const asAgent = await run(LIST, {}, AGENT_HEADERS);
    expect(asAgent.errors).toHaveLength(1);
    expect(asAgent.errors?.[0]?.extensions?.code).toBe('AGENT_FORBIDDEN');
    expect(asAgent.errors?.[0]?.message).toContain('Query.agentFeedback');
    expect(asAgent.data?.['agentFeedback']).toBeUndefined();

    const asPerson = await run(LIST);
    expect(asPerson.errors).toBeUndefined();
    expect(asPerson.data).toEqual({ agentFeedback: [{ summary: 'text an agent wrote' }] });
  });

  it('get the definition of the type a validation error is about', async () => {
    const result = await run(
      /* GraphQL */ `
        query {
          allTags {
            id
            colour
          }
        }
      `,
      {},
      AGENT_HEADERS,
    );

    const [error] = result.errors!;
    expect(error?.message).toContain('Cannot query field "colour" on type "Tag"');
    expect(error?.extensions?.hint?.coordinate).toBe('Tag');
    expect(error?.extensions?.hint?.sdl).toContain('type Tag');
    expect(error?.extensions?.hint?.sdl).toContain('name: String!');
  });

  it('get no hint when they do not declare themselves', async () => {
    const result = await run(/* GraphQL */ `
      query {
        allTags {
          colour
        }
      }
    `);

    expect(result.errors?.[0]?.extensions?.hint).toBeUndefined();
  });
});

describe('a destructive mutation sent by an agent', () => {
  const DELETE_TAG = /* GraphQL */ `
    mutation DeleteTag($id: UUID!) {
      deleteTag(id: $id)
    }
  `;

  async function addTags(...names: string[]): Promise<Record<string, string>> {
    for (const name of names) {
      const added = await run(/* GraphQL */ `mutation ($name: String!) { addTag(name: $name) }`, {
        name,
      });
      expect(added.errors).toBeUndefined();
    }
    const result = await run(/* GraphQL */ `
      query {
        allTags {
          id
          name
        }
      }
    `);
    return Object.fromEntries(
      (result.data!['allTags'] as Array<{ id: string; name: string }>).map(tag => [
        tag.name,
        tag.id,
      ]),
    );
  }

  it('is previewed instead of applied, and answers with a token', async () => {
    const { doomed } = await addTags('doomed');

    const result = await run(DELETE_TAG, { id: doomed }, AGENT_HEADERS);

    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe('AGENT_CONFIRMATION_REQUIRED');
    expect(result.errors?.[0]?.message).toContain('Mutation.deleteTag');
    // The preview: what the mutation would return.
    expect(result.data).toEqual({ deleteTag: true });
    expect(result.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
    expect(result.extensions?.confirmation).toMatchObject({
      header: 'x-agent-confirm',
      fields: ['Mutation.deleteTag'],
    });
    expect(result.extensions?.confirmation?.token).toMatch(/^c1\./);
    expect(Date.parse(result.extensions!.confirmation!.expiresAt)).toBeGreaterThan(Date.now());
    expect(await tagNames()).toEqual(['doomed']);
  });

  it('is applied when the same operation comes back with the token', async () => {
    const { doomed } = await addTags('doomed');
    const preview = await run(DELETE_TAG, { id: doomed }, AGENT_HEADERS);

    const result = await run(
      DELETE_TAG,
      { id: doomed },
      { ...AGENT_HEADERS, 'x-agent-confirm': preview.extensions!.confirmation!.token },
    );

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ deleteTag: true });
    expect(result.extensions?.confirmation).toBeUndefined();
    expect(await tagNames()).toEqual([]);
  });

  it('is not applied by the token of another preview', async () => {
    const { doomed, kept } = await addTags('doomed', 'kept');
    const preview = await run(DELETE_TAG, { id: doomed }, AGENT_HEADERS);

    const result = await run(
      DELETE_TAG,
      { id: kept },
      { ...AGENT_HEADERS, 'x-agent-confirm': preview.extensions!.confirmation!.token },
    );

    expect(result.errors?.[0]?.extensions?.code).toBe('AGENT_CONFIRMATION_REQUIRED');
    expect(result.errors?.[0]?.message).toContain('does not match');
    expect(result.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
    expect(await tagNames()).toEqual(['doomed', 'kept']);
  });

  it('gets its token from an explicit dry run, with no error', async () => {
    const { doomed } = await addTags('doomed');

    const preview = await run(
      /* GraphQL */ `
        mutation DeleteTag($id: UUID!) @dryRun {
          deleteTag(id: $id)
        }
      `,
      { id: doomed },
      AGENT_HEADERS,
    );

    expect(preview.errors).toBeUndefined();
    expect(preview.data).toEqual({ deleteTag: true });
    expect(preview.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
    expect(await tagNames()).toEqual(['doomed']);

    // The token of a dry run confirms the same operation without @dryRun.
    const applied = await run(
      DELETE_TAG,
      { id: doomed },
      { ...AGENT_HEADERS, 'x-agent-confirm': preview.extensions!.confirmation!.token },
    );
    expect(applied.errors).toBeUndefined();
    expect(await tagNames()).toEqual([]);
  });

  it('does not run at all when it has effects a preview cannot undo', async () => {
    const result = await run(
      /* GraphQL */ `
        mutation ($id: UUID!) {
          closeDocument(id: $id)
        }
      `,
      { id: randomUUID() },
      AGENT_HEADERS,
    );

    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe('AGENT_CONFIRMATION_REQUIRED');
    expect(result.errors?.[0]?.message).toContain('cannot be previewed');
    expect(result.data).toBeUndefined();
    expect(result.extensions?.transaction).toBeUndefined();
    expect(result.extensions?.confirmation?.fields).toEqual(['Mutation.closeDocument']);
  });

  it('is applied at once for a caller that is not an agent', async () => {
    const { doomed } = await addTags('doomed');

    const result = await run(DELETE_TAG, { id: doomed });

    expect(result.errors).toBeUndefined();
    expect(result.extensions).toBeUndefined();
    expect(await tagNames()).toEqual([]);
  });
});

describe('a move that would leave a charge with nothing in it', () => {
  const ACCOUNT_ID = makeUUID('financial-account', 'agent-surface-account');
  const MOVE = /* GraphQL */ `
    mutation Move($transactionIds: [UUID!]!, $chargeId: UUID!) {
      updateTransactions(transactionIds: $transactionIds, fields: { chargeId: $chargeId }) {
        ... on UpdatedTransactionsSuccessfulResult {
          deletedChargeIds
        }
        ... on CommonError {
          message
        }
      }
    }
  `;

  /** A charge with as many transactions as asked for; returns its id and theirs */
  async function seedCharge(description: string, transactions: number) {
    const chargeId = randomUUID();
    const transactionIds = Array.from({ length: transactions }, () => randomUUID());
    await withSuperuserClient(async client => {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner_id)
         VALUES ($1, 'agent-surface', 'BANK_ACCOUNT', $2) ON CONFLICT (id) DO NOTHING`,
        [ACCOUNT_ID, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
         VALUES ($1, $2, $3)`,
        [chargeId, OWNER_ID, description],
      );
      for (const transactionId of transactionIds) {
        const originKey = randomUUID();
        // A raw row with only an etherscan id starts none of the bank or card handlers, which
        // would create charges of their own.
        const {
          rows: [raw],
        } = await client.query<{ id: string }>(
          `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id)
           VALUES ($1) RETURNING id`,
          [originKey],
        );
        await client.query(
          `INSERT INTO ${qualifyTable('transactions')} (
             id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
             currency, event_date, debit_date, amount, current_balance, is_fee, currency_rate,
             owner_id
           )
           VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', '2024-05-01', '2024-05-02', -100, 0,
                   false, 1, $7)`,
          [
            transactionId,
            ACCOUNT_ID,
            chargeId,
            raw!.id,
            `as-${originKey.slice(0, 8)}`,
            originKey,
            OWNER_ID,
          ],
        );
      }
    });
    return { chargeId, transactionIds };
  }

  /** The charge each of the listed transactions is in, and which of the listed charges exist */
  async function state(transactionIds: string[], chargeIds: string[]) {
    return withSuperuserClient(async client => {
      const { rows: transactions } = await client.query<{ id: string; charge_id: string }>(
        `SELECT id, charge_id FROM ${qualifyTable('transactions')} WHERE id = ANY($1)`,
        [transactionIds],
      );
      const { rows: charges } = await client.query<{ id: string }>(
        `SELECT id FROM ${qualifyTable('charges')} WHERE id = ANY($1)`,
        [chargeIds],
      );
      return {
        chargeOf: Object.fromEntries(transactions.map(row => [row.id, row.charge_id])),
        charges: charges.map(row => row.id).sort(),
      };
    });
  }

  it('is refused to an agent, and changes nothing', async () => {
    const source = await seedCharge('one transaction', 1);
    const target = await seedCharge('the target', 1);

    const result = await run(
      MOVE,
      { transactionIds: source.transactionIds, chargeId: target.chargeId },
      AGENT_HEADERS,
    );

    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe('AGENT_WOULD_DELETE_CHARGE');
    expect(result.errors?.[0]?.message).toContain(source.chargeId);
    expect(result.errors?.[0]?.message).toContain('mergeCharges');
    expect(await state(source.transactionIds, [source.chargeId, target.chargeId])).toEqual({
      chargeOf: { [source.transactionIds[0]!]: source.chargeId },
      charges: [source.chargeId, target.chargeId].sort(),
    });
  });

  it('is applied for an agent when the former charge keeps something', async () => {
    const source = await seedCharge('two transactions', 2);
    const target = await seedCharge('the target', 1);
    const [moved, kept] = source.transactionIds as [string, string];

    const result = await run(
      MOVE,
      { transactionIds: [moved], chargeId: target.chargeId },
      AGENT_HEADERS,
    );

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ updateTransactions: { deletedChargeIds: [] } });
    expect(await state(source.transactionIds, [source.chargeId, target.chargeId])).toEqual({
      chargeOf: { [moved]: target.chargeId, [kept]: source.chargeId },
      charges: [source.chargeId, target.chargeId].sort(),
    });
  });

  it('deletes the emptied charge for a caller that is not an agent', async () => {
    const source = await seedCharge('one transaction', 1);
    const target = await seedCharge('the target', 1);

    const result = await run(MOVE, {
      transactionIds: source.transactionIds,
      chargeId: target.chargeId,
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ updateTransactions: { deletedChargeIds: [source.chargeId] } });
    expect(await state(source.transactionIds, [source.chargeId, target.chargeId])).toEqual({
      chargeOf: { [source.transactionIds[0]!]: target.chargeId },
      charges: [target.chargeId],
    });
  });
});

describe('schema search over HTTP', () => {
  const get = (search: string, headers: Record<string, string> = {}) =>
    yoga.fetch(`http://localhost/graphql/schema${search}`, { headers });

  it('returns a slice of the schema for an intent, as SDL', async () => {
    const response = await get('?q=tags%20of%20a%20charge');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    const sdl = await response.text();
    expect(sdl).toContain('allTags');
    expect(sdl).toContain('type Tag');
  });

  it('answers 204 when nothing in the schema matches', async () => {
    const response = await get('?q=zzzqqq');

    expect(response.status).toBe(204);
  });

  it('shows the mutations agents may call and hides the rest', async () => {
    const response = await get('?coordinate=Mutation.addTag&coordinate=Mutation.setAgentFeedbackStatus', {
      accept: 'application/json',
    });

    const body = (await response.json()) as { sdl: string; unknown: string[] };
    expect(body.sdl).toContain('addTag(');
    expect(body.sdl).toContain('@agent');
    expect(body.unknown).toEqual(['Mutation.setAgentFeedbackStatus']);
  });

  it('serves the whole schema, with applied directives, when nothing is asked', async () => {
    const response = await get('');

    expect(response.status).toBe(200);
    const sdl = await response.text();
    expect(sdl).toContain('directive @agent');
    expect(sdl).toContain('directive @dryRun on MUTATION');
    expect(sdl).toMatch(/submitAgentFeedback\([^)]*\): [^\n]*@agent/s);

    const etag = response.headers.get('etag')!;
    const again = await get('', { 'if-none-match': etag });
    expect(again.status).toBe(304);
  });
});
