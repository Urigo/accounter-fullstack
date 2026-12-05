import { sql, type Literal } from '@sequelize/core';

/**
 * Per-charge aggregate CTEs shared by the charges list (`getChargesByFilters`) and the similar
 * charges query. Each builder takes the name of the CTE holding the charges in scope and reads
 * only those charges' rows; that CTE is always aliased `fc` inside.
 *
 * These are fixed SQL: Sequelize's model API has no CTEs, FILTER clauses or array aggregates, so
 * the bodies are `sql` literals. What the builders add is naming, so each query reads as a list of
 * the aggregates it needs.
 */

export type Scope = 'filtered_charges' | 'owner_charges';

/** A named CTE: `name AS [MATERIALIZED] (body)`. */
export function cte(
  name: string,
  body: Literal,
  options: { materialized?: boolean } = {},
): Literal {
  return sql`${sql.identifier(name)} AS ${sql.literal(options.materialized ? 'MATERIALIZED ' : '')}(${body})`;
}

const scope = (name: Scope) => sql.identifier(name);

type DocumentType = 'INVOICE' | 'INVOICE_RECEIPT' | 'RECEIPT' | 'CREDIT_INVOICE' | 'PROFORMA';

/** `d.type = ANY (ARRAY['INVOICE'::accounter_schema.document_type, …])` */
function documentTypeIn(...types: DocumentType[]): Literal {
  const array = types.map(type => `'${type}'::accounter_schema.document_type`).join(', ');
  return sql.literal(`d.type = ANY (ARRAY[${array}])`);
}

const ACCOUNTING_DOCUMENT = documentTypeIn(
  'INVOICE',
  'INVOICE_RECEIPT',
  'RECEIPT',
  'CREDIT_INVOICE',
);
const INVOICE = documentTypeIn('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE');
const RECEIPT = documentTypeIn('RECEIPT', 'INVOICE_RECEIPT');
const PROFORMA = sql.literal(`d.type = 'PROFORMA'::accounter_schema.document_type`);
/** A receipt counts as settling the charge only when the counterparty can settle with one. */
const SETTLING_RECEIPT = sql`businesses.can_settle_with_receipt = true AND ${RECEIPT}`;

/** Positive when the owner is the creditor (income). */
const byCreditor = (amount: string) =>
  sql.literal(
    `${amount} * CASE WHEN d.creditor_id = fc.owner_id THEN 1 ELSE '-1'::integer END::double precision`,
  );
/** Negative when the owner is the debtor (expense); the JS-side sign convention. */
const byDebtor = (amount: string) =>
  sql.literal(
    `${amount} * CASE WHEN d.debtor_id = fc.owner_id THEN '-1'::integer ELSE 1 END::double precision`,
  );

export function yearsOfRelevance(from: Scope): Literal {
  return sql`
    SELECT cs.charge_id, array_agg(cs.year_of_relevance) AS years_of_relevance
    FROM accounter_schema.charge_spread cs
    JOIN ${scope(from)} fc ON fc.id = cs.charge_id
    GROUP BY cs.charge_id`;
}

export function transactionsByCharge(from: Scope): Literal {
  return sql`
    SELECT t.charge_id,
           min(t.event_date) AS min_event_date,
           max(t.event_date) AS max_event_date,
           min(COALESCE(t.debit_date_override, t.debit_date)) AS min_debit_date,
           max(COALESCE(t.debit_date_override, t.debit_date)) AS max_debit_date,
           min(COALESCE(t.debit_timestamp, t.debit_date)) AS min_debit_timestamp,
           max(COALESCE(t.debit_timestamp, t.debit_date)) AS max_debit_timestamp,
           COALESCE(sum(t.amount) FILTER (WHERE t.is_fee IS NOT TRUE), sum(t.amount)) AS fee_excluded_event_amount,
           COALESCE(
             array_agg(DISTINCT t.currency) FILTER (WHERE t.is_fee IS NOT TRUE),
             array_agg(DISTINCT t.currency)
           ) AS fee_excluded_currency_array,
           sum(t.amount) AS event_amount,
           count(*) AS transactions_count,
           count(*) FILTER (
             WHERE t.business_id IS NULL OR COALESCE(t.debit_date_override, t.debit_date) IS NULL
           ) > 0 AS invalid_transactions,
           count(*) FILTER (WHERE t.business_id IS NULL) > 0 AS missing_counterparty_transactions,
           array_agg(DISTINCT t.currency) AS currency_array,
           array_agg(DISTINCT t.account_id) AS account_array,
           string_agg(COALESCE(t.source_description, '') || ' ' || COALESCE(t.source_reference, ''), ' ') AS search_text
    FROM accounter_schema.transactions t
    JOIN ${scope(from)} fc ON fc.id = t.charge_id
    GROUP BY t.charge_id`;
}

