import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { IGetNormalizedRevenueRecordsParams, IGetNormalizedRevenueRecordsQuery } from '../types.js';

const getNormalizedRevenueRecords = sql<IGetNormalizedRevenueRecordsQuery>`
WITH
  -- The same record set and sign convention as the Profit and Loss report: every ledger record
  -- of the owner by invoice date that touches an entity with a revenue sort code. The amount is
  -- taken from the revenue side itself (credit positive, debit negative), never from the
  -- customer side, which also carries the VAT.
  revenueLedger AS (
    SELECT
      r.*,
      -- The counterparty is the entity opposite the revenue: the customer (debit side) of an
      -- income record, the customer (credit side) of a credit note.
      CASE WHEN r.amount_local >= 0 THEN r.debit_entity1 ELSE r.credit_entity1 END AS opposite_entity_id
    FROM
      (
        SELECT
          lr.id,
          lr.charge_id,
          lr.currency,
          lr.invoice_date,
          lr.reference1,
          lr.description,
          lr.debit_entity1,
          lr.credit_entity1,
          (
            CASE WHEN sc.fc1 IN $$revenueSortCodes THEN COALESCE(lr.credit_local_amount1, 0) ELSE 0 END
            + CASE WHEN sc.fc2 IN $$revenueSortCodes THEN COALESCE(lr.credit_local_amount2, 0) ELSE 0 END
            - CASE WHEN sc.fd1 IN $$revenueSortCodes THEN COALESCE(lr.debit_local_amount1, 0) ELSE 0 END
            - CASE WHEN sc.fd2 IN $$revenueSortCodes THEN COALESCE(lr.debit_local_amount2, 0) ELSE 0 END
          ) AS amount_local,
          (
            CASE WHEN sc.fc1 IN $$revenueSortCodes THEN COALESCE(lr.credit_foreign_amount1, 0) ELSE 0 END
            + CASE WHEN sc.fc2 IN $$revenueSortCodes THEN COALESCE(lr.credit_foreign_amount2, 0) ELSE 0 END
            - CASE WHEN sc.fd1 IN $$revenueSortCodes THEN COALESCE(lr.debit_foreign_amount1, 0) ELSE 0 END
            - CASE WHEN sc.fd2 IN $$revenueSortCodes THEN COALESCE(lr.debit_foreign_amount2, 0) ELSE 0 END
          ) AS amount_foreign
        FROM
          accounter_schema.ledger_records lr
          -- the sort code each side had in the tax year of the record, not the one it has now
          CROSS JOIN LATERAL (
            SELECT
              accounter_schema.financial_entity_sort_code_at(lr.credit_entity1, EXTRACT(YEAR FROM lr.invoice_date)::INTEGER) AS fc1,
              accounter_schema.financial_entity_sort_code_at(lr.credit_entity2, EXTRACT(YEAR FROM lr.invoice_date)::INTEGER) AS fc2,
              accounter_schema.financial_entity_sort_code_at(lr.debit_entity1, EXTRACT(YEAR FROM lr.invoice_date)::INTEGER) AS fd1,
              accounter_schema.financial_entity_sort_code_at(lr.debit_entity2, EXTRACT(YEAR FROM lr.invoice_date)::INTEGER) AS fd2
          ) sc
        WHERE
          lr.owner_id = $ownerId
          AND lr.invoice_date BETWEEN $fromDate AND $toDate
          AND (
            sc.fc1 IN $$revenueSortCodes
            OR sc.fc2 IN $$revenueSortCodes
            OR sc.fd1 IN $$revenueSortCodes
            OR sc.fd2 IN $$revenueSortCodes
          )
      ) r
    -- a net-zero record (a reclass between two revenue sort codes) is no revenue at all
    WHERE
      r.amount_local <> 0
  ),
  -- Records whose opposite entity is not a business other than the owner (a bank or a cross-year
  -- tax category, for instance) fall back to the charge own counterparty.
  fallbackCharges AS (
    SELECT DISTINCT
      rl.charge_id
    FROM
      revenueLedger rl
      LEFT JOIN accounter_schema.businesses ob ON ob.id = rl.opposite_entity_id
    WHERE
      ob.id IS NULL
      OR ob.id = $ownerId
  ),
  -- The single business, other than the owner, on the non-fee transactions and on its
  -- documents. NULL when the charge has none or several.
  ChargeBusinessID AS (
    SELECT
      t.charge_id,
      CASE
        WHEN COUNT(DISTINCT t.potential_id) = 1 THEN (ARRAY_AGG(DISTINCT t.potential_id))[1]
        ELSE NULL
      END AS business_id
    FROM
      (
        SELECT
          tx.charge_id,
          tx.business_id AS potential_id
        FROM
          accounter_schema.transactions tx
          INNER JOIN fallbackCharges fcg ON fcg.charge_id = tx.charge_id
          INNER JOIN accounter_schema.businesses tb ON tb.id = tx.business_id
        WHERE
          NOT tx.is_fee
          AND tx.business_id <> $ownerId
        UNION ALL
        SELECT
          d.charge_id,
          d.creditor_id AS potential_id
        FROM
          accounter_schema.documents d
          INNER JOIN fallbackCharges fcg ON fcg.charge_id = d.charge_id
          INNER JOIN accounter_schema.businesses cb ON cb.id = d.creditor_id
        WHERE
          d.creditor_id <> $ownerId
        UNION ALL
        SELECT
          d.charge_id,
          d.debtor_id AS potential_id
        FROM
          accounter_schema.documents d
          INNER JOIN fallbackCharges fcg ON fcg.charge_id = d.charge_id
          INNER JOIN accounter_schema.businesses db ON db.id = d.debtor_id
        WHERE
          d.debtor_id <> $ownerId
      ) t
    GROUP BY
      t.charge_id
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
      -- The business opposite the revenue when it is one, otherwise the single
      -- business of the charge. NULL when neither exists.
      COALESCE(ob.id, cb.id) AS business_id,
      COALESCE(ob.country, cb.country) AS country
    FROM
      revenueLedger rl
      LEFT JOIN accounter_schema.businesses ob ON ob.id = rl.opposite_entity_id
        AND ob.id <> $ownerId
      LEFT JOIN ChargeBusinessID cbi ON cbi.charge_id = rl.charge_id
      LEFT JOIN accounter_schema.businesses cb ON cb.id = cbi.business_id
  )
SELECT
  *
FROM
  normalizedLedgerRevenue
ORDER BY
  date,
  id;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AnnualRevenueReportProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getNormalizedRevenueRecords(params: IGetNormalizedRevenueRecordsParams) {
    try {
      return await getNormalizedRevenueRecords.run(params, this.db);
    } catch (error) {
      const message = 'Failed to get annual revenue records';
      console.error(`${message}: ${error}`);
      throw new Error(message, { cause: error });
    }
  }
}
