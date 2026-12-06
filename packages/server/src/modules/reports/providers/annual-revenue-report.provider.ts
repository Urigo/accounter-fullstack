import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { IGetNormalizedRevenueRecordsParams, IGetNormalizedRevenueRecordsQuery } from '../types.js';

const getNormalizedRevenueRecords = sql<IGetNormalizedRevenueRecordsQuery>`
WITH
  ChargeBusinessID AS (
    -- Potential counterparty of a whole charge: the single business found on its transactions
    -- and documents. NULL when the charge has none or several.
    SELECT
      t.charge_id,
      CASE
        WHEN array_length(ARRAY_AGG(DISTINCT potential_id), 1) = 1 THEN ARRAY_AGG(DISTINCT potential_id)
        ELSE NULL
      END AS entity_id
    FROM
      (
        -- IDs from 'transactions' table (if not a fee and not null)
        SELECT
          charge_id,
          business_id AS potential_id
        FROM
          accounter_schema.transactions
        WHERE
          NOT is_fee
          AND business_id IS NOT NULL
        UNION ALL
        -- IDs from 'documents' table (creditor_id if not OWNER_ID and not null)
        SELECT
          charge_id,
          creditor_id AS potential_id
        FROM
          accounter_schema.documents
        WHERE
          creditor_id IS NOT NULL
          AND creditor_id <> $ownerId -- OWNER_ID constant
        UNION ALL
        -- IDs from 'documents' table (debtor_id if not OWNER_ID and not null)
        SELECT
          charge_id,
          debtor_id AS potential_id
        FROM
          accounter_schema.documents
        WHERE
          debtor_id IS NOT NULL
          AND debtor_id <> $ownerId -- OWNER_ID constant
      ) t
    GROUP BY
      t.charge_id
  ),
  -- The same record set and sign convention as the Profit and Loss report: every ledger record
  -- of the owner by invoice date that touches an entity with a revenue sort code. The amount is
  -- taken from the revenue side itself (credit positive, debit negative), never from the
  -- customer side, which also carries the VAT.
  revenueLedger AS (
    SELECT
      lr.id,
      lr.charge_id,
      lr.currency,
      lr.invoice_date,
      lr.reference1,
      lr.description,
      (
        CASE WHEN fc1.sort_code IN $$revenueSortCodes THEN COALESCE(lr.credit_local_amount1, 0) ELSE 0 END
        + CASE WHEN fc2.sort_code IN $$revenueSortCodes THEN COALESCE(lr.credit_local_amount2, 0) ELSE 0 END
        - CASE WHEN fd1.sort_code IN $$revenueSortCodes THEN COALESCE(lr.debit_local_amount1, 0) ELSE 0 END
        - CASE WHEN fd2.sort_code IN $$revenueSortCodes THEN COALESCE(lr.debit_local_amount2, 0) ELSE 0 END
      ) AS amount_local,
      (
        CASE WHEN fc1.sort_code IN $$revenueSortCodes THEN COALESCE(lr.credit_foreign_amount1, 0) ELSE 0 END
        + CASE WHEN fc2.sort_code IN $$revenueSortCodes THEN COALESCE(lr.credit_foreign_amount2, 0) ELSE 0 END
        - CASE WHEN fd1.sort_code IN $$revenueSortCodes THEN COALESCE(lr.debit_foreign_amount1, 0) ELSE 0 END
        - CASE WHEN fd2.sort_code IN $$revenueSortCodes THEN COALESCE(lr.debit_foreign_amount2, 0) ELSE 0 END
      ) AS amount_foreign,
      -- The counterparty is the entity opposite the revenue: the customer (debit side) of an
      -- income record, the customer (credit side) of a credit note.
      CASE
        WHEN (
          CASE WHEN fc1.sort_code IN $$revenueSortCodes THEN COALESCE(lr.credit_local_amount1, 0) ELSE 0 END
          + CASE WHEN fc2.sort_code IN $$revenueSortCodes THEN COALESCE(lr.credit_local_amount2, 0) ELSE 0 END
          - CASE WHEN fd1.sort_code IN $$revenueSortCodes THEN COALESCE(lr.debit_local_amount1, 0) ELSE 0 END
          - CASE WHEN fd2.sort_code IN $$revenueSortCodes THEN COALESCE(lr.debit_local_amount2, 0) ELSE 0 END
        ) >= 0 THEN lr.debit_entity1
        ELSE lr.credit_entity1
      END AS opposite_entity_id
    FROM
      accounter_schema.ledger_records lr
      LEFT JOIN accounter_schema.financial_entities fc1 ON fc1.id = lr.credit_entity1
      LEFT JOIN accounter_schema.financial_entities fc2 ON fc2.id = lr.credit_entity2
      LEFT JOIN accounter_schema.financial_entities fd1 ON fd1.id = lr.debit_entity1
      LEFT JOIN accounter_schema.financial_entities fd2 ON fd2.id = lr.debit_entity2
    WHERE
      lr.owner_id = $ownerId
      AND lr.invoice_date BETWEEN $fromDate AND $toDate
      AND (
        fc1.sort_code IN $$revenueSortCodes
        OR fc2.sort_code IN $$revenueSortCodes
        OR fd1.sort_code IN $$revenueSortCodes
        OR fd2.sort_code IN $$revenueSortCodes
      )
  ),
  normalizedLedgerRevenue AS (
    SELECT
      rl.id,
      rl.charge_id,
      rl.amount_local,
      rl.amount_foreign,
      rl.currency,
      rl.invoice_date AS date,
      rl.reference1 AS reference,
      rl.description,
      -- The business opposite the revenue when it is one, otherwise (a bank or cross-year tax
      -- category, for instance) the single business of the charge. NULL when neither exists.
      COALESCE(ob.id, cb.id) AS business_id,
      COALESCE(ob.country, cb.country) AS country
    FROM
      revenueLedger rl
      LEFT JOIN accounter_schema.businesses ob ON ob.id = rl.opposite_entity_id
      LEFT JOIN ChargeBusinessID cbi ON cbi.charge_id = rl.charge_id
      LEFT JOIN accounter_schema.businesses cb ON cb.id = cbi.entity_id[1]
  )
SELECT
  nlr.*,
  CASE
    WHEN nlr.currency = 'USD' THEN nlr.amount_foreign
    WHEN nlr.currency = 'ILS' THEN nlr.amount_local / lr.usd -- Convert ILS => USD    
    WHEN nlr.currency = 'AUD' THEN nlr.amount_foreign * (lr.aud / lr.usd) -- Convert AUD => ILS => USD    
    WHEN nlr.currency = 'CAD' THEN nlr.amount_foreign * (lr.cad / lr.usd) -- Convert CAD => ILS => USD     
    WHEN nlr.currency = 'EUR' THEN nlr.amount_foreign * (lr.eur / lr.usd) -- Convert EUR => ILS => USD      
    WHEN nlr.currency = 'GBP' THEN nlr.amount_foreign * (lr.gbp / lr.usd) -- Convert GBP => ILS => USD      
    WHEN nlr.currency = 'JPY' THEN nlr.amount_foreign * (lr.jpy / lr.usd) -- Convert JPY => ILS => USD      
    WHEN nlr.currency = 'SEK' THEN nlr.amount_foreign * (lr.sek / lr.usd) -- Convert SEK => ILS => USD      
    WHEN nlr.currency = 'USDC'
    OR nlr.currency = 'GRT'
    OR nlr.currency = 'ETH' THEN nlr.amount_foreign * lr2.value -- Convert Crypto => USD  
  END AS amount_usd
FROM
  normalizedLedgerRevenue nlr
  LEFT JOIN LATERAL (
    SELECT
      er.usd,
      er.eur,
      er.gbp,
      er.cad,
      er.jpy,
      er.aud,
      er.sek
    FROM
      accounter_schema.exchange_rates er
    WHERE
      er.exchange_date <= nlr.date
    ORDER BY
      er.exchange_date DESC
    LIMIT
      1
  ) lr ON TRUE
  LEFT JOIN LATERAL (
    SELECT
      cer.value
    FROM
      accounter_schema.crypto_exchange_rates cer
    WHERE
      cer.date <= nlr.date
      AND cer.coin_symbol::accounter_schema.currency = nlr.currency
      AND cer.against = 'USD'
    ORDER BY
      cer.date DESC
    LIMIT
      1
  ) lr2 ON nlr.date IS NOT NULL;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AnnualRevenueReportProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getNormalizedRevenueRecords(params: IGetNormalizedRevenueRecordsParams) {
    try {
      return getNormalizedRevenueRecords.run(params, this.db);
    } catch (error) {
      const message = 'Failed to get balance transactions';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }
}
