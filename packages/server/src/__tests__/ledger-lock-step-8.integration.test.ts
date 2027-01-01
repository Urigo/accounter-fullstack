import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { getChargeLedgerValidationStatus } from '../modules/charges/helpers/ledger-validation-status.helper.js';
import { ledgerGenerationByCharge } from '../modules/ledger/helpers/ledger-by-charge-type.helper.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { CountryCode, Currency } from '../shared/enums.js';
import { createLedgerTestContext } from '../test-utils/ledger-injector.js';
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
import { qualifyTable } from './helpers/test-db-config.js';
import { queryPastLedgerLockTrigger } from './helpers/locked-ledger-records.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';

/**
 * The ledger lock locks ledger records, not charges (#5742, gap 1). A charge with dates on both sides
 * of the lock keeps its locked records exactly as they are, and its open-period records are
 * generated, validated and regenerated like those of any other charge. All data here is made up.
 *
 * The books are locked up to 2024-12-31.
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
                throw new Error(`${String(key)} is stubbed in the ledger lock spanning test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'ledger-lock-spanning-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'ledger-lock-spanning-user');

const LOCK_DATE = '2024-12-31';

const SUPPLIER_ID = makeUUID('business', 'ledger-lock-spanning-supplier');
const EXPENSE_ID = makeUUID('tax-category', 'ledger-lock-spanning-expense');
const BANK_ID = makeUUID('tax-category', 'ledger-lock-spanning-bank');
const ACCOUNT_NUMBER = 'LEDGER-LOCK-SPANNING-001';

/** A charge wholly in the locked year: an invoice and its payment in June 2024. */
const LOCKED_CHARGE = makeUUID('charge', 'ledger-lock-spanning-locked');
const LOCKED_DOCUMENT = makeUUID('document', 'ledger-lock-spanning-locked');
const LOCKED_TRANSACTION = makeUUID('transaction', 'ledger-lock-spanning-locked');
/** A charge invoiced on 20 Dec 2024; its payment of 10 Jan 2025 arrives after the lock. */
const SPANNING_CHARGE = makeUUID('charge', 'ledger-lock-spanning-spanning');
const SPANNING_DOCUMENT = makeUUID('document', 'ledger-lock-spanning-spanning');
const SPANNING_TRANSACTION = makeUUID('transaction', 'ledger-lock-spanning-spanning');
/** A charge invoiced on the lock date itself, 31 Dec 2024, and paid on 2 Jan 2025. */
const LOCK_DAY_CHARGE = makeUUID('charge', 'ledger-lock-spanning-lock-day');
const LOCK_DAY_DOCUMENT = makeUUID('document', 'ledger-lock-spanning-lock-day');
const LOCK_DAY_TRANSACTION = makeUUID('transaction', 'ledger-lock-spanning-lock-day');
/** A charge invoiced on 15 Nov 2024 and paid on 5 Jan 2025 whose ledger was never generated. */
const UNBOOKED_CHARGE = makeUUID('charge', 'ledger-lock-spanning-unbooked');
const UNBOOKED_DOCUMENT = makeUUID('document', 'ledger-lock-spanning-unbooked');
const UNBOOKED_TRANSACTION = makeUUID('transaction', 'ledger-lock-spanning-unbooked');

/** The invoices as seeded: what `reset` puts back. No VAT: the test database has no VAT rates. */
const INVOICES = [
  { id: LOCKED_DOCUMENT, chargeId: LOCKED_CHARGE, date: '2024-06-30', serial: 'LLS-1' },
  { id: SPANNING_DOCUMENT, chargeId: SPANNING_CHARGE, date: '2024-12-20', serial: 'LLS-2' },
  { id: LOCK_DAY_DOCUMENT, chargeId: LOCK_DAY_CHARGE, date: LOCK_DATE, serial: 'LLS-3' },
  { id: UNBOOKED_DOCUMENT, chargeId: UNBOOKED_CHARGE, date: '2024-11-15', serial: 'LLS-4' },
];
/** The payments of the open year, which each test adds when its story reaches them. */
const OPEN_YEAR_PAYMENTS = [SPANNING_TRANSACTION, LOCK_DAY_TRANSACTION, UNBOOKED_TRANSACTION];

