/**
 * The SQL of `ChargesProvider.getSimilarCharges`: the owner's charges whose counterparty matches,
 * optionally narrowed to those missing tags or a description, or differing from given ones. SQL
 * for the same reasons as the filtered list (see charges-by-filters.query.ts); its aggregates are
 * an older, narrower copy of the list's (no misc expenses among the counterparties, the
 * counterparty join written as an OR), so only the tags and ledger CTEs are shared.
 */
import { Prisma } from '../../../__generated__/prisma/client.js';
import type { IGetSimilarChargesParams } from '../charges-provider.types.js';
import {
  counterpartiesOf,
  cte,
  documentTypes,
  ledgerByCharge,
  tagsByCharge,
  where,
} from './charges-by-filters.query.js';

const { sql, join, raw } = Prisma;
type Sql = Prisma.Sql;

const ACCOUNTING_DOCUMENTS = documentTypes(
  'INVOICE',
  'INVOICE_RECEIPT',
  'RECEIPT',
  'CREDIT_INVOICE',
);
const INVOICES = documentTypes('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE');
const RECEIPTS = documentTypes('RECEIPT', 'INVOICE_RECEIPT');

/** `column`, + when the owner is the document's creditor and - otherwise. */
function ownerSigned(column: string): Sql {
  return raw(
    `${column} * CASE WHEN d.creditor_id = oc.owner_id THEN 1 ELSE '-1'::integer END::double precision`,
  );
}

const transactionsByCharge = sql`
  SELECT t.charge_id,
         min(t.event_date) AS min_event_date,
         max(t.event_date) AS max_event_date,
         min(COALESCE(t.debit_date_override, t.debit_date)) AS min_debit_date,
         max(COALESCE(t.debit_date_override, t.debit_date)) AS max_debit_date,
         sum(t.amount) AS event_amount,
         count(*) AS transactions_count,
         count(*) FILTER (
           WHERE t.business_id IS NULL
           OR COALESCE(t.debit_date_override, t.debit_date) IS NULL
         ) > 0 AS invalid_transactions,
         array_agg(DISTINCT t.currency) AS currency_array
  FROM accounter_schema.transactions t
  JOIN owner_charges oc ON oc.id = t.charge_id
  GROUP BY t.charge_id`;

const documentsByCharge = sql`
  SELECT d.charge_id,
         min(d.date) FILTER (WHERE d.type = ANY (${ACCOUNTING_DOCUMENTS})) AS min_event_date,
         min(d.date) AS min_any_event_date,
         max(d.date) FILTER (WHERE d.type = ANY (${ACCOUNTING_DOCUMENTS})) AS max_event_date,
         max(d.date) AS max_any_event_date,
         sum(${ownerSigned('d.total_amount')}) FILTER (
           WHERE businesses.can_settle_with_receipt = true AND (d.type = ANY (${RECEIPTS}))
         ) AS receipt_event_amount,
         sum(${ownerSigned('d.total_amount')}) FILTER (
           WHERE d.type = ANY (${INVOICES})
         ) AS invoice_event_amount,
         sum(${ownerSigned('d.vat_amount')}) FILTER (
           WHERE businesses.can_settle_with_receipt = true AND (d.type = ANY (${RECEIPTS}))
         ) AS receipt_vat_amount,
         sum(${ownerSigned('d.vat_amount')}) FILTER (
           WHERE d.type = ANY (${INVOICES})
         ) AS invoice_vat_amount,
         count(*) FILTER (WHERE d.type = ANY (${INVOICES})) AS invoices_count,
         count(*) FILTER (WHERE d.type = ANY (${RECEIPTS})) AS receipts_count,
         count(*) AS documents_count,
         count(*) FILTER (
           WHERE (d.type = ANY (${ACCOUNTING_DOCUMENTS}))
           AND (
             d.debtor_id IS NULL
             OR d.creditor_id IS NULL
             OR d.date IS NULL
             OR d.serial_number IS NULL
             OR d.vat_amount IS NULL
             OR d.total_amount IS NULL
             OR d.charge_id IS NULL
             OR d.currency_code IS NULL
           )
           OR d.type = 'UNPROCESSED'::accounter_schema.document_type
         ) > 0 AS invalid_documents,
         array_agg(d.currency_code) FILTER (
           WHERE (businesses.can_settle_with_receipt = true AND d.type = ANY (${RECEIPTS}))
           OR d.type = ANY (${INVOICES})
         ) AS currency_array,
         COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false) AS open_docs_flag
  FROM accounter_schema.documents d
  JOIN owner_charges oc ON oc.id = d.charge_id
  LEFT JOIN accounter_schema.businesses
    ON (d.creditor_id = oc.owner_id AND d.debtor_id = businesses.id)
    OR (d.creditor_id = businesses.id AND d.debtor_id = oc.owner_id)
  LEFT JOIN accounter_schema.documents_issued doc_issued ON d.id = doc_issued.id
  GROUP BY d.charge_id`;

