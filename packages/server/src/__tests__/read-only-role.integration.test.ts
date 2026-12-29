import { resolve } from 'node:path';
import {
  getNamedType,
  GraphQLError,
  isCompositeType,
  Kind,
  parse,
  print,
  validate,
  type GraphQLField,
  type GraphQLSchema,
  type OperationDefinitionNode,
} from 'graphql';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { useDeferStream } from '@graphql-yoga/plugin-defer-stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { DBProvider } from '../modules/app-providers/db.provider.js';
import { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../modules/auth/providers/auth-context.provider.js';
import {
  clientDocuments,
  type FirstPartyDocument,
} from '../plugins/__tests__/first-party-operations.js';
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { useReadOnlyRoles } from '../plugins/read-only-role-plugin.js';
import { CountryCode, Currency, DocumentType } from '../shared/enums.js';
import {
  DEMO_VIEWER_ROLE,
  READ_ONLY_ROLE_CODE,
  readOnlyWriteError,
} from '../shared/helpers/read-only-role.js';
import {
  createBusiness,
  createCharge,
  createDocument,
  createFinancialAccount,
  createTaxCategory,
  createTransaction,
} from './factories/index.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { insertFixture } from './helpers/fixture-loader.js';
import type { Fixture } from './helpers/fixture-types.js';
import { synthesizeVariables, type KnownValues } from './helpers/operation-variables.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The read-only role (`demo_viewer`) end to end, through the real application and a real database.
 *
 * The tenant is this suite's own: a company with an owner, an accountant and a read-only member,
 * one charge with a bank transaction and a supplier invoice, and no ledger records. That is
 * enough for the reads that store something on the way to have something to store: opening the
 * charge generates its ledger, and the month's VAT file is saved the first time it is read.
 *
 * Three things are held here:
 * - every mutation is refused, before anything executes;
 * - every query the web client sends is answered without an attempt to write, and to the same
 *   extent an accountant is answered;
 * - Postgres itself refuses a write inside the member's transaction.
 *
 * The membership is inserted by the test. Nothing in the application can create one, which the
 * last block holds.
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
                throw new Error(`${String(key)} is stubbed in the read-only role test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);
// Counts the writes Postgres refused. A resolver may catch such a failure and answer without it
// (generating a ledger on first view does), so the errors of a response do not show every attempt.
vi.mock('../shared/helpers/read-only-role.js', async importOriginal => {
  const original = await importOriginal<typeof import('../shared/helpers/read-only-role.js')>();
  return { ...original, readOnlyWriteError: vi.fn(original.readOnlyWriteError) };
});

const REPO_ROOT = resolve(import.meta.dirname, '../../../..');

const id = (kind: string, name: string) => makeUUID(kind, `read-only-role-${name}`);

/** The seeded admin business, whose settings the owner gets a copy of */
const ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = id('business', 'owner');
const OWNER_USER_ID = id('user', 'owner');
const ACCOUNTANT_USER_ID = id('user', 'accountant');
const VIEWER_USER_ID = id('user', 'viewer');
/** A 9-digit VAT number: the VAT file refuses an owner without one */
const OWNER_VAT_NUMBER = '123456789';
const SUPPLIER_ID = id('business', 'supplier');
const VAT_AUTHORITY_ID = id('business', 'vat-authority');
const EXPENSES_TAX_CATEGORY_ID = id('tax-category', 'expenses');
const ACCOUNT_NUMBER = 'READ-ONLY-ROLE-001';
const CHARGE_ID = id('charge', 'invoice');
const TRANSACTION_ID = id('transaction', 'invoice');
const DOCUMENT_ID = id('document', 'invoice');
/** The `transactions_raw_list` row the fixture loader creates for the transaction */
const RAW_TRANSACTION_ID = makeUUID('raw-transaction', `etherscan-${TRANSACTION_ID}`);

/**
 * The tenant's one month. The VAT rate row is this suite's own date, so that it neither depends on
 * nor disturbs the rows other suites add and remove while this one runs.
 */
const VAT_RATE_DATE = '2016-01-01';
const INVOICE_DATE = '2016-03-10';

let accountId: string;

const KNOWN: KnownValues = {
  id(name) {
    if (/charge/i.test(name)) return CHARGE_ID;
    if (/transaction/i.test(name)) return TRANSACTION_ID;
    if (/document/i.test(name)) return DOCUMENT_ID;
    if (/taxCategor/i.test(name)) return EXPENSES_TAX_CATEGORY_ID;
    if (/account/i.test(name)) return accountId;
    if (/business|owner|admin|entit|employer|client/i.test(name)) return OWNER_ID;
    return undefined;
  },
  fallbackId: OWNER_ID,
  date: { from: '2016-03-01', to: '2016-03-31', yearStart: '2016-01-01', yearEnd: '2016-12-31' },
  year: 2016,
  month: 3,
};

function buildFixture(): Fixture {
  return {
    businesses: {
      businesses: [
        // The owner, created before with its VAT number: listed so the fixture validates
        createBusiness({ id: OWNER_ID, name: 'Read Only Role Ltd', ownerId: OWNER_ID }),
        createBusiness({
          id: SUPPLIER_ID,
          name: 'Read Only Role Supplier',
          country: CountryCode.Israel,
          governmentId: '510000037',
          ownerId: OWNER_ID,
        }),
        createBusiness({
          id: VAT_AUTHORITY_ID,
          name: 'Read Only Role VAT Authority',
          country: CountryCode.Israel,
          ownerId: OWNER_ID,
        }),
      ],
    },
    taxCategories: {
      taxCategories: [
        createTaxCategory({
          id: EXPENSES_TAX_CATEGORY_ID,
          name: 'Read Only Role Expenses',
          ownerId: OWNER_ID,
        }),
      ],
    },
    accounts: {
      accounts: [
        createFinancialAccount({
          accountNumber: ACCOUNT_NUMBER,
          type: 'BANK_ACCOUNT',
          ownerId: OWNER_ID,
        }),
      ],
    },
    charges: {
      charges: [
        createCharge(
          {
            owner_id: OWNER_ID,
            tax_category_id: EXPENSES_TAX_CATEGORY_ID,
            user_description: 'Read-only role: supplier invoice',
          },
          { id: CHARGE_ID },
        ),
      ],
    },
    transactions: {
      transactions: [
        createTransaction(
          {
            charge_id: CHARGE_ID,
            business_id: SUPPLIER_ID,
            amount: '-1170.00',
            currency: Currency.Ils,
            event_date: INVOICE_DATE,
            owner_id: OWNER_ID,
          },
          {
            id: TRANSACTION_ID,
            account_id: ACCOUNT_NUMBER,
            debit_date: INVOICE_DATE,
            owner_id: OWNER_ID,
          },
        ),
      ],
    },
    documents: {
      documents: [
        createDocument(
          {
            charge_id: CHARGE_ID,
            creditor_id: SUPPLIER_ID,
            debtor_id: OWNER_ID,
            type: DocumentType.InvoiceReceipt,
            total_amount: 1170,
            currency_code: Currency.Ils,
            date: INVOICE_DATE,
            owner_id: OWNER_ID,
          },
          { id: DOCUMENT_ID, serial_number: 'ROR-001', vat_amount: 170, owner_id: OWNER_ID },
        ),
      ],
    },
  };
}

type GraphQLErrorJson = {
  message: string;
  path?: Array<string | number>;
  extensions?: { code?: string; coordinate?: string };
};
type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: GraphQLErrorJson[];
  extensions?: Record<string, unknown>;
};

let db: TestDatabase;
let schema: GraphQLSchema;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let createdVatRateRow = false;

/**
 * One operation as one member. A response that arrives in parts (`@defer`) is read to its end,
 * and the errors of every part are returned together: a write attempted in a deferred field must
 * not go unseen.
 */
async function run(
  userId: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<GraphQLResponse> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'multipart/mixed, application/json',
      'x-test-user': userId,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.text();
  if (!response.headers.get('content-type')?.startsWith('multipart/')) {
    return JSON.parse(body) as GraphQLResponse;
  }
  const parts = body
    .split(/\r?\n---/)
    .map(part => part.slice(part.indexOf('{'), part.lastIndexOf('}') + 1))
    .filter(Boolean)
    .map(
      part =>
        JSON.parse(part) as GraphQLResponse & {
          incremental?: Array<{ errors?: GraphQLErrorJson[] }>;
          completed?: Array<{ errors?: GraphQLErrorJson[] }>;
        },
    );
  const errors = parts.flatMap(part => [
    ...(part.errors ?? []),
    ...(part.incremental ?? []).flatMap(entry => entry.errors ?? []),
    ...(part.completed ?? []).flatMap(entry => entry.errors ?? []),
  ]);
  return { data: parts[0]?.data, ...(errors.length ? { errors } : {}) };
}

async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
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

/** Tables a read could write to, each with the column that names the tenant. */
const WATCHED_TABLES: Array<[table: string, column: string]> = [
  ['ledger_records', 'owner_id'],
  ['pcn874', 'business_id'],
  ['charges', 'owner_id'],
  ['transactions', 'owner_id'],
  ['documents', 'owner_id'],
  ['tags', 'owner_id'],
  ['business_users', 'business_id'],
  ['invitations', 'business_id'],
  ['api_keys', 'business_id'],
];

/** How many rows the tenant has in each watched table. */
async function storedRows(): Promise<Record<string, number>> {
  return withOwnerClient(async client => {
    const counts: Record<string, number> = {};
    for (const [table, column] of WATCHED_TABLES) {
      const { rows } = await client.query<{ count: string }>(
        `SELECT count(*) FROM ${qualifyTable(table)} WHERE ${column} = $1`,
        [OWNER_ID],
      );
      counts[table] = Number(rows[0]!.count);
    }
    return counts;
  });
}

/** Removes the owner and everything it owns */
async function removeOwner() {
  await withOwnerClient(async client => {
    const byOwner = async (table: string, column = 'owner_id') =>
      client.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = $1`, [OWNER_ID]);
    await byOwner('pcn874', 'business_id');
    await byOwner('charge_tags');
    await byOwner('tags');
    await byOwner('ledger_records');
    await byOwner('documents');
    await byOwner('transactions');
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = $1`, [
      RAW_TRANSACTION_ID,
    ]);
    await byOwner('charges');
    await byOwner('financial_accounts_tax_categories');
    await byOwner('financial_bank_accounts');
    await byOwner('financial_accounts');
    await byOwner('invitations', 'business_id');
    await byOwner('api_keys', 'business_id');
    await byOwner('business_users', 'business_id');
    await client.query(`DELETE FROM ${qualifyTable('user_accounts')} WHERE id = ANY($1)`, [
      [OWNER_USER_ID, ACCOUNTANT_USER_ID, VIEWER_USER_ID],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [
      OWNER_ID,
    ]);
    await byOwner('tax_categories');
    await client.query(
      `DELETE FROM ${qualifyTable('businesses')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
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

async function seed() {
  await withOwnerClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Read Only Role Ltd', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number)
       VALUES ($1, 'ISR', $1, $2)`,
      [OWNER_ID, OWNER_VAT_NUMBER],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );

    await insertFixture(client, buildFixture(), OWNER_ID);
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);

    await copyAdminContext(client, ADMIN_ID, OWNER_ID, { vat_business_id: VAT_AUTHORITY_ID });
    // The three members, each with the account a membership belongs to. The read-only one is written here and nowhere else: no invitation, no
    // mutation and no bootstrap of the application creates a membership with this role.
    for (const [userId, roleId] of [
      [OWNER_USER_ID, 'business_owner'],
      [ACCOUNTANT_USER_ID, 'accountant'],
      [VIEWER_USER_ID, DEMO_VIEWER_ROLE],
    ]) {
      await ensureUserAccount(client, userId!);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, $3)`,
        [userId, OWNER_ID, roleId],
      );
    }

    const vatRate = await client.query(
      `INSERT INTO ${qualifyTable('vat_value')} (date, percentage) VALUES ($1, 0.17)
       ON CONFLICT DO NOTHING`,
      [VAT_RATE_DATE],
    );
    createdVatRateRow = vatRate.rowCount === 1;

    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM ${qualifyTable('financial_accounts')} WHERE owner_id = $1`,
      [OWNER_ID],
    );
    accountId = rows[0]!.id;
    // The bank's own details of the account, which the account screens read
    await client.query(
      `INSERT INTO ${qualifyTable('financial_bank_accounts')} (id, bank_number, branch_number, owner_id)
       VALUES ($1, 12, 345, $2)`,
      [accountId, OWNER_ID],
    );
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();

  await removeOwner();
  await seed();

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  schema = transformedSchema;
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    // The server's own order (`src/index.ts`): the read-only rule after the agent plugins and
    // before the modules plugin.
    plugins: [
      dbCleanupPlugin(),
      ...agentPlugins(transformedSchema, { confirmationSecret: 'read-only-role-test-secret' }),
      useReadOnlyRoles(),
      useGraphQLModules(application),
      useSchema(transformedSchema),
      useDeferStream(),
    ],
    context: ({ request }) => ({
      env,
      pool,
      rawAuth: { authType: 'devBypass', token: request.headers.get('x-test-user') },
    }),
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  // The shared pool itself is closed by the vitest global teardown.
  if (!db) {
    return;
  }
  await removeOwner();
  if (createdVatRateRow) {
    await db
      .getPool()
      .query(`DELETE FROM ${qualifyTable('vat_value')} WHERE date = $1`, [VAT_RATE_DATE]);
  }
});

const codesOf = (result: GraphQLResponse) =>
  (result.errors ?? []).map(error => error.extensions?.code ?? `(no code) ${error.message}`);

// ── Mutations ────────────────────────────────────────────────────────────────

/**
 * The field as a whole operation: every argument a variable of the argument's own type, and no
 * variable values sent. A required variable without a value fails as soon as execution starts, so
 * an answer that is the refusal and not that failure came before execution.
 */
function mutationOf(field: GraphQLField<unknown, unknown>): string {
  const variables = field.args.map((arg, index) => `$v${index}: ${String(arg.type)}`);
  const args = field.args.map((arg, index) => `${arg.name}: $v${index}`);
  const selection = isCompositeType(getNamedType(field.type)) ? ' { __typename }' : '';
  return (
    `mutation${variables.length ? ` (${variables.join(', ')})` : ''} ` +
    `{ ${field.name}${args.length ? `(${args.join(', ')})` : ''}${selection} }`
  );
}

describe('mutations of a read-only member', () => {
  it('refuses every Mutation field of the schema, before execution', async () => {
    const fields = Object.values(schema.getMutationType()!.getFields());
    // A walk that found nothing must not pass.
    expect(fields.length).toBeGreaterThan(150);

    const before = await storedRows();
    const notRefused: string[] = [];
    for (const field of fields) {
      const document = mutationOf(field);
      // What is sent is a valid operation: the server would execute it for another member.
      expect(validate(schema, parse(document)), document).toEqual([]);

      const result = await run(VIEWER_USER_ID, document);
      const [error, ...others] = result.errors ?? [];
      const refused =
        !('data' in result) &&
        others.length === 0 &&
        error?.extensions?.code === READ_ONLY_ROLE_CODE &&
        error.extensions.coordinate === `Mutation.${field.name}`;
      if (!refused) {
        notRefused.push(`${field.name}: ${JSON.stringify(result).slice(0, 300)}`);
      }
    }
    expect(notRefused).toEqual([]);
    expect(await storedRows()).toEqual(before);
  });

  it('answers the same operation with an execution error for the owner', async () => {
    // The control for the test above: the document reaches execution for a member who may
    // mutate, and fails there for its missing variable.
    const addTag = schema.getMutationType()!.getFields()['addTag']!;
    const document = mutationOf(addTag);

    const asOwner = await run(OWNER_USER_ID, document);
    expect(codesOf(asOwner)).not.toContain(READ_ONLY_ROLE_CODE);
    expect(asOwner.errors?.[0]?.message).toMatch(/\$v0/);

    const asViewer = await run(VIEWER_USER_ID, document);
    expect(codesOf(asViewer)).toEqual([READ_ONLY_ROLE_CODE]);
  });

  it('saves nothing for the member and saves for the owner', async () => {
    const mutation = /* GraphQL */ `
      mutation ($name: String!) {
        addTag(name: $name)
      }
    `;
    const before = (await storedRows())['tags'];

    const asViewer = await run(VIEWER_USER_ID, mutation, { name: 'viewer tag' });
    expect(codesOf(asViewer)).toEqual([READ_ONLY_ROLE_CODE]);
    expect(asViewer.errors![0]!.message).toBe(
      'Mutation.addTag is not available: your role in this business can read its books and ' +
        'cannot change them',
    );
    expect((await storedRows())['tags']).toBe(before);

    const asOwner = await run(OWNER_USER_ID, mutation, { name: 'owner tag' });
    expect(asOwner.errors).toBeUndefined();
    expect(asOwner.data).toEqual({ addTag: true });
    expect((await storedRows())['tags']).toBe(before! + 1);
  });

  it('refuses each root field, through fragments and aliases, and a dry run too', async () => {
    const result = await run(
      VIEWER_USER_ID,
      /* GraphQL */ `
        mutation @dryRun {
          first: addTag(name: "one")
          ...More
        }
        fragment More on Mutation {
          deleteTag(id: "00000000-0000-0000-0000-000000000000")
        }
      `,
    );

    expect('data' in result).toBe(false);
    expect(result.errors?.map(error => error.extensions?.coordinate)).toEqual([
      'Mutation.addTag',
      'Mutation.deleteTag',
    ]);
    expect(codesOf(result)).toEqual([READ_ONLY_ROLE_CODE, READ_ONLY_ROLE_CODE]);
    // No transaction was opened for the dry run: the refusal came first.
    expect(result.extensions?.['transaction']).toBeUndefined();
  });
});

// ── The web client's documents ───────────────────────────────────────────────

/** An error that says a write was attempted: ours, or the database's own words if it got past. */
const isWriteError = (error: GraphQLErrorJson) =>
  error.extensions?.code === READ_ONLY_ROLE_CODE || /read-only transaction/i.test(error.message);
/** The operation was not allowed: what the comparison with the accountant is about. */
const isRefusal = (error: GraphQLErrorJson) =>
  error.extensions?.code === 'FORBIDDEN' || error.extensions?.code === 'UNAUTHENTICATED';
/** The request never ran: the document or its variables are wrong, which is this test's fault. */
const isNotRun = (error: GraphQLErrorJson) =>
  error.extensions?.code === 'GRAPHQL_VALIDATION_FAILED' ||
  error.extensions?.code === 'GRAPHQL_PARSE_FAILED' ||
  /^Variable "\$/.test(error.message);

const operationOf = (document: FirstPartyDocument) =>
  document.document.definitions.find(
    (definition): definition is OperationDefinitionNode =>
      definition.kind === Kind.OPERATION_DEFINITION,
  )!;

describe("the web client's documents, as a read-only member", () => {
  let documents: FirstPartyDocument[];

  beforeAll(() => {
    const collected = clientDocuments(REPO_ROOT);
    expect(collected.problems).toEqual([]);
    documents = collected.documents;
    // No query here may reach an outside service: one that tries fails, which is not a write.
    vi.stubGlobal('fetch', () => {
      throw new Error('Outside calls are not part of the read-only role test');
    });
  });

  async function runQueries(userId: string) {
    const queries = documents.filter(document => document.type === 'query');
    // A search that found nothing must not pass (218 when this was written).
    expect(queries.length).toBeGreaterThan(150);

    const outcomes = new Map<string, GraphQLErrorJson[]>();
    for (const query of queries) {
      const variables = synthesizeVariables(schema, operationOf(query), KNOWN);
      const result = await run(userId, print(query.document), variables);
      outcomes.set(`${query.operation} (${query.source})`, result.errors ?? []);
    }
    return outcomes;
  }

  const namesWhere = (
    outcomes: Map<string, GraphQLErrorJson[]>,
    test: (error: GraphQLErrorJson) => boolean,
  ) =>
    [...outcomes]
      .filter(([, errors]) => errors.some(test))
      .map(([name, errors]) => `${name}: ${errors.find(test)!.message}`);

  it('answers every query without trying to write, as it answers an accountant', async () => {
    const before = await storedRows();
    expect(before['ledger_records']).toBe(0);
    expect(before['pcn874']).toBe(0);

    const refusedWrites = vi.mocked(readOnlyWriteError);
    refusedWrites.mockClear();
    const asViewer = await runQueries(VIEWER_USER_ID);

    // Every document ran: none was turned away for its syntax or its variables.
    expect(namesWhere(asViewer, isNotRun)).toEqual([]);
    // None tried to write. Postgres refuses any write inside this member's transaction: an attempt
    // is counted where the refusal is turned into the member's error, and would be among the
    // response's errors unless a resolver caught it.
    expect(refusedWrites).not.toHaveBeenCalled();
    expect(namesWhere(asViewer, isWriteError)).toEqual([]);
    expect(await storedRows()).toEqual(before);
    // Most of them were answered in full: the test does not pass on a wall of errors.
    const answered = [...asViewer.values()].filter(errors => errors.length === 0).length;
    expect(answered).toBeGreaterThan(asViewer.size / 2);

    // The same documents as an accountant, for two things. The member is refused exactly where
    // the accountant is. And the accountant's reads do store: the charge's ledger and the month's
    // VAT file, which proves the tenant gave the member's reads something to write.
    const asAccountant = await runQueries(ACCOUNTANT_USER_ID);
    const refusedNames = (outcomes: Map<string, GraphQLErrorJson[]>) =>
      [...outcomes].filter(([, errors]) => errors.some(isRefusal)).map(([name]) => name);
    expect(refusedNames(asViewer)).toEqual(refusedNames(asAccountant));

    const after = await storedRows();
    expect(after['ledger_records']).toBeGreaterThan(0);
    expect(after['pcn874']).toBeGreaterThan(0);
  }, 300_000);

  it('refuses every mutation document, whatever it holds', async () => {
    const mutations = documents.filter(document => document.type === 'mutation');
    expect(mutations.length).toBeGreaterThan(100);

    const notRefused: string[] = [];
    for (const mutation of mutations) {
      const result = await run(VIEWER_USER_ID, print(mutation.document));
      const codes = codesOf(result);
      if ('data' in result || codes.length === 0 || codes.some(c => c !== READ_ONLY_ROLE_CODE)) {
        notRefused.push(`${mutation.operation}: ${JSON.stringify(result).slice(0, 300)}`);
      }
    }
    expect(notRefused).toEqual([]);
  }, 120_000);
});

// ── The database ─────────────────────────────────────────────────────────────

function clientAs(roleId: string): TenantAwareDBClient {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'session' as const,
        token: 'test-token',
        tenant: { businessId: OWNER_ID, roleId },
        user: {
          userId: VIEWER_USER_ID,
          email: '',
          roleId,
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  return new TenantAwareDBClient(new DBProvider(db.getPool()), authContextProvider);
}

describe("a read-only member's transaction", () => {
  const insertTag = `INSERT INTO ${qualifyTable('tags')} (name, owner_id) VALUES ($1, $2)`;

  /** The error a refused write reaches the caller as, with the database's own as its cause. */
  async function refusal(attempt: Promise<unknown>) {
    const error = await attempt.then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(GraphQLError);
    const refused = error as GraphQLError;
    expect(refused.extensions['code']).toBe(READ_ONLY_ROLE_CODE);
    // Postgres' own refusal, not a check of ours: read_only_sql_transaction.
    expect((refused.originalError as { code?: string } | undefined)?.code).toBe('25006');
    return refused;
  }

  it('reads', async () => {
    const client = clientAs(DEMO_VIEWER_ROLE);
    try {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM ${qualifyTable('charges')} WHERE id = $1`,
        [CHARGE_ID],
      );
      expect(rows).toEqual([{ id: CHARGE_ID }]);
    } finally {
      await client.dispose();
    }
  });

  it('is refused a write by Postgres, statement by statement and inside a scope', async () => {
    const before = (await storedRows())['tags'];
    const client = clientAs(DEMO_VIEWER_ROLE);
    try {
      const refused = await refusal(client.query(insertTag, ['refused', OWNER_ID]));
      expect(refused.message).toBe(
        'Nothing was saved: your role in this business can read its books and cannot change them',
      );

      await refusal(
        client.transaction(scope => scope.query(insertTag, ['refused in a scope', OWNER_ID])),
      );

      // A statement that reads by its text and still writes: a row lock.
      await refusal(
        client.query(`SELECT id FROM ${qualifyTable('charges')} WHERE id = $1 FOR UPDATE`, [
          CHARGE_ID,
        ]),
      );

      // The client is usable after a refusal: the next read gets a fresh transaction.
      const { rows } = await client.query<{ one: number }>('SELECT 1 AS one');
      expect(rows).toEqual([{ one: 1 }]);
    } finally {
      await client.dispose();
    }
    expect((await storedRows())['tags']).toBe(before);
  });

  it('accepts the same statement from an accountant', async () => {
    const before = (await storedRows())['tags'];
    const client = clientAs('accountant');
    try {
      await client.query(insertTag, ['accepted', OWNER_ID]);
    } finally {
      await client.dispose();
    }
    expect((await storedRows())['tags']).toBe(before! + 1);
  });
});

// ── Granting the role ────────────────────────────────────────────────────────

describe('granting the read-only role', () => {
  it('is refused by an invitation and by an API key', async () => {
    const before = await storedRows();

    const invitation = await run(
      OWNER_USER_ID,
      /* GraphQL */ `
        mutation ($roleId: String!) {
          createInvitation(email: "read-only-role@example.com", roleId: $roleId) {
            id
          }
        }
      `,
      { roleId: DEMO_VIEWER_ROLE },
    );
    expect(invitation.errors).toHaveLength(1);
    expect(invitation.data ?? null).toBeNull();

    const apiKey = await run(
      OWNER_USER_ID,
      /* GraphQL */ `
        mutation ($roleId: String!) {
          generateApiKey(name: "read-only role", roleId: $roleId) {
            apiKey
          }
        }
      `,
      { roleId: DEMO_VIEWER_ROLE },
    );
    expect(apiKey.errors).toHaveLength(1);
    expect(apiKey.data ?? null).toBeNull();

    expect(await storedRows()).toEqual(before);
  });
});
