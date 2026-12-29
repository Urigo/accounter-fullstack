import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { TestDatabase } from './helpers/db-setup.js';

/**
 * How the Poalim insert triggers file bank fees: the commissions of securities trades, account
 * management fees and interest on an overdraft. Made-up values.
 */

const OWNER_ID = makeUUID('business', 'securities-commission-owner');
const ACCOUNT_NUMBER = 7_654_322;
const DATE = '2024-03-06';
/** The bank's securities system, by its id on a foreign account row */
const SECURITIES_SYSTEM = 390;

let database: TestDatabase;

beforeAll(async () => {
  database = new TestDatabase();
  await database.connect();
});

afterAll(async () => {
  await database.close();
});

describe('Poalim insert triggers on bank fees', () => {
  let client: PoolClient;
  /** The bank's number of a row in its account and day, which the raw tables keep unique. */
  let rowNumber = 0;

  const inTransaction = (name: string, test: () => Promise<void>) =>
    it(name, () =>
      database.withTransaction(async transactionClient => {
        client = transactionClient;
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

  async function filed(rawId: string) {
    const { rows } = await client.query<{
      charge_id: string;
      is_fee: boolean;
      type: string | null;
    }>(
      `SELECT t.charge_id, t.is_fee, c.type
       FROM accounter_schema.transactions t
       INNER JOIN accounter_schema.charges c ON c.id = t.charge_id
       WHERE t.origin_key = $1`,
      [rawId],
    );
    expect(rows).toHaveLength(1);
    return rows[0];
  }

  async function foreignRow(row: {
    activityTypeCode: number;
    originalSystemId: number;
    reference: number;
    currency?: string;
    description?: string;
  }) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_foreign_account_transactions (
         executing_date, formatted_executing_date, value_date, formatted_value_date, original_system_id,
         activity_description, event_amount, currency, current_balance, reference_catenated_number,
         reference_number, currency_rate, rate_fixing_code, contra_currency_code, event_activity_type_code,
         transaction_type, rate_fixing_short_description, currency_long_description, activity_type_code,
         event_number, validity_date, comment_existence_switch, contra_bank_number, contra_branch_number,
         contra_account_number, original_event_key, data_group_code, currency_swift_code, bank_number,
         branch_number, account_number, event_details
       ) VALUES (
         $1::date, $1::text, $1::date, $1::text, $2, $8, 100, $3, 0, 0, $4, 0, 0, 0, 2,
         'REGULAR', '', '', $5, $7, $1::date, B'0', 0, 0, 0, B'0', B'0', 'USD', 12, 600, $6, ''
       ) RETURNING id`,
      [
        DATE,
        row.originalSystemId,
        row.currency ?? 'USD',
        row.reference,
        row.activityTypeCode,
        ACCOUNT_NUMBER,
        (rowNumber += 1),
        row.description ?? 'ROW',
      ],
    );
    return filed(rows[0].id);
  }

  async function ilsRow(row: {
    textCode: number;
    reference: number;
    englishActionDesc: string | null;
    description?: string;
  }) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_ils_account_transactions (
         event_date, formatted_event_date, serial_number, activity_type_code, activity_description,
         text_code, reference_number, reference_catenated_number, value_date, formatted_value_date,
         event_amount, event_activity_type_code, current_balance, internal_link_code,
         original_event_create_date, transaction_type, data_group_code, expanded_event_date,
         executing_branch_number, event_id, different_date_indication, table_number, record_number,
         contra_bank_number, contra_branch_number, contra_account_number, contra_account_type_code,
         marketing_offer_context, comment_existence_switch, field_desc_display_switch,
         bank_number, branch_number, account_number, english_action_desc
       ) VALUES (
         $1::date, $1::date, $6, 1, $7, $2, $3, 0, $1::date, $1::date, 100, 2, 0, 0, 0, 'REGULAR',
         0, 1, 0, 1, '', 0, 0, 0, 0, 0, 0, B'0', B'0', B'0', 12, 600, $4, $5
       ) RETURNING id`,
      [DATE, row.textCode, row.reference, ACCOUNT_NUMBER, row.englishActionDesc, (rowNumber += 1), row.description ?? 'ROW'],
    );
    return filed(rows[0].id);
  }

  const commission = (reference: number) =>
    foreignRow({ activityTypeCode: 884, originalSystemId: SECURITIES_SYSTEM, reference });

  inTransaction('files a commission in the trade currency as a fee, not a conversion', async () => {
    expect(await commission(1)).toMatchObject({ is_fee: true, type: null });
  });

  inTransaction('still files the two legs of a conversion in one conversion charge', async () => {
    const usd = await foreignRow({ activityTypeCode: 884, originalSystemId: 1, reference: 2 });
    const eur = await foreignRow({
      activityTypeCode: 884,
      originalSystemId: 1,
      reference: 2,
      currency: 'EUR',
    });
    const ils = await ilsRow({ textCode: 22, reference: 2, englishActionDesc: null });

    expect(usd).toMatchObject({ is_fee: false, type: 'CONVERSION' });
    expect(eur.charge_id).toBe(usd.charge_id);
    expect(ils.charge_id).toBe(usd.charge_id);
  });

  inTransaction('keeps a conversion out of the charge of a commission it shares a reference with', async () => {
    const fee = await commission(3);
    const foreign = await foreignRow({ activityTypeCode: 884, originalSystemId: 1, reference: 3 });
    expect(foreign).toMatchObject({ is_fee: false, type: 'CONVERSION' });
    expect(foreign.charge_id).not.toBe(fee.charge_id);

    const otherFee = await commission(4);
    const ils = await ilsRow({ textCode: 22, reference: 4, englishActionDesc: null });
    expect(ils).toMatchObject({ is_fee: false, type: 'CONVERSION' });
    expect(ils.charge_id).not.toBe(otherFee.charge_id);
  });

  inTransaction('flags an ILS commission by its English name, whatever its code', async () => {
    for (const englishActionDesc of ['FSEC SELL FEE', 'FSEC BUY FEE', 'FSEC PYMNT FEE']) {
      expect(await ilsRow({ textCode: 0, reference: 5, englishActionDesc })).toMatchObject({
        is_fee: true,
        type: null,
      });
    }
  });

  inTransaction('flags the account management fees', async () => {
    for (const englishActionDesc of ['MANAGEMENT FEE', 'FIX MNGMNT FEE']) {
      expect(await ilsRow({ textCode: 0, reference: 7, englishActionDesc })).toMatchObject({
        is_fee: true,
        type: null,
      });
    }
  });

  inTransaction('flags interest on an overdraft, not interest earned', async () => {
    const foreign = (description: string) =>
      foreignRow({ activityTypeCode: 1, originalSystemId: 1, reference: 8, description });
    const ils = (description: string) =>
      ilsRow({ textCode: 0, reference: 8, englishActionDesc: null, description });

    expect(await foreign('ריבית חובה')).toMatchObject({ is_fee: true, type: null });
    expect(await ils('ריבית חובה')).toMatchObject({ is_fee: true, type: null });
    expect(await foreign('ריבית זכות')).toMatchObject({ is_fee: false });
    expect(await ils('ריבית מפקדון')).toMatchObject({ is_fee: false });
  });

  inTransaction('does not flag other ILS rows', async () => {
    for (const englishActionDesc of ['DEPOSIT INT', 'FSEC SELL', null]) {
      expect(await ilsRow({ textCode: 0, reference: 6, englishActionDesc })).toMatchObject({
        is_fee: false,
        type: null,
      });
    }
  });
});
