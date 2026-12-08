import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestDb, connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  ensureBusinessForEntity,
  ensureFinancialEntity,
} from '../../../../__tests__/helpers/seed-helpers.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import {
  createTestBusiness,
  removeAccountsOf,
  setUpAccount,
  unusedNumber,
} from '../../../scraper-ingestion/providers/__tests__/financial-accounts.fixtures.js';
import { TransferOrdersProvider } from '../transfer-orders.provider.js';

/**
 * Linking transfer orders to the transactions of their account statement rows.
 *
 * Other suites switch the Poalim insert triggers off and on while they run, and every suite shares
 * one database. So each case runs in a transaction of its own that switches the foreign trigger off
 * (the lock keeps the others waiting), writes the statement row and its transaction by hand, links
 * on the same connection, and rolls everything back.
 */

let pool: Pool;
let provider: TransferOrdersProvider;
let ownerId: string;
let accountId: string;
let accountNumber: number;
const BRANCH = 600;

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  const auth = {
    getAuthContext: () => Promise.resolve(null),
  } as unknown as AuthContextProvider;
  provider = new TransferOrdersProvider(new TenantAwareDBClient(new DBProvider(pool), auth));
  ownerId = await createTestBusiness(pool, 'transfer-orders-test-owner');
  accountNumber = await unusedNumber(pool, 6);
  accountId = await setUpAccount(pool, {
    accountNumber,
    type: 'BANK_ACCOUNT',
    ownerId,
    bankNumber: 12,
    branchNumber: BRANCH,
  });
});

afterAll(async () => {
  await removeAccountsOf(pool, ownerId);
  await closeTestDb();
});

async function inRolledBackTransaction(fn: (client: PoolClient) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'ALTER TABLE accounter_schema.poalim_foreign_account_transactions DISABLE TRIGGER ALL',
    );
    await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** A foreign statement row with its charge and transaction, as the insert trigger makes them. */
async function insertStatementRow(
  client: PoolClient,
  row: { reference: number; amount: number; currency: string; date: string; eventNumber: number },
): Promise<string> {
  const {
    rows: [foreign],
  } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_foreign_account_transactions (
       executing_date, formatted_executing_date, value_date, formatted_value_date, original_system_id,
       activity_description, event_amount, currency, current_balance, reference_catenated_number,
       reference_number, currency_rate, rate_fixing_code, contra_currency_code, event_activity_type_code,
       transaction_type, rate_fixing_short_description, currency_long_description, activity_type_code,
       event_number, validity_date, comment_existence_switch, contra_bank_number, contra_branch_number,
       contra_account_number, original_event_key, data_group_code, currency_swift_code, bank_number,
       branch_number, account_number
     ) VALUES (
       $1::date, $1::text, $1::date, $1::text, 0, 'TRANSFER', $2, $3::text::accounter_schema.currency,
       0, 0, $4, 0, 0, 0, 2, 'REGULAR', '', '', 0, $5, $1::date,
       B'0', 0, 0, 0, B'0', B'0', $3::text, 12, $6, $7
     ) RETURNING id`,
    [
      row.date,
      row.amount,
      row.currency,
      row.reference,
      row.eventNumber,
      BRANCH,
      accountNumber,
    ],
  );
  const {
    rows: [raw],
  } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.transactions_raw_list (poalim_foreign_id) VALUES ($1) RETURNING id`,
    [foreign.id],
  );
  const {
    rows: [charge],
  } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id`,
    [ownerId],
  );
  const {
    rows: [transaction],
  } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.transactions (
       account_id, charge_id, source_id, currency, event_date, amount, current_balance,
       source_reference, source_origin, origin_key, owner_id
     ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7, 'POALIM', $8, $9) RETURNING id`,
    [
      accountId,
      charge.id,
      raw.id,
      row.currency,
      row.date,
      -row.amount,
      String(row.reference),
      foreign.id,
      ownerId,
    ],
  );
  return transaction.id;
}

