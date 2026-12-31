import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetBankFeedAccountsQuery,
  IGetBankFeedReadsQuery,
  IGetBankFeedReadsResult,
  IGetBankFeedTransactionsParams,
  IGetBankFeedTransactionsQuery,
  IInsertBankFeedReadParams,
  IInsertBankFeedReadQuery,
} from '../types.js';

/**
 * Each bank account and card of the business, once per currency it is charged in. That is the
 * currency of its transactions, but for the cards of Cal: Accounter keeps their purchases abroad in
 * the currency of the shop, while the statement of the card has them in the currency they were
 * charged in.
 */
const getBankFeedAccounts = sql<IGetBankFeedAccountsQuery>`
  SELECT
    fa.id AS "financial_account_id!",
    fa.type AS "account_type!",
    fa.account_number AS "account_number!",
    fa.account_name,
    ba.bank_number,
    ba.branch_number,
    COALESCE(cal.currency, t.currency::TEXT) AS "currency!",
    MAX(t.source_origin) AS "source_origin!",
    MIN(t.created_at) AS "first_imported_at!",
    MAX(t.created_at)::TIMESTAMPTZ AS "last_imported_at!"
  FROM accounter_schema.financial_accounts fa
  JOIN accounter_schema.transactions t ON t.account_id = fa.id
  LEFT JOIN accounter_schema.financial_bank_accounts ba ON ba.id = fa.id
  LEFT JOIN accounter_schema.transactions_raw_list raw ON raw.id = t.source_id
  LEFT JOIN LATERAL (
    SELECT CASE TRIM(c.deb_crd_currency_symbol)
        WHEN '₪' THEN 'ILS' WHEN 'ILS' THEN 'ILS'
        WHEN '$' THEN 'USD' WHEN 'USD' THEN 'USD'
        WHEN '€' THEN 'EUR' WHEN 'EUR' THEN 'EUR'
      END AS currency
    FROM accounter_schema.cal_creditcard_transactions c
    WHERE c.id = raw.cal_id AND c.amt_before_conv_and_index IS NOT NULL
  ) cal ON TRUE
  WHERE fa.owner = $ownerId
    AND fa.type IN ('BANK_ACCOUNT', 'CREDIT_CARD')
  GROUP BY fa.id, fa.type, fa.account_number, fa.account_name, ba.bank_number, ba.branch_number,
    COALESCE(cal.currency, t.currency::TEXT)
  ORDER BY fa.type, fa.account_number, "currency!";`;

/**
 * One account's transactions in one currency, by the date they happened. Money that came in has the
 * numbers of the invoices the business issued for it, where they are known. A limit leaves no day
 * half read, so there can be a few more.
 *
 * For the NetSuite account in `lateLinesFor`, there are also those from before the range that reached
 * Accounter late: a card often reports a purchase weeks after it, and every instalment has the date
 * of the purchase. NetSuite would never ask for them. They have to be newer than its first read of
 * the account, and happen or be charged since the first day it asked for. The minute is for an upload
 * that was still going on during that read, whose lines have the time it began. They go with the
 * first day of the range, so that a limit does not cut between them.
 */
