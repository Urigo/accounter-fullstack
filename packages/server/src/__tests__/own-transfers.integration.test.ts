import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import type { AdminContextProvider } from '../modules/admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
import { buildOwnTransferPlans } from '../modules/manual-automations/helpers/merge-own-transfers.helper.js';
import { ManualAutomationsProvider } from '../modules/manual-automations/providers/manual-automations.provider.js';
import { DocumentsProvider } from '../modules/documents/providers/documents.provider.js';
import { OwnTransfersProvider } from '../modules/transactions/providers/own-transfers.provider.js';
import { TransactionsProvider } from '../modules/transactions/providers/transactions.provider.js';
import { TestDatabase } from './helpers/db-setup.js';

/** The queries behind the own-transfer and invoice-number suggestions, on a made-up company. */

const OWNER_ID = makeUUID('business', 'own-transfers-owner');
const CUSTOMER_ID = makeUUID('business', 'own-transfers-customer');
const WALLET_BUSINESS_ID = makeUUID('business', 'own-transfers-wallet');
const BANK_BUSINESS_ID = makeUUID('business', 'own-transfers-bank');
const WALLET_ACCOUNT = 'own-transfers-wallet';
const BANK_ACCOUNT = 'own-transfers-bank';

let database: TestDatabase;

beforeAll(async () => {
  database = new TestDatabase();
  await database.connect();
});

afterAll(async () => {
  await database.close();
});

