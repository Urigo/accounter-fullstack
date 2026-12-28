import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import z from 'zod';
import otsarHahayalConversions from '../actions/2026-12-27T16-00-00.otsar-hahayal-conversions.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_otsar_conversions_${Date.now()}`;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

/* All ids, account numbers, dates and amounts are made up. */
const OWNER = id(1);
const ACCOUNT_ID = id(11);
const OTHER_ACCOUNT_ID = id(12);
const ACCOUNT = 111_222;
const OTHER_ACCOUNT = 333_444;
const BRANCH = 100;

const CONVERSION = 'המרת מט"ח';
const CONVERSION_AT_AGREED_RATE = 'המרת מט"ח בשער מוסכם';

type IlsRow = {
  date: string;
  description: string;
  credit?: number;
  debit?: number;
  reference?: number;
  account?: number;
};

type ForeignRow = {
  date: string;
  description: string;
  currency?: string;
  credit?: number;
  debit?: number;
  reference?: string;
  account?: number;
};

const Transaction = z.object({
  charge_id: z.string(),
  charge_type: z.string().nullable(),
  currency: z.string(),
  amount: z.string(),
  is_fee: z.boolean(),
});

describe('Otsar Hahayal conversions migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the Otsar Hahayal conversions migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runMigrations({
      slonik: testPool,
      migrations: [...MIGRATIONS],
      runTo: otsarHahayalConversions.name,
    });

    await testPool.transaction(async connection => {
      // Skip the foreign keys and the triggers of the reference data, and RLS.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
        VALUES (${OWNER}, 'owner', 'business', ${OWNER})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${OWNER}, ${OWNER})
      `);
      for (const [accountId, accountNumber] of [
        [ACCOUNT_ID, ACCOUNT],
        [OTHER_ACCOUNT_ID, OTHER_ACCOUNT],
      ] as const) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner, owner_id)
          VALUES (${accountId}, ${String(accountNumber)}, 'BANK_ACCOUNT', ${OWNER}, ${OWNER})
        `);
      }
    });
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      try {
        await rootPool.query(sql.unsafe`
          SELECT pg_terminate_backend(pg_stat_activity.pid)
          FROM pg_stat_activity
          WHERE pg_stat_activity.datname = ${TEST_DB_NAME}
            AND pid <> pg_backend_pid();
        `);
        await rootPool.query(sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])}`);
      } catch (e) {
        console.error('Failed to cleanup test database', e);
      }
      await rootPool.end();
    }
  });

  beforeEach(async () => {
    await testPool.query(sql.unsafe`
      TRUNCATE accounter_schema.transactions,
        accounter_schema.charges,
        accounter_schema.transactions_raw_list,
        accounter_schema.otsar_hahayal_ils_account_transactions,
        accounter_schema.otsar_hahayal_foreign_account_transactions
      CASCADE
    `);
  });

  /** Inserts a shekel account row as the scraper does, with the insert trigger on. */
  async function insertIls(row: IlsRow) {
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.otsar_hahayal_ils_account_transactions (
        owner_id, account_number, account_type, branch_number, action_code, bfb_source,
        closing_balance, correspondent_account, correspondent_account_type, correspondent_bank,
        correspondent_branch, credit_amount, customer_name, date_of_business_day,
        date_of_registration, debit_amount, depositor_id, description, drill_down_url,
        first_transaction_of_day, last_transaction_of_day, name, opening_balance,
        operation_source, reference, salary_ind, transaction_source, transaction_reason
      ) VALUES (
        ${OWNER}, ${row.account ?? ACCOUNT}, 1, ${BRANCH}, 0, '1',
        0, 0, 0, 0,
        0, ${row.credit ?? 0}, '', ${row.date}::date,
        ${row.date}::date, ${row.debit ?? 0}, 0, ${row.description}, '',
        false, false, '', 0,
        '', ${row.reference ?? 1}, 0, '', ''
      )
    `);
  }

  /** Inserts a foreign currency account row as the scraper does, with the insert trigger on. */
  async function insertForeign(row: ForeignRow) {
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.otsar_hahayal_foreign_account_transactions (
        owner_id, account, branch, account_type, currency, opening_balance, balance, value_date,
        credit, debit, description, reference, date
      ) VALUES (
        ${OWNER}, ${row.account ?? ACCOUNT}, ${BRANCH}, 'foreign', ${row.currency ?? 'USD'}, 0, 0,
        ${row.date}::date, ${row.credit ?? 0}, ${row.debit ?? 0}, ${row.description},
        ${row.reference ?? '0'}, ${row.date}::date
      )
    `);
  }

  const readTransactions = () =>
    testPool.any(
      sql.type(Transaction)`
        SELECT t.charge_id, c.type::text AS charge_type, t.currency::text, t.amount::text, t.is_fee
        FROM accounter_schema.transactions t
        JOIN accounter_schema.charges c ON c.id = t.charge_id
        ORDER BY t.currency, t.amount
      `,
    );

  const chargeCount = async () =>
    new Set((await readTransactions()).map(transaction => transaction.charge_id)).size;

  it('puts the two sides of a conversion in one CONVERSION charge, shekel side first', async () => {
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 3500, reference: 42 });
    await insertForeign({
      date: '2025-03-10',
      description: CONVERSION_AT_AGREED_RATE,
      debit: 1000,
    });

    const transactions = await readTransactions();
    expect(transactions).toMatchObject([
      { currency: 'ILS', amount: '3500', charge_type: 'CONVERSION', is_fee: false },
      { currency: 'USD', amount: '-1000', charge_type: 'CONVERSION', is_fee: false },
    ]);
    expect(transactions[0].charge_id).toBe(transactions[1].charge_id);
    const charges = await testPool.oneFirst(
      sql.unsafe`SELECT count(*)::int FROM accounter_schema.charges`,
    );
    expect(charges).toBe(1);
  });

  it('puts them in one charge when the foreign side comes in first', async () => {
    await insertForeign({ date: '2025-03-10', description: CONVERSION, credit: 1000 });
    await insertIls({ date: '2025-03-10', description: CONVERSION, debit: 3500 });

    const transactions = await readTransactions();
    expect(transactions).toMatchObject([
      { currency: 'ILS', amount: '-3500', charge_type: 'CONVERSION' },
      { currency: 'USD', amount: '1000', charge_type: 'CONVERSION' },
    ]);
    expect(await chargeCount()).toBe(1);
  });

  it('pairs a conversion between two foreign currencies', async () => {
    await insertForeign({ date: '2025-03-10', description: CONVERSION, debit: 1000 });
    await insertForeign({
      date: '2025-03-10',
      description: CONVERSION,
      currency: 'EUR',
      credit: 900,
      reference: '7',
    });

    expect(await chargeCount()).toBe(1);
  });

  it('leaves two conversions of one day apart, each typed CONVERSION', async () => {
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 3500, reference: 42 });
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 7000, reference: 43 });
    await insertForeign({ date: '2025-03-10', description: CONVERSION, debit: 1000 });
    await insertForeign({
      date: '2025-03-10',
      description: CONVERSION,
      debit: 2000,
      reference: '7',
    });

    const transactions = await readTransactions();
    expect(transactions.map(transaction => transaction.charge_type)).toEqual(
      Array.from({ length: 4 }, () => 'CONVERSION'),
    );
    expect(await chargeCount()).toBe(4);
  });

  it('keeps a second conversion out of a charge that has both sides already', async () => {
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 3500, reference: 42 });
    await insertForeign({ date: '2025-03-10', description: CONVERSION, debit: 1000 });
    await insertForeign({
      date: '2025-03-10',
      description: CONVERSION,
      debit: 2000,
      reference: '7',
    });
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 7000, reference: 43 });

    const transactions = await readTransactions();
    const chargeOf = (amount: string) =>
      transactions.find(transaction => transaction.amount === amount)!.charge_id;
    expect(await chargeCount()).toBe(2);
    expect(chargeOf('3500')).toBe(chargeOf('-1000'));
    expect(chargeOf('7000')).toBe(chargeOf('-2000'));
  });

  it.each([
    ['on another day', { date: '2025-03-11', debit: 1000 }],
    ['in the same direction', { date: '2025-03-10', credit: 1000 }],
    ['of another account', { date: '2025-03-10', debit: 1000, account: OTHER_ACCOUNT }],
  ])('does not pair a foreign side %s', async (_case, foreign) => {
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 3500 });
    await insertForeign({ description: CONVERSION, ...foreign });

    const transactions = await readTransactions();
    expect(transactions.map(transaction => transaction.charge_type)).toEqual([
      'CONVERSION',
      'CONVERSION',
    ]);
    expect(await chargeCount()).toBe(2);
  });

  it('does not pair two shekel rows', async () => {
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 3500, reference: 42 });
    await insertIls({ date: '2025-03-10', description: CONVERSION, debit: 3500, reference: 43 });

    expect(await chargeCount()).toBe(2);
  });

  it('leaves other rows and conversion fees as common charges of their own', async () => {
    await insertIls({ date: '2025-03-10', description: 'העברה', credit: 3500, reference: 42 });
    await insertIls({ date: '2025-03-10', description: 'עמלת מטח', debit: 20, reference: 43 });
    await insertForeign({ date: '2025-03-10', description: 'העברה', debit: 1000 });

    const transactions = await readTransactions();
    expect(transactions).toMatchObject([
      { amount: '-20', charge_type: null, is_fee: true },
      { amount: '3500', charge_type: null, is_fee: false },
      { amount: '-1000', charge_type: null, is_fee: false },
    ]);
    expect(await chargeCount()).toBe(3);
  });

  it('does not pair a conversion with a charge whose type was changed', async () => {
    await insertIls({ date: '2025-03-10', description: CONVERSION, credit: 3500 });
    await testPool.query(sql.unsafe`UPDATE accounter_schema.charges SET type = NULL`);
    await insertForeign({ date: '2025-03-10', description: CONVERSION, debit: 1000 });

    expect(await chargeCount()).toBe(2);
  });
});