export function documentsByCharge(from: Scope): Literal {
  return sql`
    SELECT d.charge_id,
           min(d.date) FILTER (WHERE ${ACCOUNTING_DOCUMENT}) AS min_event_date,
           min(d.date) AS min_any_event_date,
           max(d.date) FILTER (WHERE ${ACCOUNTING_DOCUMENT}) AS max_event_date,
           max(d.date) AS max_any_event_date,
           sum(${byCreditor('d.total_amount')}) FILTER (WHERE ${SETTLING_RECEIPT}) AS receipt_event_amount,
           sum(${byCreditor('d.total_amount')}) FILTER (WHERE ${INVOICE}) AS invoice_event_amount,
           sum(${byCreditor('d.vat_amount')}) FILTER (WHERE ${SETTLING_RECEIPT}) AS receipt_vat_amount,
           sum(${byCreditor('d.vat_amount')}) FILTER (WHERE ${INVOICE}) AS invoice_vat_amount,
           count(*) FILTER (WHERE ${INVOICE}) AS invoices_count,
           count(*) FILTER (WHERE ${RECEIPT}) AS receipts_count,
           count(*) AS documents_count,
           count(*) FILTER (
             WHERE (${ACCOUNTING_DOCUMENT})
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
           count(*) FILTER (
             WHERE ${ACCOUNTING_DOCUMENT} AND (d.creditor_id IS NULL OR d.debtor_id IS NULL)
           ) > 0 AS missing_counterparty_documents,
           array_agg(d.currency_code) FILTER (WHERE (${SETTLING_RECEIPT}) OR ${INVOICE}) AS currency_array,
           sum(${byDebtor('d.total_amount')}) FILTER (WHERE ${INVOICE}) AS js_invoice_event_amount,
           sum(${byDebtor('d.total_amount')}) FILTER (WHERE ${RECEIPT}) AS js_receipt_event_amount,
           sum(${byDebtor('d.total_amount')}) FILTER (WHERE ${PROFORMA}) AS js_proforma_event_amount,
           sum(${byDebtor('d.vat_amount')}) FILTER (WHERE ${INVOICE}) AS js_invoice_vat_amount,
           sum(${byDebtor('d.vat_amount')}) FILTER (WHERE ${RECEIPT}) AS js_receipt_vat_amount,
           array_agg(DISTINCT d.currency_code) FILTER (
             WHERE d.currency_code IS NOT NULL AND ${ACCOUNTING_DOCUMENT}
           ) AS js_accountancy_currency_array,
           array_agg(DISTINCT d.currency_code) FILTER (
             WHERE d.currency_code IS NOT NULL AND ${PROFORMA}
           ) AS js_proforma_currency_array,
           COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false) AS open_docs_flag,
           string_agg(COALESCE(d.description, '') || ' ' || COALESCE(d.remarks, '') || ' ' || COALESCE(d.serial_number, ''), ' ') AS search_text
    FROM accounter_schema.documents d
    JOIN ${scope(from)} fc ON fc.id = d.charge_id
    LEFT JOIN accounter_schema.businesses
      ON businesses.id = CASE
        WHEN d.creditor_id = fc.owner_id THEN d.debtor_id
        WHEN d.debtor_id = fc.owner_id THEN d.creditor_id
      END
    LEFT JOIN accounter_schema.documents_issued doc_issued ON d.id = doc_issued.id
    GROUP BY d.charge_id`;
  // The counterparty is whichever side of the document is not the owner. Written as an equality
  // (not "creditor = owner AND debtor = business OR ...") so Postgres can use a hash/index join
  // instead of a nested loop over every (document, business) pair.
}