const businessesByCharge = sql`
  SELECT base.charge_id,
         array_remove(base.business_array, oc.owner_id) AS business_array,
         array_remove(base.filtered_business_array, oc.owner_id) AS filtered_business_array
  FROM (
    SELECT b.charge_id,
           array_agg(DISTINCT b.business_id) AS business_array,
           array_remove(
             array_agg(DISTINCT CASE WHEN b.is_fee THEN NULL::uuid ELSE b.business_id END),
             NULL::uuid
           ) AS filtered_business_array
    FROM (
      ${join(
        [
          raw(`
      SELECT t.charge_id, t.business_id, t.is_fee
      FROM accounter_schema.transactions t
      JOIN owner_charges fc ON fc.id = t.charge_id
      WHERE t.business_id IS NOT NULL`),
          counterpartiesOf('owner_charges', 'documents', 'd', 'creditor_id', false),
          counterpartiesOf('owner_charges', 'documents', 'd', 'debtor_id', false),
          counterpartiesOf('owner_charges', 'ledger_records', 'lr', 'credit_entity1', true),
          counterpartiesOf('owner_charges', 'ledger_records', 'lr', 'credit_entity2', true),
          counterpartiesOf('owner_charges', 'ledger_records', 'lr', 'debit_entity1', true),
          counterpartiesOf('owner_charges', 'ledger_records', 'lr', 'debit_entity2', true),
        ],
        '\n      UNION',
      )}
    ) b
    GROUP BY b.charge_id
  ) base
  JOIN owner_charges oc ON oc.id = base.charge_id`;

export function similarChargesQuery(params: IGetSimilarChargesParams): Sql {
  const conditions: Sql[] = [];
  if (params.withMissingTags === true) {
    conditions.push(sql`tgc.tags_array IS NULL`);
  }
  if (params.withMissingDescription === true) {
    conditions.push(sql`c.user_description IS NULL`);
  }
  if (params.tagsDifferentThan != null) {
    const tags = params.tagsDifferentThan;
    conditions.push(
      sql`NOT ((tgc.tags_array @> ${tags}::UUID[]) AND (tgc.tags_array <@ ${tags}::UUID[]))`,
    );
  }
  if (params.descriptionDifferentThan != null) {
    conditions.push(
      sql`c.user_description IS DISTINCT FROM ${params.descriptionDifferentThan}::TEXT`,
    );
  }
  // The counterparty itself, or exactly the same set of businesses.
  conditions.push(sql`(
    (b.id IS NOT NULL AND b.id = ${params.businessId ?? null})
    OR (
      bbc.business_array IS NOT NULL
      AND bbc.business_array @> ${params.businessArray ?? null}
      AND bbc.business_array <@ ${params.businessArray ?? null}
    )
  )`);

  const ctes = [
    cte(
      'owner_charges',
      sql`SELECT c.* FROM accounter_schema.charges c WHERE c.owner_id = ${params.ownerId ?? null}`,
    ),
    cte('transactions_by_charge', transactionsByCharge),
    cte('documents_by_charge', documentsByCharge),
    cte('businesses_by_charge', businessesByCharge),
    cte('tags_by_charge', tagsByCharge('owner_charges')),
    cte('ledger_by_charge', ledgerByCharge('owner_charges')),
  ];

  return sql`
    WITH ${join(ctes, ',\n')}
    SELECT c.*
    FROM owner_charges c
    LEFT JOIN transactions_by_charge tbc ON tbc.charge_id = c.id
    LEFT JOIN documents_by_charge dbc ON dbc.charge_id = c.id
    LEFT JOIN businesses_by_charge bbc ON bbc.charge_id = c.id
    LEFT JOIN accounter_schema.businesses b
      ON b.id = bbc.filtered_business_array[1]
      AND array_length(bbc.filtered_business_array, 1) = 1
    LEFT JOIN tags_by_charge tgc ON tgc.charge_id = c.id
    LEFT JOIN ledger_by_charge lbc ON lbc.charge_id = c.id
    ${where(conditions)}
    ORDER BY (
      COALESCE(
        COALESCE(dbc.min_event_date, dbc.min_any_event_date),
        tbc.min_debit_date,
        tbc.min_event_date,
        lbc.min_value_date,
        lbc.min_invoice_date
      ),
      COALESCE(tbc.min_event_date, COALESCE(dbc.min_event_date, dbc.min_any_event_date)),
      c.id
    ) DESC`;
}