async function insertOrder(
  client: PoolClient,
  order: {
    orderNumber: number;
    serial: string | null;
    amount: number;
    currency: string;
    debitDate: string;
    status?: string;
  },
): Promise<string> {
  const {
    rows: [inserted],
  } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_foreign_transfer_orders (
       owner_id, bank_number, branch_number, account_number, order_number, status_code,
       beneficiary_name, amount, currency, event_serial_id, debit_date, raw_summary
     ) VALUES ($1, 12, $2, $3, $4, $5, 'Example Supplier GmbH', $6, $7, $8, $9, '{}')
     RETURNING id`,
    [
      ownerId,
      BRANCH,
      accountNumber,
      order.orderNumber,
      order.status ?? '06',
      order.amount,
      order.currency,
      order.serial,
      order.debitDate,
    ],
  );
  return inserted.id;
}

describe('TransferOrdersProvider.linkTransferOrdersToTransactions', () => {
  it('links an order to the statement row its serial, amount and currency point to', async () => {
    await inRolledBackTransaction(async client => {
      const transactionId = await insertStatementRow(client, {
        reference: 12345,
        amount: 1234.5,
        currency: 'EUR',
        date: '2026-01-07',
        eventNumber: 1,
      });
      const orderId = await insertOrder(client, {
        orderNumber: 1,
        serial: '000000012345',
        amount: 1234.5,
        currency: 'EUR',
        debitDate: '2026-01-05',
      });

      const linked = await provider.linkTransferOrdersToTransactions(ownerId, client);
      expect(linked).toEqual([{ id: orderId, transaction_id: transactionId }]);

      // linking again finds nothing new
      expect(await provider.linkTransferOrdersToTransactions(ownerId, client)).toEqual([]);
    });
  });

  it('matches a reference with a leading zero', async () => {
    await inRolledBackTransaction(async client => {
      const transactionId = await insertStatementRow(client, {
        reference: 1234,
        amount: 50,
        currency: 'USD',
        date: '2026-02-02',
        eventNumber: 2,
      });
      await insertOrder(client, {
        orderNumber: 2,
        serial: '000000001234',
        amount: 50,
        currency: 'USD',
        debitDate: '2026-02-02',
      });
      const linked = await provider.linkTransferOrdersToTransactions(ownerId, client);
      expect(linked.map(row => row.transaction_id)).toEqual([transactionId]);
    });
  });

  it('does not link when the amount, currency or dates disagree', async () => {
    await inRolledBackTransaction(async client => {
      await insertStatementRow(client, {
        reference: 22222,
        amount: 100,
        currency: 'EUR',
        date: '2026-03-20',
        eventNumber: 3,
      });
      await insertOrder(client, {
        orderNumber: 3,
        serial: '000000022222',
        amount: 101,
        currency: 'EUR',
        debitDate: '2026-03-20',
      });
      await insertOrder(client, {
        orderNumber: 4,
        serial: '000000022222',
        amount: 100,
        currency: 'USD',
        debitDate: '2026-03-20',
      });
      // statement row more than a week after the debit date
      await insertOrder(client, {
        orderNumber: 5,
        serial: '000000022222',
        amount: 100,
        currency: 'EUR',
        debitDate: '2026-03-01',
      });
      expect(await provider.linkTransferOrdersToTransactions(ownerId, client)).toEqual([]);
    });
  });

  it('leaves cancelled orders and orders without a serial unlinked', async () => {
    await inRolledBackTransaction(async client => {
      await insertStatementRow(client, {
        reference: 33333,
        amount: 10,
        currency: 'EUR',
        date: '2026-04-01',
        eventNumber: 4,
      });
      await insertOrder(client, {
        orderNumber: 6,
        serial: '000000033333',
        amount: 10,
        currency: 'EUR',
        debitDate: '2026-04-01',
        status: '08',
      });
      await insertOrder(client, {
        orderNumber: 7,
        serial: null,
        amount: 10,
        currency: 'EUR',
        debitDate: '2026-04-01',
      });
      expect(await provider.linkTransferOrdersToTransactions(ownerId, client)).toEqual([]);
    });
  });

  it('does not guess between two statement rows that fit one order', async () => {
    await inRolledBackTransaction(async client => {
      for (const eventNumber of [5, 6]) {
        await insertStatementRow(client, {
          reference: 44444,
          amount: 20,
          currency: 'EUR',
          date: '2026-05-04',
          eventNumber,
        });
      }
      await insertOrder(client, {
        orderNumber: 8,
        serial: '000000044444',
        amount: 20,
        currency: 'EUR',
        debitDate: '2026-05-04',
      });
      expect(await provider.linkTransferOrdersToTransactions(ownerId, client)).toEqual([]);
    });
  });

  it('does not link two orders to one statement row', async () => {
    await inRolledBackTransaction(async client => {
      await insertStatementRow(client, {
        reference: 55555,
        amount: 30,
        currency: 'EUR',
        date: '2026-06-01',
        eventNumber: 7,
      });
      for (const orderNumber of [9, 10]) {
        await insertOrder(client, {
          orderNumber,
          serial: '000000055555',
          amount: 30,
          currency: 'EUR',
          debitDate: '2026-06-01',
        });
      }
      expect(await provider.linkTransferOrdersToTransactions(ownerId, client)).toEqual([]);
    });
  });
});

describe('TransferOrdersProvider.fillSavedBeneficiaryBusinessesFromHistory', () => {
  async function insertBeneficiary(client: PoolClient, beneficiaryId: string): Promise<string> {
    const {
      rows: [inserted],
    } = await client.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_foreign_transfer_beneficiaries (
         owner_id, bank_number, branch_number, account_number, beneficiary_id, name, raw
       ) VALUES ($1, 12, $2, $3, $4, 'EXAMPLE SUPPLIER GMBH', '{}')
       RETURNING id`,
      [ownerId, BRANCH, accountNumber, beneficiaryId],
    );
    return inserted.id;
  }

  /** A transfer to the saved beneficiary, already linked to a transaction of the given counterparty. */
  async function insertAssignedTransfer(
    client: PoolClient,
    beneficiaryId: string,
    businessId: string,
    eventNumber: number,
  ) {
    const transactionId = await insertStatementRow(client, {
      reference: 60_000 + eventNumber,
      amount: 10,
      currency: 'EUR',
      date: '2026-07-01',
      eventNumber,
    });
    await client.query(`UPDATE accounter_schema.transactions SET business_id = $2 WHERE id = $1`, [
      transactionId,
      businessId,
    ]);
    const orderId = await insertOrder(client, {
      orderNumber: 100 + eventNumber,
      serial: null,
      amount: 10,
      currency: 'EUR',
      debitDate: '2026-07-01',
    });
    await client.query(
      `UPDATE accounter_schema.poalim_foreign_transfer_orders
       SET beneficiary_id = $2, transaction_id = $3 WHERE id = $1`,
      [orderId, beneficiaryId, transactionId],
    );
  }

  it('sets the business all assigned transfers to the beneficiary agree on', async () => {
    await inRolledBackTransaction(async client => {
      const beneficiaryRow = await insertBeneficiary(client, '123');
      // the order pads the id with zeros, the saved beneficiaries list does not
      await insertAssignedTransfer(client, '000123', ownerId, 11);
      await insertAssignedTransfer(client, '000123', ownerId, 12);

      const filled = await provider.fillSavedBeneficiaryBusinessesFromHistory(ownerId, client);
      expect(filled).toEqual([
        { id: beneficiaryRow, name: 'EXAMPLE SUPPLIER GMBH', business_id: ownerId },
      ]);
    });
  });

  it('leaves a beneficiary whose transfers went to different businesses', async () => {
    await inRolledBackTransaction(async client => {
      // created in the rolled-back transaction, so nothing is left behind
      const { id: otherBusiness } = await ensureFinancialEntity(client, {
        name: 'transfer-orders-test-other',
        type: 'business',
        ownerId,
      });
      await ensureBusinessForEntity(client, otherBusiness, { ownerId });
      await insertBeneficiary(client, '456');
      await insertAssignedTransfer(client, '456', ownerId, 21);
      await insertAssignedTransfer(client, '456', otherBusiness, 22);

      expect(await provider.fillSavedBeneficiaryBusinessesFromHistory(ownerId, client)).toEqual([]);
    });
  });
});