const getBankFeedTransactions = sql<IGetBankFeedTransactionsQuery>`
  SELECT
    t.id,
    t.event_date,
    CASE WHEN cal.currency IS NULL THEN t.amount ELSE cal.amount END AS "amount!",
    t.is_fee,
    t.source_description,
    t.source_reference,
    fe.name AS counterparty_name,
    ARRAY(
      SELECT DISTINCT d.serial_number
      FROM accounter_schema.documents d
      WHERE t.amount > 0
        AND d.charge_id = t.charge_id
        AND d.creditor_id = t.owner_id
        AND d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'PROFORMA')
        AND d.serial_number <> ''
      ORDER BY d.serial_number
    ) AS "invoice_numbers!"
  FROM accounter_schema.transactions t
  LEFT JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id
  LEFT JOIN accounter_schema.netsuite_bank_feed_reads feed
    ON feed.owner_id = t.owner_id
      AND feed.netsuite_account_id = $lateLinesFor
      AND feed.account_mapping_key = $accountMappingKey!
  LEFT JOIN accounter_schema.transactions_raw_list raw ON raw.id = t.source_id
  LEFT JOIN LATERAL (
    SELECT c.amt_before_conv_and_index * -1 AS amount,
      CASE TRIM(c.deb_crd_currency_symbol)
        WHEN '₪' THEN 'ILS' WHEN 'ILS' THEN 'ILS'
        WHEN '$' THEN 'USD' WHEN 'USD' THEN 'USD'
        WHEN '€' THEN 'EUR' WHEN 'EUR' THEN 'EUR'
      END AS currency
    FROM accounter_schema.cal_creditcard_transactions c
    WHERE c.id = raw.cal_id AND c.amt_before_conv_and_index IS NOT NULL
  ) cal ON TRUE
  WHERE t.owner_id = $ownerId!
    AND t.account_id = $accountId!
    AND COALESCE(cal.currency, t.currency::TEXT) = $currency!
    AND t.event_date <= $toDate! ::DATE
    AND (
      t.event_date >= $fromDate! ::DATE
      OR (
        t.created_at::TIMESTAMPTZ > feed.first_read_at - INTERVAL '1 minute'
        AND t.created_at >= $fromDate! ::DATE
        AND GREATEST(t.event_date, t.debit_date) >= feed.from_date
      )
    )
  ORDER BY GREATEST(t.event_date, $fromDate! ::DATE)
  FETCH FIRST ($limit!) ROWS WITH TIES;`;

const getBankFeedReads = sql<IGetBankFeedReadsQuery>`
  SELECT netsuite_account_id, account_mapping_key, to_date, last_read_at
  FROM accounter_schema.netsuite_bank_feed_reads
  WHERE owner_id = $ownerId!
  ORDER BY last_read_at DESC;`;

/**
 * NetSuite goes on from about a week before its last import. A first day after all it has read means
 * that somebody linked the account again, to start from there: what came in between, by files as a
 * rule, is not late. One linked again from an earlier day goes on, with that day as the first. The
 * first request for an account with nothing new ends before it starts, hence the later of the two.
 */
const insertBankFeedRead = sql<IInsertBankFeedReadQuery>`
  INSERT INTO accounter_schema.netsuite_bank_feed_reads AS feed
    (owner_id, netsuite_account_id, account_mapping_key, from_date, to_date)
  VALUES ($ownerId!, $netSuiteAccountId!, $accountMappingKey!, $fromDate!, $toDate!)
  ON CONFLICT (owner_id, netsuite_account_id, account_mapping_key) DO UPDATE
  SET from_date = CASE
        WHEN EXCLUDED.from_date > GREATEST(feed.from_date, feed.to_date) THEN EXCLUDED.from_date
        ELSE LEAST(feed.from_date, EXCLUDED.from_date)
      END,
      first_read_at = CASE
        WHEN EXCLUDED.from_date > GREATEST(feed.from_date, feed.to_date) THEN now()
        ELSE feed.first_read_at
      END,
      to_date = GREATEST(feed.to_date, EXCLUDED.to_date),
      last_read_at = now();`;

/** What the NetSuite bank feed reads, and when it did */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteBankFeedProvider {
  constructor(private db: TenantAwareDBClient) {}

  public getAccounts(ownerId: string) {
    return getBankFeedAccounts.run({ ownerId }, this.db);
  }

  public getTransactions(params: IGetBankFeedTransactionsParams) {
    return getBankFeedTransactions.run(params, this.db);
  }

  /** What each NetSuite account last read of each account of the business */
  public getReads(ownerId: string): Promise<IGetBankFeedReadsResult[]> {
    return getBankFeedReads.run({ ownerId }, this.db);
  }

  /** NetSuite reads an account: from the first time on, it gets whatever reaches Accounter */
  public async recordRead(params: IInsertBankFeedReadParams): Promise<void> {
    await insertBankFeedRead.run(params, this.db);
  }
}
