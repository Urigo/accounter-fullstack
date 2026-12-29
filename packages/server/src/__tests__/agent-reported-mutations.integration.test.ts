import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { BusinessTripExpensesProvider } from '../modules/business-trips/providers/business-trips-expenses.provider.js';
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * What agents reported through `submitAgentFeedback`, end to end through the real application:
 * undoing the categorization of a business trip expense, editing a trip, and creating a contract
 * without an operations limit.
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
                throw new Error(`${String(key)} is stubbed in the agent feedback test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

// Not `agent-feedback-…`: the test of that module runs at the same time, and has a user of that name.
const id = (kind: string, name = kind) => makeUUID(kind, `agent-reported-${name}`);

const OWNER_ID = makeUUID('business', 'Admin Business');
const USER = id('user');
const CLIENT = id('business', 'client');
const ACCOUNT = id('financial-account');
const CHARGE = id('charge');
const TRIP = id('business-trip');
const SOURCES = [id('source', '1'), id('source', '2')];
const [TRANSACTION, SECOND_TRANSACTION] = [id('transaction', '1'), id('transaction', '2')];

type Response = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: any;
  errors?: Array<{ message: string }>;
};

let db: TestDatabase;
let yoga: {
  fetch: (url: string, init: RequestInit) => globalThis.Response | Promise<globalThis.Response>;
};

async function execute(query: string, variables = {}): Promise<Response> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as Response;
}

async function sql<T extends object>(text: string, params: unknown[] = []): Promise<T[]> {
  const client: PoolClient = await db.getPool().connect();
  try {
    return (await client.query<T>(text, params)).rows;
  } finally {
    client.release();
  }
}

const insert = (table: string, row: Record<string, unknown>) =>
  sql(
    `INSERT INTO ${qualifyTable(table)} (${Object.keys(row).join(', ')})
     VALUES (${Object.keys(row)
       .map((_, index) => `$${index + 1}`)
       .join(', ')})`,
    Object.values(row),
  );

const DETAIL_TABLES = [
  'business_trips_transactions_flights',
  'business_trips_transactions_accommodations',
  'business_trips_transactions_other',
  'business_trips_transactions_tns',
  'business_trips_transactions_car_rental',
  'business_trips_employee_payments',
];

async function removeTripExpenses() {
  const expenses = `SELECT id FROM ${qualifyTable('business_trips_transactions')} WHERE business_trip_id = $1`;
  for (const table of DETAIL_TABLES) {
    await sql(`DELETE FROM ${qualifyTable(table)} WHERE id IN (${expenses})`, [TRIP]);
  }
  await sql(
    `DELETE FROM ${qualifyTable('business_trips_transactions_match')}
     WHERE business_trip_transaction_id IN (${expenses})`,
    [TRIP],
  );
  await sql(
    `DELETE FROM ${qualifyTable('business_trips_transactions')} WHERE business_trip_id = $1`,
    [TRIP],
  );
}

async function removeAll() {
  await removeTripExpenses();
  const charges = [[CHARGE]];
  await sql(`DELETE FROM ${qualifyTable('clients_contracts')} WHERE client_id = $1`, [CLIENT]);
  await sql(`DELETE FROM ${qualifyTable('clients')} WHERE business_id = $1`, [CLIENT]);
  await sql(`DELETE FROM ${qualifyTable('transactions')} WHERE charge_id = ANY($1)`, charges);
  await sql(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [SOURCES]);
  await sql(
    `DELETE FROM ${qualifyTable('business_trip_charges')} WHERE charge_id = ANY($1)`,
    charges,
  );
  await sql(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, charges);
  await sql(`DELETE FROM ${qualifyTable('business_trips')} WHERE id = $1`, [TRIP]);
  await sql(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE id = $1`, [ACCOUNT]);
  await sql(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER]);
  for (const table of ['businesses', 'financial_entities']) {
    await sql(`DELETE FROM ${qualifyTable(table)} WHERE id = ANY($1)`, [[CLIENT]]);
  }
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeAll();

  await insert('financial_entities', {
    id: CLIENT,
    name: 'Feedback client',
    type: 'business',
    owner_id: OWNER_ID,
  });
  await insert('businesses', { id: CLIENT, country: 'ISR', owner_id: OWNER_ID });
  await insert('clients', { business_id: CLIENT, owner_id: OWNER_ID });
  await ensureUserAccount(db.getPool(), USER);
  await insert('business_users', {
    user_id: USER,
    business_id: OWNER_ID,
    role_id: 'business_owner',
    updated_at: '2030-01-01',
  });
  await insert('financial_accounts', {
    id: ACCOUNT,
    account_number: 'agent-feedback-0001',
    type: 'BANK_ACCOUNT',
    owner_id: OWNER_ID,
  });
  await insert('charges', { id: CHARGE, owner_id: OWNER_ID, user_description: 'Trip charge' });
  await insert('business_trips', { id: TRIP, name: 'Feedback trip', owner_id: OWNER_ID });
  await insert('business_trip_charges', {
    charge_id: CHARGE,
    business_trip_id: TRIP,
    owner_id: OWNER_ID,
  });
  for (const [index, transactionId] of [TRANSACTION, SECOND_TRANSACTION].entries()) {
    await insert('transactions_raw_list', {
      id: SOURCES[index],
      etherscan_id: id('etherscan', `${index}`),
    });
    await insert('transactions', {
      id: transactionId,
      owner_id: OWNER_ID,
      charge_id: CHARGE,
      account_id: ACCOUNT,
      source_id: SOURCES[index],
      currency: 'USD',
      event_date: '2026-03-01',
      amount: -100,
      current_balance: 0,
      source_reference: 'feedback',
      source_origin: 'test',
      origin_key: SOURCES[index],
      // A fee of a business that is neither an internal wallet nor a known fee business
      is_fee: index === 1,
      business_id: CLIENT,
    });
  }

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      ...agentPlugins(transformedSchema, { confirmationSecret: 'agent-feedback-test-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER } }),
  });
});