/** Where a charge's counterparties come from, and whether each source counts as a fee. */
const COUNTERPARTY_SOURCES = [
  { table: 'transactions', column: 'business_id', isFee: 't.is_fee', alias: 't' },
  { table: 'documents', column: 'creditor_id', isFee: 'false', alias: 'd' },
  { table: 'documents', column: 'debtor_id', isFee: 'false', alias: 'd' },
  { table: 'ledger_records', column: 'credit_entity1', isFee: 'true', alias: 'lr' },
  { table: 'ledger_records', column: 'credit_entity2', isFee: 'true', alias: 'lr' },
  { table: 'ledger_records', column: 'debit_entity1', isFee: 'true', alias: 'lr' },
  { table: 'ledger_records', column: 'debit_entity2', isFee: 'true', alias: 'lr' },
  { table: 'misc_expenses', column: 'creditor_id', isFee: 'true', alias: 'me' },
  { table: 'misc_expenses', column: 'debtor_id', isFee: 'true', alias: 'me' },
] as const;

/**
 * Every counterparty of a charge, and those that are not fees (the candidates for its main
 * business), without the owner. The similar-charges query predates misc expenses as a source.
 */
export function businessesByCharge(from: Scope, options: { withMiscExpenses: boolean }): Literal {
  const sources = COUNTERPARTY_SOURCES.filter(
    source => options.withMiscExpenses || source.table !== 'misc_expenses',
  ).map(({ table, column, isFee, alias }) =>
    sql.literal(`
        SELECT ${alias}.charge_id, ${alias}.${column}, ${isFee} AS is_fee
        FROM accounter_schema.${table} ${alias}
        JOIN ${from} fc ON fc.id = ${alias}.charge_id
        WHERE ${alias}.${column} IS NOT NULL`),
  );
  return sql`
    SELECT base.charge_id,
           array_remove(base.business_array, fc.owner_id) AS business_array,
           array_remove(base.filtered_business_array, fc.owner_id) AS filtered_business_array
    FROM (
      SELECT b.charge_id,
             array_agg(DISTINCT b.business_id) AS business_array,
             array_remove(
               array_agg(DISTINCT CASE WHEN b.is_fee THEN NULL::uuid ELSE b.business_id END),
               NULL::uuid
             ) AS filtered_business_array
      FROM (${sql.join(sources, '\n        UNION')}) b
      GROUP BY b.charge_id
    ) base
    JOIN ${scope(from)} fc ON fc.id = base.charge_id`;
}

export function tagsByCharge(from: Scope): Literal {
  return sql`
    SELECT ct.charge_id, array_agg(ct.tag_id) AS tags_array
    FROM accounter_schema.charge_tags ct
    JOIN ${scope(from)} fc ON fc.id = ct.charge_id
    GROUP BY ct.charge_id`;
}

export function ledgerByCharge(from: Scope): Literal {
  return sql`
    SELECT count(DISTINCT x.id) AS ledger_count,
           array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid) AS ledger_financial_entities,
           min(x.value_date) AS min_value_date,
           max(x.value_date) AS max_value_date,
           min(x.invoice_date) AS min_invoice_date,
           max(x.invoice_date) AS max_invoice_date,
           x.charge_id
    FROM (
      SELECT lr.charge_id, lr.id, lr.value_date, lr.invoice_date,
             unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2]) AS financial_entity
      FROM accounter_schema.ledger_records lr
      JOIN ${scope(from)} fc ON fc.id = lr.charge_id
    ) x
    GROUP BY x.charge_id`;
}

/**
 * Securities executions a charge books directly (stock distributions) carry its only dates until a
 * ledger is generated for it.
 */
export function securitiesExecutionsByCharge(from: Scope): Literal {
  return sql`
    SELECT cse.charge_id,
           min(COALESCE(pst.value_date, pst.trade_date)) AS min_date,
           max(COALESCE(pst.value_date, pst.trade_date)) AS max_date
    FROM accounter_schema.charges_securities_executions cse
    JOIN ${scope(from)} fc ON fc.id = cse.charge_id
    JOIN accounter_schema.poalim_securities_transactions pst ON pst.id = cse.execution_id
    GROUP BY cse.charge_id`;
}
