import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  IGetBankMovementsParams,
  IGetBankMovementsQuery,
  IGetNormalizedBalanceTransactionsParams,
  IGetNormalizedBalanceTransactionsQuery,
} from '../types.js';

const getNormalizedBalanceTransactions = sql<IGetNormalizedBalanceTransactionsQuery>`
with transactions AS (SELECT
    t.id,
    t.charge_id,
    t.source_description,
    t.currency,
    COALESCE(t.debit_date_override, t.debit_date, t.debit_timestamp::date, t.event_date) as debit_date,
    t.debit_timestamp,
    t.amount,
    t.owner_id,
    t.business_id,
    t.account_id,
    a.type = 'BANK_ACCOUNT' AS is_bank_account,
    t.is_fee,
    date_part('month', COALESCE(t.debit_date_override, t.debit_date, t.debit_timestamp::date, t.event_date)) as month,
    date_part('year', COALESCE(t.debit_date_override, t.debit_date, t.debit_timestamp::date, t.event_date)) as year,
    CASE
        WHEN t.currency = 'USD' THEN t.amount
        WHEN t.currency = 'ILS' THEN t.amount / lr.usd -- Convert ILS => USD
        WHEN t.currency = 'AUD' THEN t.amount * (lr.aud / lr.usd) -- Convert AUD => ILS => USD
        WHEN t.currency = 'CAD' THEN t.amount * (lr.cad / lr.usd) -- Convert CAD => ILS => USD
        WHEN t.currency = 'EUR' THEN t.amount * (lr.eur / lr.usd) -- Convert EUR => ILS => USD
        WHEN t.currency = 'GBP' THEN t.amount * (lr.gbp / lr.usd) -- Convert GBP => ILS => USD
        WHEN t.currency = 'JPY' THEN t.amount * (lr.jpy / lr.usd) -- Convert JPY => ILS => USD
        WHEN t.currency = 'SEK' THEN t.amount * (lr.sek / lr.usd) -- Convert SEK => ILS => USD
        WHEN t.currency = 'USDC' OR t.currency = 'GRT' OR t.currency = 'ETH' THEN t.amount * lr2.value -- Convert Crypto => USD
        ELSE NULL
    END AS amount_usd
FROM accounter_schema.transactions t
LEFT JOIN accounter_schema.financial_accounts a ON a.id = t.account_id
LEFT JOIN LATERAL (
    SELECT er.usd, er.eur, er.gbp, er.cad, er.jpy, er.aud, er.sek
    FROM accounter_schema.exchange_rates er
    WHERE er.exchange_date <= coalesce(t.debit_date_override, t.debit_date, t.debit_timestamp::date, t.event_date)
    ORDER BY er.exchange_date DESC
    LIMIT 1
) lr ON t.currency = 'ILS' OR t.currency = 'EUR' OR t.currency ='GBP' OR t.currency = 'CAD' OR t.currency = 'JPY' OR t.currency = 'AUD' OR t.currency = 'SEK'
LEFT JOIN LATERAL (
    SELECT cer.value
    FROM accounter_schema.crypto_exchange_rates cer
    -- the currency check comes first so other rows skip the lookup, which has no index to use
    WHERE t.currency IN ('USDC', 'GRT', 'ETH')
    AND cer.date <= t.debit_timestamp AND cer.coin_symbol::accounter_schema.currency = t.currency AND cer.against = 'USD'
    ORDER BY cer.date DESC
    LIMIT 1
) lr2 ON t.debit_timestamp IS NOT NULL)
SELECT t.id,
       t.charge_id,
       t.amount,
       t.currency,
       t.debit_date,
       t.month,
       t.year,
       t.business_id,
       t.is_bank_account,
       t.is_fee,
       t.source_description,
       t.amount_usd
FROM transactions t
WHERE t.owner_id = $ownerId
AND t.debit_date BETWEEN $fromDate AND $toDate
AND ($internalBusinessIds::uuid[] IS NULL
  OR t.is_fee IS TRUE
  OR t.business_id IS NULL
  OR t.business_id <> ALL($internalBusinessIds::uuid[]))
AND ($includedCounterparties::uuid[] IS NULL OR t.business_id = ANY($includedCounterparties::uuid[]))
AND ($excludedCounterparties::uuid[] IS NULL
  OR t.business_id IS NULL
  OR t.business_id <> ALL($excludedCounterparties::uuid[]))
AND ($includedAccounts::uuid[] IS NULL OR t.account_id = ANY($includedAccounts::uuid[]))
AND ($excludedAccounts::uuid[] IS NULL
  OR t.account_id IS NULL
  OR t.account_id <> ALL($excludedAccounts::uuid[]))
AND ($includedTags::uuid[] IS NULL OR EXISTS (
  SELECT 1 FROM accounter_schema.charge_tags ct
  WHERE ct.charge_id = t.charge_id AND ct.tag_id = ANY($includedTags::uuid[])))
AND ($excludedTags::uuid[] IS NULL OR NOT EXISTS (
  SELECT 1 FROM accounter_schema.charge_tags ct
  WHERE ct.charge_id = t.charge_id AND ct.tag_id = ANY($excludedTags::uuid[])))
ORDER BY t.amount, t.id;`;

const getBankMovements = sql<IGetBankMovementsQuery>`
SELECT t.event_date,
       t.currency,
       -- the report counts fees as an expense, whoever took them
       CASE WHEN t.is_fee IS NOT TRUE AND t.business_id = ANY($internalBusinessIds!::uuid[])
         THEN t.business_id END AS own_account_business_id,
       SUM(t.amount) AS "amount!"
FROM accounter_schema.transactions t
JOIN accounter_schema.financial_accounts a ON a.id = t.account_id AND a.type = 'BANK_ACCOUNT'
WHERE t.owner_id = $ownerId!
AND t.event_date BETWEEN $fromDate! AND $toDate!
AND ($includedAccounts::uuid[] IS NULL OR t.account_id = ANY($includedAccounts::uuid[]))
AND ($excludedAccounts::uuid[] IS NULL OR t.account_id <> ALL($excludedAccounts::uuid[]))
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;`;

/** Which transactions to read. A list that is left out, or null, does not filter. */
export type BalanceTransactionsParams = Pick<
  IGetNormalizedBalanceTransactionsParams,
  'fromDate' | 'toDate' | 'ownerId'
> &
  Partial<IGetNormalizedBalanceTransactionsParams>;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BalanceReportProvider {
  constructor(private db: TenantAwareDBClient) {}

  /**
   * The transactions of a balance report, each with its amount in USD. The totals and the list of a
   * period both read this, so they always count the same rows.
   */
  public async getNormalizedBalanceTransactions(params: BalanceTransactionsParams) {
    try {
      return await getNormalizedBalanceTransactions.run(
        {
          internalBusinessIds: null,
          includedCounterparties: null,
          excludedCounterparties: null,
          includedAccounts: null,
          excludedAccounts: null,
          includedTags: null,
          excludedTags: null,
          ...params,
        },
        this.db,
      );
    } catch (error) {
      const message = 'Failed to get balance transactions';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }

  /**
   * What moved on the bank accounts, by the day the bank booked it: the day that counts for a
   * balance. Moves to or from the business's own accounts are kept apart, by counterparty.
   */
  public async getBankMovements(params: IGetBankMovementsParams) {
    try {
      return await getBankMovements.run(params, this.db);
    } catch (error) {
      const message = 'Failed to get bank movements';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }
}