function invoice(
  id: string,
  chargeId: string,
  date: string,
  serial: string,
  vat: number | null = null,
) {
  return createDocument(
    {
      charge_id: chargeId,
      creditor_id: SUPPLIER_ID,
      debtor_id: OWNER_ID,
      type: 'INVOICE',
      total_amount: 117,
      currency_code: Currency.Ils,
      date,
      owner_id: OWNER_ID,
    },
    { id, serial_number: serial, vat_amount: vat, owner_id: OWNER_ID },
  );
}

function payment(id: string, chargeId: string, date: string) {
  return createTransaction(
    {
      charge_id: chargeId,
      business_id: SUPPLIER_ID,
      amount: '-117.00',
      currency: Currency.Ils,
      event_date: date,
      is_fee: false,
      owner_id: OWNER_ID,
    },
    {
      id,
      account_id: ACCOUNT_NUMBER,
      source_description: 'ledger lock spanning payment',
      debit_date: date,
      current_balance: '0',
      owner_id: OWNER_ID,
    },
  );
}

const charge = (id: string, description: string) =>
  createCharge(
    { owner_id: OWNER_ID, tax_category_id: EXPENSE_ID, user_description: description },
    { id },
  );

const fixture: Fixture = {
  businesses: {
    businesses: [
      // the owner is seeded before the fixture; it is listed for the fixture's own validation
      createBusiness({
        id: OWNER_ID,
        name: 'Ledger lock spanning owner',
        country: CountryCode.Israel,
      }),
      createBusiness({
        id: SUPPLIER_ID,
        name: 'Ledger lock spanning supplier',
        country: CountryCode.Israel,
        exemptDealer: false,
        ownerId: OWNER_ID,
      }),
    ],
  },
  taxCategories: {
    taxCategories: [
      createTaxCategory({ id: EXPENSE_ID, name: 'Ledger lock spanning expense', ownerId: OWNER_ID }),
      createTaxCategory({ id: BANK_ID, name: 'Ledger lock spanning bank', ownerId: OWNER_ID }),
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
  accountTaxCategories: {
    mappings: [
      {
        accountNumber: ACCOUNT_NUMBER,
        currency: Currency.Ils,
        taxCategoryId: BANK_ID,
        ownerId: OWNER_ID,
      },
    ],
  },
  charges: {
    charges: [
      charge(LOCKED_CHARGE, 'ledger lock spanning: locked year'),
      charge(SPANNING_CHARGE, 'ledger lock spanning: spans the lock'),
      charge(LOCK_DAY_CHARGE, 'ledger lock spanning: invoiced on the lock date'),
      charge(UNBOOKED_CHARGE, 'ledger lock spanning: spans the lock, no ledger'),
    ],
  },
  transactions: {
    transactions: [payment(LOCKED_TRANSACTION, LOCKED_CHARGE, '2024-06-30')],
  },
  documents: {
    documents: INVOICES.map(({ id, chargeId, date, serial }) => invoice(id, chargeId, date, serial)),
  },
};

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function graphql(query: string, variables: Record<string, unknown>) {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse;
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

async function rows<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const result = await withSuperuserClient(client => client.query<T>(sql, params));
  return result.rows;
}

/** The ledger lock as `moveLedgerLock` leaves it: the date, and the flag on every record up to it. */
async function setLedgerLock(date: string | null) {
  await withSuperuserClient(async client => {
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`,
      [date, OWNER_ID],
    );
    await queryPastLedgerLockTrigger(
      client,
      `UPDATE ${qualifyTable('ledger_records')}
       SET locked = ($1::date IS NOT NULL AND (invoice_date <= $1::date OR value_date <= $1::date))
       WHERE owner_id = $2`,
      [date, OWNER_ID],
    );
  });
}

/** A bank row of the open year that pays a charge's invoice, as the fixture loader inserts one. */
async function insertPayment(transactionId: string, chargeId: string, date: string) {
  await withSuperuserClient(async client => {
    const { rows: rawRows } = await client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id) VALUES ($1) RETURNING id`,
      [transactionId],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('transactions')}
         (id, account_id, charge_id, source_id, source_description, currency, event_date,
          debit_date, amount, current_balance, business_id, is_fee, source_reference,
          source_origin, origin_key, currency_rate, owner_id)
       SELECT $1::uuid, t.account_id, $2, $3, 'ledger lock spanning payment', 'ILS', $7::date,
          $7::date, -117, 0, $4, FALSE, 'TEST-REF', 'TEST', $1::text, 1, $5
       FROM ${qualifyTable('transactions')} t WHERE t.id = $6`,
      [transactionId, chargeId, rawRows[0]!.id, SUPPLIER_ID, OWNER_ID, LOCKED_TRANSACTION, date],
    );
  });
}

const newLedgerContext = () =>
  createLedgerTestContext({ pool: db.getPool(), env, moduleId: 'ledger', businessId: OWNER_ID });

async function loadCharge(chargeId: string) {
  const [stored] = await rows(`SELECT * FROM ${qualifyTable('charges')} WHERE id = $1`, [chargeId]);
  return stored as never;
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeOwner() {
  await withSuperuserClient(async client => {
    for (const table of [
      'ledger_records',
      'documents',
      'transactions',
      'charges',
      'financial_accounts_tax_categories',
      'financial_accounts',
      'tax_categories',
    ]) {
      const sql = `DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`;
      await (table === 'ledger_records'
        ? queryPastLedgerLockTrigger(client, sql, [OWNER_ID])
        : client.query(sql, [OWNER_ID]));
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [SUPPLIER_ID]);
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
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

/** The source rows as seeded, no stored ledger, and no lock. */
async function reset() {
  await withSuperuserClient(async client => {
    await queryPastLedgerLockTrigger(
      client,
      `DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions')} WHERE id = ANY($1)`, [
      OPEN_YEAR_PAYMENTS,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE etherscan_id = ANY($1)`,
      [OPEN_YEAR_PAYMENTS],
    );
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    for (const { id, date, serial } of INVOICES) {
      await client.query(
        `UPDATE ${qualifyTable('documents')}
         SET total_amount = 117, date = $2, serial_number = $3 WHERE id = $1`,
        [id, date, serial],
      );
    }
  });
  await setLedgerLock(null);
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
       VALUES ($1, 'Ledger lock spanning owner', 'business', NULL)`,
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
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
      [OWNER_ID],
    );
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );

    await client.query('BEGIN');
    try {
      await insertFixture(client, fixture, OWNER_ID);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(reset);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwner();
  await db.close();
});

type StoredRecord = {
  id: string;
  invoice_date: string;
  value_date: string;
  locked: boolean;
  debit_entity1: string | null;
  credit_entity1: string | null;
  debit_local_amount1: string;
  credit_local_amount1: string;
};

const storedRecords = (chargeId: string) =>
  rows<StoredRecord>(
    `SELECT id, invoice_date::text AS invoice_date, value_date::text AS value_date, locked,
            debit_entity1, credit_entity1, debit_local_amount1, credit_local_amount1
     FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1 ORDER BY invoice_date, id`,
    [chargeId],
  );

/** Stores the charge's ledger from its current rows, with no lock in the way. */
async function storeLedger(chargeId: string) {
  const generated = await ledgerGenerationByCharge(
    await loadCharge(chargeId),
    { insertLedgerRecordsIfNotExists: true },
    newLedgerContext() as never,
    {} as never,
  );
  expect(generated && 'message' in generated ? generated.message : null).toBeNull();
}

const status = async (chargeId: string) =>
  getChargeLedgerValidationStatus(
    await loadCharge(chargeId),
    newLedgerContext() as never,
    {} as never,
  );

type RegenerateResult = {
  __typename: string;
  message?: string;
  validate?: { errors: string[] };
};

async function regenerate(chargeId: string): Promise<RegenerateResult> {
  const result = await graphql(
    /* GraphQL */ `
      mutation ($chargeIds: [UUID!]!) {
        regenerateLedgerRecords(chargeIds: $chargeIds) {
          __typename
          ... on CommonError {
            message
          }
          ... on Ledger {
            validate {
              errors
            }
          }
        }
      }
    `,
    { chargeIds: [chargeId] },
  );
  expect(result.errors).toBeUndefined();
  return (result.data!.regenerateLedgerRecords as RegenerateResult[])[0]!;
}

describe('locking a year (step 8 of the annual audit)', () => {
  const ALL_CHARGES = [LOCKED_CHARGE, SPANNING_CHARGE, LOCK_DAY_CHARGE, UNBOOKED_CHARGE];

  const lock = (date: string, overrideReason?: string) =>
    graphql(
      /* GraphQL */ `
        mutation ($date: TimelessDate!, $overrideReason: String) {
          lockLedgerRecords(date: $date, overrideReason: $overrideReason)
        }
      `,
      { date, overrideReason },
    );

  type Readiness = {
    canLock: boolean;
    currentLock: string | null;
    checkedChargesCount: number;
    blockers: { reason: string; charge: { id: string } }[];
  };

  async function readiness(date: string): Promise<Readiness> {
    const result = await graphql(
      /* GraphQL */ `
        query ($date: TimelessDate!) {
          ledgerLockReadiness(date: $date) {
            canLock
            currentLock
            checkedChargesCount
            blockers {
              reason
              charge {
                id
              }
            }
          }
        }
      `,
      { date },
    );
    expect(result.errors).toBeUndefined();
    return result.data!.ledgerLockReadiness as Readiness;
  }

  const storedLock = async () =>
    (
      await rows<{ ledger_lock: string | null }>(
        `SELECT ledger_lock::text AS ledger_lock FROM ${qualifyTable('businesses_admin')} WHERE id = $1`,
        [OWNER_ID],
      )
    )[0]?.ledger_lock ?? null;

  const lockAuditDetails = async () =>
    (
      await rows<{ details: Record<string, unknown> }>(
        `SELECT details FROM ${qualifyTable('audit_logs')}
         WHERE business_id = $1 AND action = 'LEDGER_LOCKED' ORDER BY created_at DESC LIMIT 1`,
        [OWNER_ID],
      )
    )[0]?.details;

  const setDocument = (documentId: string, fields: { serial?: string; amount?: number }) =>
    withSuperuserClient(client =>
      client.query(
        `UPDATE ${qualifyTable('documents')}
         SET serial_number = COALESCE($2, serial_number), total_amount = COALESCE($3, total_amount)
         WHERE id = $1`,
        [documentId, fields.serial ?? null, fields.amount ?? null],
      ),
    );

  const OPEN_YEAR_PAYMENT_OF = [
    [SPANNING_TRANSACTION, SPANNING_CHARGE],
    [LOCK_DAY_TRANSACTION, LOCK_DAY_CHARGE],
    [UNBOOKED_TRANSACTION, UNBOOKED_CHARGE],
  ] as const;

  /**
   * Every charge of the fixture paid (the three invoices of late 2024 in January 2025) and its
   * ledger stored as generated. `unpaid` leaves one invoice without its payment.
   */
  async function storeAllLedgers(unpaid?: string) {
    for (const [transactionId, chargeId] of OPEN_YEAR_PAYMENT_OF) {
      if (chargeId !== unpaid) {
        await insertPayment(transactionId, chargeId, '2025-01-10');
      }
    }
    for (const chargeId of ALL_CHARGES) {
      await storeLedger(chargeId);
    }
  }

  it('locks when every charge up to the date has its ledger as generated', async () => {
    await storeAllLedgers();

    expect(await readiness(LOCK_DATE)).toEqual({
      canLock: true,
      currentLock: null,
      checkedChargesCount: 4,
      blockers: [],
    });
    const result = await lock(LOCK_DATE);

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ lockLedgerRecords: true });
    expect(await storedLock()).toBe(LOCK_DATE);
    expect(await lockAuditDetails()).toEqual({ from: null, to: LOCK_DATE });
    expect((await storedRecords(SPANNING_CHARGE)).map(record => record.locked)).toEqual([
      true,
      false,
    ]);
  });

  it('is refused, naming the charges, while one has no ledger, a stale one or a failing one', async () => {
    await storeAllLedgers();
    // no ledger
    await withSuperuserClient(client =>
      client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
        UNBOOKED_CHARGE,
      ]),
    );
    // stale: the invoice changed after its ledger was stored
    await setDocument(SPANNING_DOCUMENT, { serial: 'LLS-2-EDITED' });
    // failing: the invoice no longer matches its payment, so the charge does not balance
    await setDocument(LOCKED_DOCUMENT, { amount: 234 });

    const expected = [
      { charge: { id: UNBOOKED_CHARGE }, reason: 'NO_LEDGER' },
      { charge: { id: SPANNING_CHARGE }, reason: 'STALE_LEDGER' },
      { charge: { id: LOCKED_CHARGE }, reason: 'GENERATION_FAILED' },
    ].sort((a, b) => a.charge.id.localeCompare(b.charge.id));
    const check = await readiness(LOCK_DATE);
    expect(check.canLock).toBe(false);
    expect(check.blockers).toEqual(expected);

    const result = await lock(LOCK_DATE);

    expect(result.errors).toHaveLength(1);
    expect(result.errors![0]!.message).toMatch(
      /cannot be locked until 2024-12-31: 3 charge\(s\).*1 with no ledger, 1 whose ledger differs.*1 whose ledger fails/,
    );
    expect(result.errors![0]!.extensions).toMatchObject({
      code: 'LEDGER_LOCK_BLOCKED',
      blockersCount: 3,
      chargeIds: expected.map(({ charge }) => charge.id),
    });
    expect(await storedLock()).toBeNull();
    expect((await storedRecords(LOCK_DAY_CHARGE)).some(record => record.locked)).toBe(false);
    expect(await lockAuditDetails()).toBeUndefined();
  });

  it('locks anyway with a written reason, which the audit entry keeps with the charges', async () => {
    await storeAllLedgers();
    await setDocument(SPANNING_DOCUMENT, { serial: 'LLS-2-EDITED' });

    expect((await lock(LOCK_DATE, '   ')).errors).toHaveLength(1);
    expect(await storedLock()).toBeNull();

    const result = await lock(LOCK_DATE, ' the supplier re-issued the invoice; filed as is ');

    expect(result.errors).toBeUndefined();
    expect(await storedLock()).toBe(LOCK_DATE);
    expect(await lockAuditDetails()).toEqual({
      from: null,
      to: LOCK_DATE,
      override: {
        reason: 'the supplier re-issued the invoice; filed as is',
        blockersCount: 1,
        blockers: [{ chargeId: SPANNING_CHARGE, reason: 'STALE_LEDGER' }],
      },
    });
  });

  it('is refused for a year-end charge that is still an estimate, unless with a reason', async () => {
    await storeAllLedgers();
    const register = (kind: string) =>
      withSuperuserClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable('year_end_financial_charges')} (owner_id, kind, period, charge_id)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (charge_id) DO UPDATE SET kind = EXCLUDED.kind`,
          [OWNER_ID, kind, LOCK_DATE, LOCK_DAY_CHARGE],
        ),
      );
    await register('DEPRECIATION');
    try {
      // the year is over and nothing the charge needs is missing: a charge like any other
      expect((await readiness(LOCK_DATE)).blockers).toEqual([]);

      // on the last day of the year its ledger is what a generation produces, and an estimate
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-12-31T10:00:00Z') });
      const estimate = [{ charge: { id: LOCK_DAY_CHARGE }, reason: 'ESTIMATE' }];
      expect((await readiness(LOCK_DATE)).blockers).toEqual(estimate);
      expect((await lock(LOCK_DATE)).errors![0]!.message).toContain(
        '1 year-end charge(s) still an estimate',
      );
      expect(await storedLock()).toBeNull();
      vi.useRealTimers();

      // after the year too while data it needs is missing: no corporate tax rate is stored
      await register('TAX_EXPENSES');
      expect((await readiness(LOCK_DATE)).blockers).toEqual(estimate);

      expect((await lock(LOCK_DATE, 'filed on the estimate')).errors).toBeUndefined();
      expect(await storedLock()).toBe(LOCK_DATE);
      expect(await lockAuditDetails()).toMatchObject({
        override: { blockers: [{ chargeId: LOCK_DAY_CHARGE, reason: 'ESTIMATE' }] },
      });
    } finally {
      vi.useRealTimers();
      await withSuperuserClient(client =>
        client.query(
          `DELETE FROM ${qualifyTable('year_end_financial_charges')} WHERE owner_id = $1`,
          [OWNER_ID],
        ),
      );
    }
  });

  it('is not blocked by a record still missing after the date', async () => {
    await storeAllLedgers(SPANNING_CHARGE);
    // the payment of January 2025 has no record yet, and the year being locked is 2024
    await insertPayment(SPANNING_TRANSACTION, SPANNING_CHARGE, '2025-01-10');
    expect(await status(SPANNING_CHARGE)).toBe('DIFF');

    const result = await lock(LOCK_DATE);

    expect(result.errors).toBeUndefined();
    expect(await storedLock()).toBe(LOCK_DATE);
    // and the next lock, which reaches the payment, is blocked by it
    expect((await readiness('2025-12-31')).blockers).toEqual([
      { charge: { id: SPANNING_CHARGE }, reason: 'STALE_LEDGER' },
    ]);
  });

  it('is blocked by an invoice that was never paid: its charge does not balance', async () => {
    await storeAllLedgers(UNBOOKED_CHARGE);

    expect((await readiness(LOCK_DATE)).blockers).toEqual([
      { charge: { id: UNBOOKED_CHARGE }, reason: 'GENERATION_FAILED' },
    ]);
  });

  it('is blocked by a correction a locked charge still has to post, until it is regenerated', async () => {
    await storeAllLedgers();
    expect((await lock(LOCK_DATE)).errors).toBeUndefined();
    // an invoice of the locked year is edited after the lock: regenerating would post a correction
    // on the first open day, which is inside the year about to be locked
    await setDocument(SPANNING_DOCUMENT, { serial: 'LLS-2-EDITED' });

    expect(await readiness('2025-12-31')).toEqual({
      canLock: false,
      currentLock: LOCK_DATE,
      // the charge wholly before the lock date is not checked again
      checkedChargesCount: 3,
      blockers: [{ charge: { id: SPANNING_CHARGE }, reason: 'STALE_LEDGER' }],
    });
    expect((await lock('2025-12-31')).errors).toHaveLength(1);

    expect((await regenerate(SPANNING_CHARGE)).__typename).toBe('Ledger');

    expect((await readiness('2025-12-31')).blockers).toEqual([]);
    expect((await lock('2025-12-31')).errors).toBeUndefined();
    expect(await storedLock()).toBe('2025-12-31');
  });
});