beforeEach(async () => {
  vi.restoreAllMocks();
  // some failures below are expected; their logs are noise here
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await removeTripExpenses();
});

afterAll(async () => {
  if (!db) return;
  vi.restoreAllMocks();
  await removeAll();
});

const CATEGORIZE = /* GraphQL */ `
  mutation ($fields: CategorizeBusinessTripExpenseInput!) {
    categorizeBusinessTripExpense(fields: $fields)
  }
`;
const ADD_TO_EXPENSE = /* GraphQL */ `
  mutation ($fields: CategorizeIntoExistingBusinessTripExpenseInput!) {
    categorizeIntoExistingBusinessTripExpense(fields: $fields)
  }
`;
const DELETE_EXPENSE = /* GraphQL */ `
  mutation ($id: UUID!) {
    deleteBusinessTripExpense(businessTripExpenseId: $id)
  }
`;
const UNCATEGORIZE = /* GraphQL */ `
  mutation ($id: UUID!, $transactionId: UUID!) {
    uncategorizePartialBusinessTripExpense(
      businessTripExpenseId: $id
      transactionId: $transactionId
    )
  }
`;

async function categorize(category: string, transactionId = TRANSACTION): Promise<string> {
  const { data, errors } = await execute(CATEGORIZE, {
    fields: { businessTripId: TRIP, transactionId, category },
  });
  expect(errors).toBeUndefined();
  return data.categorizeBusinessTripExpense;
}

async function uncategorizedIds(): Promise<string[]> {
  const { data, errors } = await execute(
    `query ($id: UUID!) { businessTrip(id: $id) { uncategorizedTransactions { transaction { id } } } }`,
    { id: TRIP },
  );
  expect(errors).toBeUndefined();
  return data.businessTrip.uncategorizedTransactions.map(
    (row: { transaction: { id: string } }) => row.transaction.id,
  );
}

const countExpenses = async () =>
  (
    await sql(
      `SELECT id FROM ${qualifyTable('business_trips_transactions')} WHERE business_trip_id = $1`,
      [TRIP],
    )
  ).length;
const countMatches = async (expenseId: string) =>
  (
    await sql(
      `SELECT 1 FROM ${qualifyTable('business_trips_transactions_match')} WHERE business_trip_transaction_id = $1`,
      [expenseId],
    )
  ).length;

describe('undoing the categorization of a trip expense', () => {
  it.each(['FLIGHT', 'ACCOMMODATION', 'TRAVEL_AND_SUBSISTENCE', 'OTHER', 'CAR_RENTAL'])(
    'deletes a %s expense that a transaction paid, and frees the transaction',
    async category => {
      const expenseId = await categorize(category);
      expect(await uncategorizedIds()).not.toContain(TRANSACTION);

      const { data, errors } = await execute(DELETE_EXPENSE, { id: expenseId });

      expect(errors).toBeUndefined();
      expect(data.deleteBusinessTripExpense).toBe(true);
      expect(await countExpenses()).toBe(0);
      expect(await uncategorizedIds()).toContain(TRANSACTION);
    },
  );

  it('leaves the expense whole when the delete fails', async () => {
    const expenseId = await categorize('FLIGHT');
    vi.spyOn(BusinessTripExpensesProvider.prototype, 'deleteBusinessTripExpense').mockRejectedValue(
      new Error('refused'),
    );

    const { errors } = await execute(DELETE_EXPENSE, { id: expenseId });

    expect(errors?.[0].message).toBe('Error deleting business trip expense');
    expect(await countExpenses()).toBe(1);
    expect(await countMatches(expenseId)).toBe(1);
    expect(
      await sql(
        `SELECT 1 FROM ${qualifyTable('business_trips_transactions_flights')} WHERE id = $1`,
        [expenseId],
      ),
    ).toHaveLength(1);
  });

  it('removes one transaction, and the expense with its last one', async () => {
    const expenseId = await categorize('OTHER');
    await execute(ADD_TO_EXPENSE, {
      fields: { businessTripExpenseId: expenseId, transactionId: SECOND_TRANSACTION },
    });
    expect(await countMatches(expenseId)).toBe(2);

    const first = await execute(UNCATEGORIZE, { id: expenseId, transactionId: TRANSACTION });
    expect(first.errors).toBeUndefined();
    expect(await countMatches(expenseId)).toBe(1);
    expect(await countExpenses()).toBe(1);

    const again = await execute(UNCATEGORIZE, { id: expenseId, transactionId: TRANSACTION });
    expect(again.errors?.[0].message).toContain('is not matched to business trip expense');

    const last = await execute(UNCATEGORIZE, { id: expenseId, transactionId: SECOND_TRANSACTION });
    expect(last.errors).toBeUndefined();
    expect(await countExpenses()).toBe(0);
  });

  it('counts a fully matched fee as categorized, whoever charged it', async () => {
    await categorize('OTHER', SECOND_TRANSACTION);
    expect(await uncategorizedIds()).not.toContain(SECOND_TRANSACTION);
  });
});

