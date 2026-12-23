import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import type { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
import { buildSwiftMergePlans } from '../modules/manual-automations/helpers/merge-swift-charges.helper.js';
import { ManualAutomationsProvider } from '../modules/manual-automations/providers/manual-automations.provider.js';
import { TestDatabase } from './helpers/db-setup.js';

/** Which transfer the insert trigger of the Poalim SWIFT rows gives a fee to. Made-up values. */

const OWNER_ID = makeUUID('business', 'swift-fee-owner');
const ACCOUNT_NUMBER = 7_654_321;
const DATE = '2024-03-06';

let database: TestDatabase;

beforeAll(async () => {
  database = new TestDatabase();
  await database.connect();
});

afterAll(async () => {
  await database.close();
});

describe('SWIFT fee insert trigger', () => {
  let client: PoolClient;
  let nextNumber = 0;

  const inTransaction = (name: string, test: () => Promise<void>) =>
    it(name, () =>
      database.withTransaction(async transactionClient => {
        client = transactionClient;
        nextNumber = 0;
        await client.query(
          `INSERT INTO accounter_schema.financial_entities (id, name, type) VALUES ($1, 'Example Software Ltd.', 'business')`,
          [OWNER_ID],
        );
        await client.query(
          'INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)',
          [OWNER_ID],
        );
        await client.query(
          `INSERT INTO accounter_schema.financial_accounts (account_number, account_name, type, owner, owner_id)
           VALUES ($1, $1, 'BANK_ACCOUNT', $2, $2)`,
          [String(ACCOUNT_NUMBER), OWNER_ID],
        );
        await test();
      }),
    );

  /** A transfer into the account, and the charge its own trigger opened for it. */
  async function transfer(amount: number, sender: string): Promise<string> {
    nextNumber += 1;
    const { rows: inserted } = await client.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_foreign_account_transactions (
         executing_date, formatted_executing_date, value_date, formatted_value_date, original_system_id,
         activity_description, event_amount, currency, current_balance, reference_catenated_number,
         reference_number, currency_rate, rate_fixing_code, contra_currency_code, event_activity_type_code,
         transaction_type, rate_fixing_short_description, currency_long_description, activity_type_code,
         event_number, validity_date, comment_existence_switch, contra_bank_number, contra_branch_number,
         contra_account_number, original_event_key, data_group_code, currency_swift_code, bank_number,
         branch_number, account_number, event_details
       ) VALUES (
         $1::date, $1::text, $1::date, $1::text, 0, 'TRANSFER', $2, 'USD', 0, 0, $3, 0, 0, 0, 1,
         'REGULAR', '', '', 0, $3, $1::date, B'0', 0, 0, 0, B'0', B'0', 'USD', 12, 600, $4, $5
       ) RETURNING id`,
      [DATE, amount, nextNumber, ACCOUNT_NUMBER, sender],
    );
    const { rows } = await client.query<{ charge_id: string }>(
      'SELECT charge_id FROM accounter_schema.transactions WHERE origin_key = $1',
      [inserted[0].id],
    );
    return rows[0].charge_id;
  }

  /** The SWIFT row of a transfer that lost 7.50 on the way, and the charge its fee went to. */
  async function swiftFee(arrived: number, sender: string): Promise<string> {
    nextNumber += 1;
    const comma = (amount: number) => amount.toFixed(2).replace('.', ',');
    const { rows: inserted } = await client.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_swift_account_transactions (
         account_number, branch_number, bank_number, formatted_start_date, amount, charge_party_name,
         reference_number, transfer_catenated_id, swift_currency_instructed_amount_33b,
         swift_value_date_currency_amount_32a, swift_exchange_rate_36
       ) VALUES ($1, 600, 12, $2, $3, $4, $5::text, $5::text, $6, $7, ' ')
       RETURNING id`,
      [
        ACCOUNT_NUMBER,
        DATE,
        arrived,
        sender,
        String(nextNumber),
        `USD${comma(arrived + 7.5)}`,
        `240306USD${comma(arrived)}`,
      ],
    );
    const { rows } = await client.query<{ charge_id: string; amount: string }>(
      'SELECT charge_id, amount FROM accounter_schema.transactions WHERE origin_key = $1',
      [inserted[0].id],
    );
    expect(rows[0].amount).toBe('-7.50');
    return rows[0].charge_id;
  }

  inTransaction('gives each of two equal transfers of a day one fee', async () => {
    const transfers = [
      await transfer(972.5, 'EXAMPLE SOFTWARE'),
      await transfer(972.5, 'EXAMPLE SOFTWARE'),
    ];

    const fees = [
      await swiftFee(972.5, 'EXAMPLE SOFTWARE LTD'),
      await swiftFee(972.5, 'EXAMPLE SOFTWARE LTD'),
    ];

    expect(fees.toSorted()).toEqual(transfers.toSorted());
  });

  inTransaction('tells equal transfers apart by the sender, whatever fees they hold', async () => {
    const example = await transfer(972.5, 'EXAMPLE SOFTWARE');
    await transfer(972.5, 'ANOTHER CUSTOMER');

    expect(await swiftFee(972.5, 'EXAMPLE SOFTWARE LTD')).toBe(example);
    expect(await swiftFee(972.5, 'EXAMPLE SOFTWARE LTD')).toBe(example);
  });

  inTransaction('opens a charge of its own for a fee with no transfer', async () => {
    const other = await transfer(500, 'EXAMPLE SOFTWARE');

    expect(await swiftFee(972.5, 'EXAMPLE SOFTWARE LTD')).not.toBe(other);
  });

  inTransaction('tells the automation which transfer still lacks its fee', async () => {
    // this fee came in before its transfer, so it is in a charge of its own
    const early = await swiftFee(972.5, 'EXAMPLE SOFTWARE LTD');
    const transfers = [
      await transfer(972.5, 'EXAMPLE SOFTWARE'),
      await transfer(972.5, 'EXAMPLE SOFTWARE'),
    ];
    const served = await swiftFee(972.5, 'EXAMPLE SOFTWARE LTD');
    const open = transfers.find(chargeId => chargeId !== served);

    const candidates = await new ManualAutomationsProvider(
      client as unknown as TenantAwareDBClient,
    ).getSwiftMergeCandidates({ ownerId: OWNER_ID });

    expect(buildSwiftMergePlans(candidates)).toEqual([
      expect.objectContaining({ baseChargeId: open, chargeIdsToMerge: [early] }),
    ]);
  });
});