describe('own transfer and invoice lookups', () => {
  let client: PoolClient;
  let nextId = 0;

  const inTransaction = (name: string, test: () => Promise<void>) =>
    it(name, () =>
      database.withTransaction(async transactionClient => {
        client = transactionClient;
        await seedCompany();
        await test();
      }),
    );

  beforeEach(() => {
    nextId = 0;
  });

  async function seedCompany() {
    for (const [id, name] of [
      [OWNER_ID, 'Example Software Ltd.'],
      [CUSTOMER_ID, 'Customer Co'],
    ]) {
      await client.query(
        `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
         VALUES ($1, $2, 'business', NULL)`,
        [id, name],
      );
      await client.query(
        'INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)',
        [id, OWNER_ID],
      );
    }
    for (const accountNumber of [WALLET_ACCOUNT, BANK_ACCOUNT]) {
      await client.query(
        `INSERT INTO accounter_schema.financial_accounts (account_number, account_name, type, owner, owner_id)
         VALUES ($1, $1, 'BANK_ACCOUNT', $2, $2)`,
        [accountNumber, OWNER_ID],
      );
    }
  }

  /** Inserts an activity row, and returns the transaction its trigger made. */
  async function insertActivity(
    accountNumber: string,
    row: { amount: number; date: string; description: string; currency?: string },
  ): Promise<{ id: string; owner_id: string; charge_id: string; amount: string; source_origin: string }> {
    nextId += 1;
    const { rows: inserted } = await client.query<{ id: string }>(
      `INSERT INTO accounter_schema.payoneer_transactions
         (owner_id, account_id, transaction_id, activity_type, activity_date, currency, amount, description)
       VALUES ($1, $2, $3, 1, $4, $5, $6, $7)
       RETURNING id`,
      [
        OWNER_ID,
        accountNumber,
        String(nextId),
        `${row.date}T10:00:00Z`,
        row.currency ?? 'USD',
        row.amount,
        row.description,
      ],
    );
    const { rows } = await client.query(
      'SELECT * FROM accounter_schema.transactions WHERE origin_key = $1',
      [inserted[0].id],
    );
    return rows[0];
  }

  const withdraw = (amount: number, date: string) =>
    insertActivity(WALLET_ACCOUNT, { amount: -amount, date, description: 'Withdrawal to bank' });

  /** A bank row. It goes in through the same table, as the bank's own has dozens of columns. */
  async function deposit(row: Parameters<typeof insertActivity>[1]) {
    const transaction = await insertActivity(BANK_ACCOUNT, row);
    await client.query(
      "UPDATE accounter_schema.transactions SET source_origin = 'POALIM' WHERE id = $1",
      [transaction.id],
    );
    return { ...transaction, source_origin: 'POALIM' };
  }

  const createProvider = () =>
    new OwnTransfersProvider(
      client as unknown as TenantAwareDBClient,
      {
        getVerifiedAdminContext: async () => ({
          financialAccounts: {
            payoneerBusinessId: WALLET_BUSINESS_ID,
            poalimBusinessId: BANK_BUSINESS_ID,
          },
        }),
      } as unknown as AdminContextProvider,
    );

  inTransaction('pairs a withdrawal with the deposit it arrived as, less the bank fee', async () => {
    const withdrawal = await withdraw(980, '2024-03-04');
    const arrived = await deposit({
      amount: 972.5,
      date: '2024-03-06',
      description: 'Transfer 1/EXAMPLE SOF',
    });
    const provider = createProvider();

    expect(await provider.suggestCounterparty(withdrawal)).toBe(BANK_BUSINESS_ID);
    expect(await provider.suggestCounterparty(arrived)).toBe(WALLET_BUSINESS_ID);
    expect(await provider.getMatchesByChargeIds(OWNER_ID, [withdrawal.charge_id])).toEqual(
      new Map([[withdrawal.charge_id, [{ chargeId: arrived.charge_id, confidenceScore: 0.95 }]]]),
    );

    await client.query('UPDATE accounter_schema.transactions SET charge_id = $1 WHERE id = $2', [
      withdrawal.charge_id,
      arrived.id,
    ]);
    expect(await provider.suggestCounterparty(arrived)).toBe(WALLET_BUSINESS_ID);
    expect(await provider.getMatchesByChargeIds(OWNER_ID, [withdrawal.charge_id])).toEqual(
      new Map([[withdrawal.charge_id, []]]),
    );
  });

  inTransaction('does not pair a deposit that only looks similar', async () => {
    const withdrawal = await withdraw(980, '2024-03-04');
    const own = 'Transfer EXAMPLE SOFTWA';
    for (const row of [
      { amount: 980, date: '2024-03-04', description: 'Transfer CUSTOMER CO' },
      { amount: 980, date: '2024-03-12', description: own },
      { amount: 980, date: '2024-03-02', description: own },
      { amount: 929, date: '2024-03-04', description: own },
      { amount: 981, date: '2024-03-04', description: own },
      { amount: 980, date: '2024-03-04', description: own, currency: 'EUR' },
    ]) {
      await deposit(row);
    }

    expect(await createProvider().suggestCounterparty(withdrawal)).toBeNull();
  });

  inTransaction('finds the invoices the owner issued under a number', async () => {
    const insertDocument = (type: string, creditorId: string, debtorId: string) =>
      client.query(
        `INSERT INTO accounter_schema.documents
           (owner_id, type, serial_number, creditor_id, debtor_id, total_amount, currency_code, date)
         VALUES ($1, $2, '10234', $3, $4, 1500, 'USD', '2024-03-01')`,
        [OWNER_ID, type, creditorId, debtorId],
      );
    await insertDocument('INVOICE', OWNER_ID, CUSTOMER_ID);
    await insertDocument('CREDIT_INVOICE', OWNER_ID, CUSTOMER_ID);
    await insertDocument('INVOICE', CUSTOMER_ID, OWNER_ID);
    const loader = new DocumentsProvider(
      client as unknown as TenantAwareDBClient,
      {} as AdminContextProvider,
    ).getIssuedInvoicesByNumberLoader;

    const [found, missing] = await Promise.all([
      loader.load({ ownerId: OWNER_ID, serialNumber: '10234' }),
      loader.load({ ownerId: OWNER_ID, serialNumber: '99999' }),
    ]);

    expect(found).toEqual([
      {
        owner_id: OWNER_ID,
        serial_number: '10234',
        debtor_id: CUSTOMER_ID,
        total_amount: 1500,
        currency_code: 'USD',
      },
    ]);
    expect(missing).toEqual([]);
  });

  inTransaction('describes a transfer for the automation, with the fees of its deposit', async () => {
    const withdrawal = await withdraw(980, '2024-03-04');
    const arrived = await deposit({ amount: 972.5, date: '2024-03-06', description: 'EXAMPLE SOFT' });
    const fee = await deposit({ amount: -7.5, date: '2024-03-06', description: 'Swift Fee' });
    await client.query(
      'UPDATE accounter_schema.transactions SET charge_id = $1, is_fee = TRUE WHERE id = $2',
      [arrived.charge_id, fee.id],
    );

    const transfers = await createProvider().getTransfers(OWNER_ID);

    expect(transfers.map(({ candidate }) => candidate)).toEqual([
      expect.objectContaining({
        withdrawal_id: withdrawal.id,
        withdrawal_amount: '-980',
        withdrawal_date: '2024-03-04',
        deposit_id: arrived.id,
        deposit_amount: '972.5',
        deposit_charge_fees: '7.5',
        deposit_charge_main_transactions: 1,
        has_documents: false,
      }),
    ]);
  });

  inTransaction('pairs equal transfers whose fees landed on one deposit', async () => {
    const withdrawals = [await withdraw(980, '2024-03-04'), await withdraw(980, '2024-03-04')];
    const row = { amount: 972.5, date: '2024-03-06', description: 'EXAMPLE SOFT' };
    const deposits = [await deposit(row), await deposit(row)];
    const fees = [
      await deposit({ amount: -7.5, date: '2024-03-06', description: 'Swift Fee' }),
      await deposit({ amount: -7.5, date: '2024-03-06', description: 'Swift Fee' }),
    ];
    await client.query(
      'UPDATE accounter_schema.transactions SET charge_id = $1, is_fee = TRUE WHERE id = ANY($2)',
      [deposits[1].charge_id, fees.map(({ id }) => id)],
    );
    const { transactionsByChargeIDLoader } = new TransactionsProvider(
      client as unknown as TenantAwareDBClient,
    );
    const chargeIds = [...withdrawals, ...deposits].map(({ charge_id }) => charge_id);

    const { equalTransfers } = buildOwnTransferPlans(
      await createProvider().getTransfers(OWNER_ID),
      new Map(
        await Promise.all(
          chargeIds.map(
            async id =>
              [
                id,
                {
                  transactions: await transactionsByChargeIDLoader.load(id),
                  isDescribed: false,
                  isTagged: false,
                },
              ] as const,
          ),
        ),
      ),
    );

    expect(equalTransfers).toEqual([
      expect.objectContaining({
        feeMoves: [
          {
            transactionId: fees[0].id,
            fromChargeId: deposits[1].charge_id,
            toChargeId: deposits[0].charge_id,
          },
        ],
        plans: withdrawals.map(({ charge_id }, index) =>
          expect.objectContaining({
            baseChargeId: charge_id,
            chargeIdsToMerge: [deposits[index].charge_id],
          }),
        ),
      }),
    ]);
  });

  describe('payments that name an invoice', () => {
    async function invoice(number: string, overrides: { amount?: number; date?: string; type?: string; chargeId?: string } = {}) {
      const chargeId =
        overrides.chargeId ??
        (
          await client.query<{ id: string }>(
            'INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id',
            [OWNER_ID],
          )
        ).rows[0].id;
      await client.query(
        `INSERT INTO accounter_schema.documents
           (owner_id, charge_id, type, serial_number, creditor_id, debtor_id, total_amount, currency_code, date)
         VALUES ($1, $2, $3, $4, $1, $5, $6, 'USD', $7)`,
        [
          OWNER_ID,
          chargeId,
          overrides.type ?? 'INVOICE',
          number,
          CUSTOMER_ID,
          overrides.amount ?? 1500,
          overrides.date ?? '2024-03-01',
        ],
      );
      return chargeId;
    }

    const pay = (description: string, amount = 1500) =>
      insertActivity(WALLET_ACCOUNT, { amount, date: '2024-03-20', description });

    const candidates = () =>
      new ManualAutomationsProvider(
        client as unknown as TenantAwareDBClient,
      ).getInvoicePaymentCandidates({ ownerId: OWNER_ID });

    inTransaction('finds the invoice of the payment', async () => {
      const invoiceChargeId = await invoice('10234');
      // a number no pattern should be built from
      await invoice('EX(1');
      const payment = await pay('Payment from CUSTOMER | RMR*IV*10234**1500');

      expect(await candidates()).toEqual([
        expect.objectContaining({
          id: payment.id,
          charge_id: payment.charge_id,
          event_date: '2024-03-20',
          invoice_number: '10234',
          invoice_charge_id: invoiceChargeId,
          customer_id: CUSTOMER_ID,
        }),
      ]);
    });

    inTransaction('leaves out what only looks similar', async () => {
      await invoice('10234', { amount: 1400 });
      await invoice('10235', { date: '2022-03-01' });
      await invoice('10236');
      const cancelled = await invoice('10237');
      await invoice('10238', { type: 'CREDIT_INVOICE', chargeId: cancelled });
      const paid = await invoice('10239');
      const earlier = await pay('No number');
      await client.query('UPDATE accounter_schema.transactions SET charge_id = $1 WHERE id = $2', [
        paid,
        earlier.id,
      ]);
      for (const text of ['10234', '10235', '9910236', '10237', '10239']) {
        await pay(`Payment for ${text}`);
      }

      expect(await candidates()).toEqual([]);
    });
  });
});