describe('updateBusinessTrip', () => {
  const UPDATE = `mutation ($fields: UpdateBusinessTripInput!) { updateBusinessTrip(fields: $fields) }`;

  it('edits the trip it names, keeping what is omitted', async () => {
    const { data, errors } = await execute(UPDATE, {
      fields: { id: TRIP, tripPurpose: 'Conference' },
    });
    expect(errors).toBeUndefined();
    expect(data.updateBusinessTrip).toBe(TRIP);
    expect(
      await sql(`SELECT name, trip_purpose FROM ${qualifyTable('business_trips')} WHERE id = $1`, [
        TRIP,
      ]),
    ).toEqual([{ name: 'Feedback trip', trip_purpose: 'Conference' }]);
  });

  it('says so when there is no such trip, and refuses an empty name', async () => {
    const missing = await execute(UPDATE, { fields: { id: CHARGE, name: 'x' } });
    expect(missing.errors?.[0].message).toBe(`Business trip with id ${CHARGE} not found`);
    const empty = await execute(UPDATE, { fields: { id: TRIP, name: ' ' } });
    expect(empty.errors?.[0].message).toBe('A business trip needs a name');
  });
});

describe('createContract', () => {
  const CREATE = /* GraphQL */ `
    mutation ($input: CreateContractInput!) {
      createContract(input: $input) {
        id
        operationsLimit
      }
    }
  `;
  const input = {
    clientId: CLIENT,
    purchaseOrders: [],
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    amount: { raw: 100, currency: 'USD' },
    documentType: 'PROFORMA',
    billingCycle: 'MONTHLY',
    isActive: true,
  };

  it('takes an omitted operations limit as 0', async () => {
    const { data, errors } = await execute(CREATE, { input });
    expect(errors).toBeUndefined();
    expect(Number(data.createContract.operationsLimit)).toBe(0);
  });

  it('leaves the old contract active when the new one cannot be created', async () => {
    const { data } = await execute(CREATE, { input });
    const { errors } = await execute(CREATE, {
      input: { ...input, clientId: CHARGE, deactivateContracts: [data.createContract.id] },
    });
    expect(errors?.[0].message).toBe('Error creating contract');
    expect(
      await sql(`SELECT is_active FROM ${qualifyTable('clients_contracts')} WHERE id = $1`, [
        data.createContract.id,
      ]),
    ).toEqual([{ is_active: true }]);
  });
});

describe('updateContract', () => {
  const CREATE = /* GraphQL */ `
    mutation ($input: CreateContractInput!) {
      createContract(input: $input) {
        id
        annualValue {
          raw
        }
        issueBlocker
      }
    }
  `;
  const UPDATE = /* GraphQL */ `
    mutation ($id: UUID!, $input: UpdateContractInput!) {
      updateContract(contractId: $id, input: $input) {
        remarks
        msCloud
      }
    }
  `;

  it('empties the fields it is told to, and keeps those that are null', async () => {
    const { data } = await execute(CREATE, {
      input: {
        clientId: CLIENT,
        purchaseOrders: [],
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        amount: { raw: 100, currency: 'USD' },
        documentType: 'PROFORMA',
        billingCycle: 'MONTHLY',
        isActive: true,
        remarks: 'Net 30',
        msCloud: 'https://example.com/contract',
      },
    });
    expect(data.createContract).toMatchObject({
      annualValue: { raw: 1200 },
      issueBlocker: 'CLIENT_NOT_IN_GREEN_INVOICE',
    });
    const update = async (input: object) => {
      const { data: updated, errors } = await execute(UPDATE, {
        id: data.createContract.id,
        input,
      });
      expect(errors).toBeUndefined();
      return { ...updated.updateContract, msCloud: updated.updateContract.msCloud && 'kept' };
    };
    expect(await update({ remarks: null })).toEqual({ remarks: 'Net 30', msCloud: 'kept' });
    expect(await update({ clearFields: ['REMARKS'] })).toEqual({ remarks: null, msCloud: 'kept' });
    expect(await update({ clearFields: ['MS_CLOUD'] })).toEqual({ remarks: null, msCloud: null });
  });
});
