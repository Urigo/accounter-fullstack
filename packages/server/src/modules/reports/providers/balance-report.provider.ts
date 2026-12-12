import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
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
    t.is_fee,
    date_part('month', COALESCE(t.debit_date_override, t.debit_date, t.debit_timestamp::date, t.event_date)) as month,
    date_part('year', COALESCE(t.debit_date_override, t.debit_date, t.debit_timestamp::date, t.event_date)) as year,
    CASE
        WHEN t.currency = 'USD' THEN t.amount
        WHEN t.currency = 'ILS' THEN t.amount / lr.usd -- Convert ILS => USD
        WHEN t.currency = 'USDC' OR t.currency = 'GRT' OR t.currency = 'ETH' THEN t.amount * lr2.value -- Convert Crypto => USD
        ELSE t.amount * (lr.rate / lr.usd) -- Convert fiat => ILS => USD
    END AS amount_usd
FROM accounter_schema.transactions t
LEFT JOIN LATERAL (
    SELECT
        max(fer.rate) FILTER (WHERE fer.currency = 'USD') AS usd,
        max(fer.rate) FILTER (WHERE fer.currency = t.currency::TEXT) AS rate
    FROM accounter_schema.fiat_exchange_rates fer
    WHERE fer.exchange_date = (
        SELECT max(latest.exchange_date) FROM accounter_schema.fiat_exchange_rates latest
        WHERE latest.exchange_date <= coalesce(t.debit_date_override, t.debit_date, t.debit_timestamp::date, t.event_date)
    )
) lr ON t.currency NOT IN ('USD', 'USDC', 'GRT', 'ETH')
LEFT JOIN LATERAL (
    SELECT cer.value
    FROM accounter_schema.crypto_exchange_rates cer
    WHERE cer.date <= t.debit_timestamp AND cer.coin_symbol::accounter_schema.currency = t.currency AND cer.against = 'USD'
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
       t.is_fee,
       t.source_description,
       t.amount_usd
FROM transactions t
WHERE t.owner_id = $ownerId
AND t.debit_date BETWEEN $fromDate AND $toDate
ORDER BY t.amount;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BalanceReportProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getNormalizedBalanceTransactions(params: IGetNormalizedBalanceTransactionsParams) {
    try {
      return getNormalizedBalanceTransactions.run(params, this.db);
    } catch (error) {
      const message = 'Failed to get balance transactions';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }
}
