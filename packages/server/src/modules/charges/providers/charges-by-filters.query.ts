/**
 * The SQL of `ChargesProvider.getChargesByFilters`, composed from named pieces with Prisma's `sql`
 * tag. The Prisma Client API has no common table expressions, `LATERAL`, `UNION`, aggregate
 * `FILTER`, window functions or array operators (`&&`, `@>`), so this query is SQL throughout;
 * what Prisma contributes is `Prisma.sql` / `join` / `empty` / `raw`, which bind every value as
 * a parameter and let the statement grow only by the pieces a call asks for.
 *
 * Shape of the statement:
 *
 *   WITH [search_matches], [excluded_matches], filtered_charges, <aggregates per charge>,
 *        enriched_charges, [mi_* — only with a missing-info filter]
 *   SELECT ec.*, abs_event_amount, total_count, missing_info
 *   FROM enriched_charges ec [missing-info joins]
 *   [WHERE <only the filters that are set>]
 *   ORDER BY <sort> [LIMIT] [OFFSET]
 */
import { Prisma } from '../../../__generated__/prisma/client.js';
import type { MissingChargeInfo } from '../../../shared/enums.js';

const { sql, join, empty, raw } = Prisma;
type Sql = Prisma.Sql;

/** What the statement filters, sorts and pages by; `null` (or an empty list) means "not set". */
export interface ChargesFilter {
  ownerIds: readonly (string | null | void)[] | null;
  ids: readonly (string | null | void)[] | null;
  freeText: string | null;
  freeTextNumeric: string | null;
  excludedFreeText: string | null;
  excludedFreeTextNumeric: string | null;
  businessIds: readonly string[] | null;
  excludedBusinessIds: readonly string[] | null;
  fromDate: string | null;
  fromAnyDate: string | null;
  toDate: string | null;
  toAnyDate: string | null;
  chargeType: string;
  type: string | null;
  withoutInvoice: boolean;
  withoutReceipt: boolean;
  withoutDocuments: boolean;
  withoutTransactions: boolean;
  withOpenDocuments: boolean;
  withoutLedger: boolean;
  accountantStatuses: readonly string[] | null;
  tags: readonly string[] | null;
  excludedTags: readonly string[] | null;
  withoutTags: boolean;
  businessTripIds: readonly string[] | null;
  accountIds: readonly string[] | null;
  excludedAccountIds: readonly string[] | null;
  withMissingCounterparty: boolean;
  missingInfo: readonly MissingChargeInfo[] | null;
  dividendPaymentBusinessIds: readonly string[];
  /** Exactly `true` or `false` sorts by `sortColumn`; anything else sorts by id alone. */
  asc: boolean | null | undefined;
  sortColumn: string | null | undefined;
  limit: number | string | null;
  offset: number | string | null;
}

// --- small helpers -----------------------------------------------------------------------------

/** `name AS (body)`, or `name AS MATERIALIZED (body)`. */
export function cte(name: string, body: Sql, { materialized = false } = {}): Sql {
  return sql`${raw(name)} AS ${materialized ? raw('MATERIALIZED ') : empty}(${body})`;
}

/** `WHERE a AND b ...`, or nothing when no condition is given. */
export function where(conditions: readonly Sql[]): Sql {
  return conditions.length ? sql`WHERE ${join(conditions, ' AND ')}` : empty;
}

/** `column ILIKE '%text%'` with the text bound as a parameter. */
function contains(column: string, text: string): Sql {
  return sql`${raw(column)} ILIKE '%' || ${text}::TEXT || '%'`;
}

function anyContains(columns: readonly string[], text: string): Sql {
  return join(
    columns.map(column => contains(column, text)),
    ' OR ',
  );
}

/** `ARRAY['A'::accounter_schema.document_type, ...]` */
export function documentTypes(...types: string[]): Sql {
  return raw(`ARRAY[${types.map(t => `'${t}'::accounter_schema.document_type`).join(', ')}]`);
}

const ACCOUNTING_DOCUMENTS = documentTypes(
  'INVOICE',
  'INVOICE_RECEIPT',
  'RECEIPT',
  'CREDIT_INVOICE',
);
const INVOICES = documentTypes('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE');
const RECEIPTS = documentTypes('RECEIPT', 'INVOICE_RECEIPT');

/**
 * `column` signed from the owner's side of the document. `creditor` reads "+ when the owner is the
 * creditor, - otherwise"; `debtor` reads "- when the owner is the debtor, + otherwise".
 */
function ownerSigned(column: string, by: 'creditor' | 'debtor'): Sql {
  return by === 'creditor'
    ? raw(
        `${column} * CASE WHEN d.creditor_id = fc.owner_id THEN 1 ELSE '-1'::integer END::double precision`,
      )
    : raw(
        `${column} * CASE WHEN d.debtor_id = fc.owner_id THEN '-1'::integer ELSE 1 END::double precision`,
      );
}

// --- which charges: free text, ids, owners ----------------------------------------------------

/**
 * The ids of the charges whose own text, transactions, documents or counterparties mention
 * `text` (and, for a term with a digit in it, whose amounts do). Used for both the search and the
 * exclusion side.
 */
function chargesMentioning(text: string, numeric: string | null): Sql {
  const branches = [
    sql`SELECT id FROM accounter_schema.charges WHERE ${contains('user_description', text)}`,
    sql`SELECT charge_id FROM accounter_schema.transactions
        WHERE ${anyContains(['source_description', 'source_reference'], text)}`,
    sql`SELECT charge_id FROM accounter_schema.documents
        WHERE ${anyContains(['description', 'remarks', 'serial_number'], text)}`,
  ];
  if (numeric) {
    // Thousands separators are already stripped, so "1,234.56" matches the stored 1234.56.
    branches.push(
      sql`SELECT charge_id FROM accounter_schema.transactions
          WHERE ${anyContains(['amount::TEXT', 'ABS(amount)::TEXT'], numeric)}`,
      sql`SELECT charge_id FROM accounter_schema.documents
          WHERE ${anyContains(
            [
              'total_amount::TEXT',
              'ABS(total_amount)::TEXT',
              'vat_amount::TEXT',
              'ABS(vat_amount)::TEXT',
            ],
            numeric,
          )}`,
    );
  }
  // Counterparty names: of the transactions, and of either side of the documents.
  branches.push(
    sql`SELECT t.charge_id FROM accounter_schema.transactions t
        JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id
        WHERE ${contains('fe.name', text)}`,
    sql`SELECT d.charge_id FROM accounter_schema.documents d
        JOIN accounter_schema.financial_entities fe ON fe.id = d.creditor_id
        WHERE ${contains('fe.name', text)}`,
    sql`SELECT d.charge_id FROM accounter_schema.documents d
        JOIN accounter_schema.financial_entities fe ON fe.id = d.debtor_id
        WHERE ${contains('fe.name', text)}`,
  );
  return join(branches, '\nUNION\n');
}

/**
 * The "source of truth" for the rest of the query: the charges that pass the text search, the
 * id and owner lists, and the text exclusion. A charge with no text at all never enters
 * `excluded_matches`, so "does not mention X" keeps it.
 */
function filteredCharges(filter: ChargesFilter): Sql {
  const conditions: Sql[] = [];
  if (filter.ids) {
    conditions.push(sql`c.id IN (${join(filter.ids)})`);
  }
  if (filter.ownerIds) {
    conditions.push(sql`c.owner_id IN (${join(filter.ownerIds)})`);
  }
  if (filter.excludedFreeText) {
    conditions.push(sql`NOT EXISTS (SELECT 1 FROM excluded_matches em WHERE em.id = c.id)`);
  }
  return sql`
    SELECT c.*
    FROM accounter_schema.charges c
    ${filter.freeText ? sql`INNER JOIN search_matches sm ON c.id = sm.id` : empty}
    ${where(conditions)}`;
}

// --- aggregates per charge --------------------------------------------------------------------

const yearsOfRelevance = sql`
  SELECT cs.charge_id,
         array_agg(cs.year_of_relevance) AS years_of_relevance
  FROM accounter_schema.charge_spread cs
  JOIN filtered_charges fc ON fc.id = cs.charge_id
  GROUP BY cs.charge_id`;

const transactionsByCharge = sql`
  SELECT t.charge_id,
         min(t.event_date) AS min_event_date,
         max(t.event_date) AS max_event_date,
         min(COALESCE(t.debit_date_override, t.debit_date)) AS min_debit_date,
         max(COALESCE(t.debit_date_override, t.debit_date)) AS max_debit_date,
         min(COALESCE(t.debit_timestamp, t.debit_date)) AS min_debit_timestamp,
         max(COALESCE(t.debit_timestamp, t.debit_date)) AS max_debit_timestamp,
         COALESCE(
           sum(t.amount) FILTER (WHERE t.is_fee IS NOT TRUE),
           sum(t.amount)
         ) AS fee_excluded_event_amount,
         COALESCE(
           array_agg(DISTINCT t.currency) FILTER (WHERE t.is_fee IS NOT TRUE),
           array_agg(DISTINCT t.currency)
         ) AS fee_excluded_currency_array,
         sum(t.amount) AS event_amount,
         count(*) AS transactions_count,
         count(*) FILTER (
           WHERE t.business_id IS NULL
           OR COALESCE(t.debit_date_override, t.debit_date) IS NULL
         ) > 0 AS invalid_transactions,
         count(*) FILTER (WHERE t.business_id IS NULL) > 0 AS missing_counterparty_transactions,
         array_agg(DISTINCT t.currency) AS currency_array,
         array_agg(DISTINCT t.account_id) AS account_array,
         string_agg(COALESCE(t.source_description, '') || ' ' || COALESCE(t.source_reference, ''), ' ') AS search_text
  FROM accounter_schema.transactions t
  JOIN filtered_charges fc ON fc.id = t.charge_id
  GROUP BY t.charge_id`;

const documentsByCharge = sql`
  SELECT d.charge_id,
         min(d.date) FILTER (WHERE d.type = ANY (${ACCOUNTING_DOCUMENTS})) AS min_event_date,
         min(d.date) AS min_any_event_date,
         max(d.date) FILTER (WHERE d.type = ANY (${ACCOUNTING_DOCUMENTS})) AS max_event_date,
         max(d.date) AS max_any_event_date,
         sum(${ownerSigned('d.total_amount', 'creditor')}) FILTER (
           WHERE businesses.can_settle_with_receipt = true AND d.type = ANY (${RECEIPTS})
         ) AS receipt_event_amount,
         sum(${ownerSigned('d.total_amount', 'creditor')}) FILTER (
           WHERE d.type = ANY (${INVOICES})
         ) AS invoice_event_amount,
         sum(${ownerSigned('d.vat_amount', 'creditor')}) FILTER (
           WHERE businesses.can_settle_with_receipt = true AND d.type = ANY (${RECEIPTS})
         ) AS receipt_vat_amount,
         sum(${ownerSigned('d.vat_amount', 'creditor')}) FILTER (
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
         count(*) FILTER (
           WHERE d.type = ANY (${ACCOUNTING_DOCUMENTS})
           AND (d.creditor_id IS NULL OR d.debtor_id IS NULL)
         ) > 0 AS missing_counterparty_documents,
         array_agg(d.currency_code) FILTER (
           WHERE (businesses.can_settle_with_receipt = true AND d.type = ANY (${RECEIPTS}))
           OR d.type = ANY (${INVOICES})
         ) AS currency_array,
         sum(${ownerSigned('d.total_amount', 'debtor')}) FILTER (
           WHERE d.type = ANY (${INVOICES})
         ) AS js_invoice_event_amount,
         sum(${ownerSigned('d.total_amount', 'debtor')}) FILTER (
           WHERE d.type = ANY (${RECEIPTS})
         ) AS js_receipt_event_amount,
         sum(${ownerSigned('d.total_amount', 'debtor')}) FILTER (
           WHERE d.type = 'PROFORMA'::accounter_schema.document_type
         ) AS js_proforma_event_amount,
         sum(${ownerSigned('d.vat_amount', 'debtor')}) FILTER (
           WHERE d.type = ANY (${INVOICES})
         ) AS js_invoice_vat_amount,
         sum(${ownerSigned('d.vat_amount', 'debtor')}) FILTER (
           WHERE d.type = ANY (${RECEIPTS})
         ) AS js_receipt_vat_amount,
         array_agg(DISTINCT d.currency_code) FILTER (
           WHERE d.currency_code IS NOT NULL AND d.type = ANY (${ACCOUNTING_DOCUMENTS})
         ) AS js_accountancy_currency_array,
         array_agg(DISTINCT d.currency_code) FILTER (
           WHERE d.currency_code IS NOT NULL AND d.type = 'PROFORMA'::accounter_schema.document_type
         ) AS js_proforma_currency_array,
         COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false) AS open_docs_flag,
         string_agg(COALESCE(d.description, '') || ' ' || COALESCE(d.remarks, '') || ' ' || COALESCE(d.serial_number, ''), ' ') AS search_text
  FROM accounter_schema.documents d
  JOIN filtered_charges fc ON fc.id = d.charge_id
  -- The counterparty is whichever side of the document is not the owner. Written as an equality
  -- (not "creditor = owner AND debtor = business OR ...") so Postgres can use a hash/index join
  -- instead of a nested loop over every (document, business) pair.
  LEFT JOIN accounter_schema.businesses
    ON businesses.id = CASE
      WHEN d.creditor_id = fc.owner_id THEN d.debtor_id
      WHEN d.debtor_id = fc.owner_id THEN d.creditor_id
    END
  LEFT JOIN accounter_schema.documents_issued doc_issued ON d.id = doc_issued.id
  GROUP BY d.charge_id`;

/** `SELECT charge_id, <column>, <isFee> AS is_fee` from `table`, for the charges of `source`. */
export function counterpartiesOf(
  source: string,
  table: string,
  alias: string,
  column: string,
  isFee: boolean,
): Sql {
  return raw(`
      SELECT ${alias}.charge_id, ${alias}.${column}, ${isFee} AS is_fee
      FROM accounter_schema.${table} ${alias}
      JOIN ${source} fc ON fc.id = ${alias}.charge_id
      WHERE ${alias}.${column} IS NOT NULL`);
}

/**
 * Every business a charge touches (its transactions, both sides of its documents, every side of
 * its ledger records and of its misc expenses), without the owner; the "main" list drops the fee
 * and ledger-only ones.
 */
const businessesByCharge = sql`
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
    FROM (
      ${join(
        [
          raw(`
      SELECT t.charge_id, t.business_id, t.is_fee
      FROM accounter_schema.transactions t
      JOIN filtered_charges fc ON fc.id = t.charge_id
      WHERE t.business_id IS NOT NULL`),
          counterpartiesOf('filtered_charges', 'documents', 'd', 'creditor_id', false),
          counterpartiesOf('filtered_charges', 'documents', 'd', 'debtor_id', false),
          counterpartiesOf('filtered_charges', 'ledger_records', 'lr', 'credit_entity1', true),
          counterpartiesOf('filtered_charges', 'ledger_records', 'lr', 'credit_entity2', true),
          counterpartiesOf('filtered_charges', 'ledger_records', 'lr', 'debit_entity1', true),
          counterpartiesOf('filtered_charges', 'ledger_records', 'lr', 'debit_entity2', true),
          counterpartiesOf('filtered_charges', 'misc_expenses', 'me', 'creditor_id', true),
          counterpartiesOf('filtered_charges', 'misc_expenses', 'me', 'debtor_id', true),
        ],
        '\n      UNION',
      )}
    ) b
    GROUP BY b.charge_id
  ) base
  JOIN filtered_charges fc ON fc.id = base.charge_id`;

/** The tags of each charge of `source`. Shared with the similar-charges query. */
export function tagsByCharge(source: string): Sql {
  return raw(`
  SELECT ct.charge_id,
         array_agg(ct.tag_id) AS tags_array
  FROM accounter_schema.charge_tags ct
  JOIN ${source} fc ON fc.id = ct.charge_id
  GROUP BY ct.charge_id`);
}

/** Ledger counts, counterparties and dates of each charge of `source`. Shared likewise. */
export function ledgerByCharge(source: string): Sql {
  return raw(`
  SELECT count(DISTINCT x.id) AS ledger_count,
         array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid) AS ledger_financial_entities,
         min(x.value_date) AS min_value_date,
         max(x.value_date) AS max_value_date,
         min(x.invoice_date) AS min_invoice_date,
         max(x.invoice_date) AS max_invoice_date,
         x.charge_id
  FROM (
    SELECT lr.charge_id,
           lr.id,
           lr.value_date,
           lr.invoice_date,
           unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2]) AS financial_entity
    FROM accounter_schema.ledger_records lr
    JOIN ${source} fc ON fc.id = lr.charge_id
  ) x
  GROUP BY x.charge_id`);
}

/**
 * Securities executions a charge books directly (stock distributions) carry its only dates until a
 * ledger is generated for it.
 */
const securitiesExecutionsByCharge = sql`
  SELECT cse.charge_id,
         min(COALESCE(pst.value_date, pst.trade_date)) AS min_date,
         max(COALESCE(pst.value_date, pst.trade_date)) AS max_date
  FROM accounter_schema.charges_securities_executions cse
  JOIN filtered_charges fc ON fc.id = cse.charge_id
  JOIN accounter_schema.poalim_securities_transactions pst ON pst.id = cse.execution_id
  GROUP BY cse.charge_id`;

/**
 * One row per charge with everything above. Enum arrays are cast to TEXT[]: node-postgres has no
 * array parser registered for the custom accounter_schema.currency OID, so a currency[] would
 * arrive in JS as the raw array literal ('{USD}') rather than an array.
 */
const enrichedCharges = sql`
  SELECT
    c.id,
    c.owner_id,
    c.is_property,
    c.accountant_status,
    c.user_description,
    c.created_at,
    c.updated_at,
    COALESCE(c.tax_category_id, tcm.tax_category_id) AS tax_category_id,
    COALESCE(
      CASE
        WHEN dbc.invoices_count > 0 THEN dbc.js_invoice_event_amount
        WHEN dbc.receipts_count > 0 THEN dbc.js_receipt_event_amount
        ELSE dbc.js_proforma_event_amount
      END::numeric,
      tbc.event_amount
    ) AS event_amount,
    tbc.min_event_date AS transactions_min_event_date,
    tbc.max_event_date AS transactions_max_event_date,
    tbc.min_debit_date AS transactions_min_debit_date,
    tbc.max_debit_date AS transactions_max_debit_date,
    tbc.min_debit_timestamp AS transactions_min_debit_timestamp,
    tbc.max_debit_timestamp AS transactions_max_debit_timestamp,
    tbc.fee_excluded_event_amount AS transactions_fee_excluded_amount,
    tbc.account_array,
    tbc.fee_excluded_currency_array::TEXT[] AS transactions_fee_excluded_currencies,
    tbc.event_amount AS transactions_event_amount,
    CASE
      WHEN array_length(tbc.currency_array, 1) = 1 THEN tbc.currency_array[1]
      ELSE NULL::accounter_schema.currency
    END AS transactions_currency,
    tbc.transactions_count,
    tbc.invalid_transactions,
    tbc.missing_counterparty_transactions,
    dbc.missing_counterparty_documents,
    COALESCE(dbc.min_event_date, dbc.min_any_event_date) AS documents_min_date,
    COALESCE(dbc.max_event_date, dbc.max_any_event_date) AS documents_max_date,
    COALESCE(dbc.invoice_event_amount, dbc.receipt_event_amount) AS documents_event_amount,
    COALESCE(dbc.invoice_vat_amount, dbc.receipt_vat_amount) AS documents_vat_amount,
    dbc.js_invoice_event_amount AS documents_invoice_amount,
    dbc.js_receipt_event_amount AS documents_receipt_amount,
    dbc.js_proforma_event_amount AS documents_proforma_amount,
    dbc.js_invoice_vat_amount AS documents_invoice_vat_amount,
    dbc.js_receipt_vat_amount AS documents_receipt_vat_amount,
    dbc.js_accountancy_currency_array::TEXT[] AS documents_accountancy_currencies,
    dbc.js_proforma_currency_array::TEXT[] AS documents_proforma_currencies,
    CASE
      WHEN array_length(dbc.currency_array, 1) = 1 THEN dbc.currency_array[1]
      ELSE NULL::accounter_schema.currency
    END AS documents_currency,
    dbc.invoices_count,
    dbc.receipts_count,
    dbc.documents_count,
    dbc.invalid_documents,
    dbc.open_docs_flag,
    bbc.business_array,
    bbc.filtered_business_array AS main_business_array,
    b.id AS business_id,
    COALESCE(b.can_settle_with_receipt, false) AS can_settle_with_receipt,
    tgc.tags_array AS tags,
    btc.business_trip_id,
    lbc.ledger_count,
    lbc.ledger_financial_entities,
    lbc.min_value_date AS ledger_min_value_date,
    lbc.max_value_date AS ledger_max_value_date,
    lbc.min_invoice_date AS ledger_min_invoice_date,
    lbc.max_invoice_date AS ledger_max_invoice_date,
    sebc.min_date AS securities_executions_min_date,
    sebc.max_date AS securities_executions_max_date,
    y.years_of_relevance,
    c.invoice_payment_currency_diff,
    c.type,
    c.optional_vat,
    COALESCE(b.no_invoices_required, false) AS no_invoices_required,
    c.documents_optional_flag
  FROM filtered_charges c
  LEFT JOIN transactions_by_charge tbc ON tbc.charge_id = c.id
  LEFT JOIN documents_by_charge dbc ON dbc.charge_id = c.id
  LEFT JOIN businesses_by_charge bbc ON bbc.charge_id = c.id
  LEFT JOIN accounter_schema.businesses b
    ON b.id = bbc.filtered_business_array[1]
    AND array_length(bbc.filtered_business_array, 1) = 1
  LEFT JOIN accounter_schema.business_tax_category_match tcm
    ON tcm.business_id = b.id
    AND tcm.owner_id = c.owner_id
  LEFT JOIN tags_by_charge tgc ON tgc.charge_id = c.id
  LEFT JOIN accounter_schema.business_trip_charges btc ON btc.charge_id = c.id
  LEFT JOIN ledger_by_charge lbc ON lbc.charge_id = c.id
  LEFT JOIN securities_executions_by_charge sebc ON sebc.charge_id = c.id
  LEFT JOIN years_of_relevance y ON y.charge_id = c.id
  LEFT JOIN (
    SELECT DISTINCT charge_id
    FROM accounter_schema.depreciation
  ) d ON d.charge_id = c.id`;

// --- missing info ------------------------------------------------------------------------------
//
// What validateCharge (helpers/validate.helper.ts) reports a charge as missing, worked out in SQL
// so the list can filter by it. Same reasons, same order, and each step names the TypeScript it
// mirrors. Two deliberate differences: it uses the admin context of the owner of each charge (the
// TypeScript uses that of the request), and an invoice whose exchange rate is missing counts as
// missing its allocation number (the TypeScript throws). Added to the statement only when the
// filter asks for it.

/** getAllSecurityBusinessIds */
const miSecurityBusinesses = sql`SELECT bs.id FROM accounter_schema.businesses_securities bs`;

/**
 * linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
 * securities of those it does when it is a securities charge (by Poalim key, else by ISIN)
 */
const miExecutions = sql`
  SELECT
    cse.charge_id,
    array_remove(
      array_agg(DISTINCT COALESCE(by_key.business_id, by_isin.business_id)),
      NULL
    ) AS linked_business_ids
  FROM accounter_schema.charges_securities_executions cse
  JOIN filtered_charges fc ON fc.id = cse.charge_id
  LEFT JOIN accounter_schema.poalim_securities_transactions pst
    ON pst.id = cse.execution_id
    AND pst.owner_id = fc.owner_id
    AND fc.type = 'FOREIGN_SECURITIES'
  LEFT JOIN accounter_schema.security_identifiers by_key
    ON by_key.owner_id = fc.owner_id
    AND by_key.identifier_type = 'POALIM_SECURITY_KEY'
    AND by_key.identifier_value = pst.security
  LEFT JOIN accounter_schema.security_identifiers by_isin
    ON by_key.business_id IS NULL
    AND by_isin.owner_id = fc.owner_id
    AND by_isin.identifier_type = 'ISIN'
    AND by_isin.identifier_value = NULLIF(pst.isin, '')
  GROUP BY cse.charge_id`;

/** pruneOffsettingSecurityCandidates: the securities whose trades in a charge net to zero in every currency */
const miOffsetting = sql`
  SELECT offsetting.charge_id, array_agg(offsetting.business_id) AS business_ids
  FROM (
    SELECT nets.charge_id, nets.business_id
    FROM (
      SELECT t.charge_id, t.business_id, round(sum(t.amount)::NUMERIC, 2) AS net
      FROM accounter_schema.transactions t
      JOIN filtered_charges fc ON fc.id = t.charge_id
      JOIN mi_security_businesses sb ON sb.id = t.business_id
      WHERE t.is_fee IS NOT TRUE
      GROUP BY t.charge_id, t.business_id, t.currency
    ) nets
    GROUP BY nets.charge_id, nets.business_id
    HAVING bool_and(nets.net = 0)
  ) offsetting
  GROUP BY offsetting.charge_id`;

/**
 * basicDocumentValidation, and validateDocumentAllocation for the invoices it asks an allocation
 * number of. The bar is the amount before VAT in the local currency of the owner, at the latest
 * rate on or before the date of the document, against the bar for its year.
 */
const miDocuments = sql`
  SELECT
    d.charge_id,
    bool_or(NOT CASE
      WHEN d.type = 'UNPROCESSED' THEN FALSE
      WHEN d.type = 'OTHER' THEN TRUE
      ELSE d.debtor_id IS NOT NULL
        AND d.creditor_id IS NOT NULL
        AND d.date IS NOT NULL
        AND d.total_amount IS NOT NULL
        AND d.currency_code IS NOT NULL
        AND COALESCE(d.serial_number, '') <> ''
        AND d.charge_id IS NOT NULL
        AND (d.type NOT IN ('INVOICE', 'CREDIT_INVOICE', 'INVOICE_RECEIPT') OR d.vat_amount IS NOT NULL)
    END) AS has_invalid,
    bool_or(
      d.type IN ('INVOICE', 'INVOICE_RECEIPT')
      AND COALESCE(d.vat_amount, 0) <> 0
      AND (
        d.date IS NULL
        OR COALESCE(d.total_amount, 0) = 0
        OR d.currency_code IS NULL
        OR (
          COALESCE(d.allocation_number, '') = ''
          AND d.date >= '2025-01-01'
          AND NOT COALESCE((
            SELECT (abs(d.total_amount) - abs(d.vat_amount)) * CASE
                WHEN d.currency_code = uc.default_local_currency THEN 1
                ELSE CASE d.currency_code
                  WHEN 'USD' THEN er.usd
                  WHEN 'EUR' THEN er.eur
                  WHEN 'GBP' THEN er.gbp
                  WHEN 'CAD' THEN er.cad
                  WHEN 'JPY' THEN er.jpy
                  WHEN 'AUD' THEN er.aud
                  WHEN 'SEK' THEN er.sek
                END::DOUBLE PRECISION
              END < CASE
                WHEN EXTRACT(YEAR FROM d.date) = 2025 THEN 20000
                WHEN EXTRACT(YEAR FROM d.date) = 2026 AND EXTRACT(MONTH FROM d.date) < 6 THEN 10000
                ELSE 5000
              END
            FROM (SELECT 1) one
            LEFT JOIN LATERAL (
              SELECT * FROM accounter_schema.exchange_rates er
              WHERE er.exchange_date <= d.date
              ORDER BY er.exchange_date DESC
              LIMIT 1
            ) er ON d.currency_code <> uc.default_local_currency
          ), FALSE)
        )
      )
    ) AS missing_allocation_number
  FROM accounter_schema.documents d
  JOIN filtered_charges fc ON fc.id = d.charge_id
  JOIN accounter_schema.user_context uc ON uc.owner_id = fc.owner_id
  GROUP BY d.charge_id`;

/** One row per charge, so the list below joins the lot once */
const miFacts = sql`
  SELECT
    fc.id AS charge_id,
    uc.bank_deposit_business_id,
    uc.securities_context,
    uc.dividend_withholding_tax_business_id,
    uc.vat_business_id,
    uc.isracard_business_id,
    uc.amex_business_id,
    uc.cal_business_id,
    uc.otsar_hahayal_credit_card_business_id,
    uc.general_fee_tax_category_id,
    uc.locality,
    mx.charge_id IS NOT NULL AS has_executions,
    COALESCE(mx.linked_business_ids, '{}'::UUID[]) AS linked_business_ids,
    COALESCE(mo.business_ids, '{}'::UUID[]) AS offsetting_business_ids,
    md.has_invalid AS has_invalid_documents,
    md.missing_allocation_number
  FROM filtered_charges fc
  JOIN accounter_schema.user_context uc ON uc.owner_id = fc.owner_id
  LEFT JOIN mi_executions mx ON mx.charge_id = fc.id
  LEFT JOIN mi_offsetting mo ON mo.charge_id = fc.id
  LEFT JOIN mi_documents md ON md.charge_id = fc.id`;

const missingInfoCtes = [
  cte('mi_security_businesses', miSecurityBusinesses),
  cte('mi_executions', miExecutions),
  cte('mi_offsetting', miOffsetting),
  cte('mi_documents', miDocuments),
  cte('mi_facts', miFacts),
];

/**
 * The main counterparty and the requirements that follow from it. The steps are per-charge
 * expressions over the CTEs above, each ending in OFFSET 0 so Postgres computes it once: without
 * it the planner copies a step into every expression that reads it.
 */
function mainBusinessAndRequirements(dividendPaymentBusinessIds: readonly string[]): Sql {
  return sql`
  SELECT biz.main_business_id, ct.charge_type, ct.is_general_fees, req.*
  FROM (
    -- getChargeBusinesses: the candidates for main counterparty
    SELECT
      COALESCE(ec.main_business_array, '{}'::UUID[]) AS sql_main,
      COALESCE(ec.main_business_array, '{}'::UUID[]) || ARRAY(
        SELECT unnest(f.linked_business_ids)
        EXCEPT
        SELECT unnest(COALESCE(ec.main_business_array, '{}'::UUID[]))
      ) AS candidates,
      COALESCE(ec.business_array, '{}'::UUID[])
        || f.linked_business_ids AS all_business_ids,
      (SELECT COALESCE(array_agg(sb.id), '{}'::UUID[]) FROM mi_security_businesses sb) AS security_ids
    OFFSET 0
  ) cand
  -- pruneOffsettingSecurityCandidates: when a security carries exposure, the securities that
  -- net to zero give way
  CROSS JOIN LATERAL (
    SELECT
      CASE WHEN cardinality(cand.candidates) > 1 AND kept && cand.security_ids
        THEN kept ELSE cand.candidates
      END AS main_ids
    FROM (
      SELECT ARRAY(
        SELECT u FROM unnest(cand.candidates) u
        WHERE NOT u = ANY (f.offsetting_business_ids)
      ) AS kept
      OFFSET 0
    ) k
    OFFSET 0
  ) narrowed
  CROSS JOIN LATERAL (
    SELECT
      CASE
        WHEN cardinality(cand.candidates) > cardinality(cand.sql_main)
          THEN CASE WHEN cardinality(narrowed.main_ids) = 1 THEN narrowed.main_ids[1] END
        ELSE COALESCE(
          ec.business_id,
          CASE WHEN cardinality(cand.sql_main) > 1 AND cardinality(narrowed.main_ids) = 1
            THEN narrowed.main_ids[1]
          END
        )
      END AS main_business_id,
      cardinality(narrowed.main_ids) > 1
        AND narrowed.main_ids <@ cand.security_ids AS spans_several_securities
    OFFSET 0
  ) biz
  -- getChargeType / deriveChargeType
  CROSS JOIN LATERAL (
    SELECT COALESCE(ec.type, CASE
      WHEN ec.business_trip_id IS NOT NULL THEN 'BUSINESS_TRIP'
      WHEN f.bank_deposit_business_id IS NOT NULL
        AND (biz.main_business_id = f.bank_deposit_business_id
             OR f.bank_deposit_business_id = ANY (cand.all_business_ids)) THEN 'BANK_DEPOSIT'
      WHEN biz.main_business_id = ANY (cand.security_ids)
        OR cand.all_business_ids && cand.security_ids
        OR lower(f.securities_context ->> 'foreignSecuritiesBusinessId')
          = ANY ((cand.all_business_ids || biz.main_business_id)::TEXT[])
        THEN 'FOREIGN_SECURITIES'
      -- account_array is already distinct
      WHEN cardinality(array_remove(ec.account_array, NULL)) > 1 THEN 'INTERNAL'
      WHEN cand.all_business_ids && (
        ARRAY[f.dividend_withholding_tax_business_id] || ${dividendPaymentBusinessIds}::UUID[]
      ) THEN 'DIVIDEND'
      WHEN biz.main_business_id = f.vat_business_id THEN 'VAT'
      WHEN biz.main_business_id = ANY (ARRAY[
        f.isracard_business_id,
        f.amex_business_id,
        f.cal_business_id,
        f.otsar_hahayal_credit_card_business_id
      ]) THEN 'CREDITCARD_BANK'
      ELSE 'COMMON'
    END::accounter_schema.charge_type) AS charge_type,
    COALESCE(ec.tax_category_id = f.general_fee_tax_category_id, FALSE) AS is_general_fees
    OFFSET 0
  ) ct
  CROSS JOIN LATERAL (
    SELECT
      ct.charge_type = 'FOREIGN_SECURITIES' AND f.has_executions AS books_security_executions,
      ct.charge_type = 'FOREIGN_SECURITIES' AND biz.spans_several_securities AS is_multi_security,
      ct.charge_type IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ct.is_general_fees AS business_not_required
    OFFSET 0
  ) req`;
}

/** The reasons, in validateCharge's order, from the per-reason verdicts of `r`. */
const missingInfoList = sql`
  SELECT array_remove(ARRAY[
    CASE WHEN NOT r.business_is_fine THEN 'COUNTERPARTY' END,
    CASE WHEN NOT r.documents_are_fine THEN 'DOCUMENTS' END,
    CASE WHEN NOT r.transactions_are_fine THEN 'TRANSACTIONS' END,
    CASE WHEN NOT r.description_is_fine THEN 'DESCRIPTION' END,
    CASE WHEN COALESCE(array_length(ec.tags, 1), 0) = 0 THEN 'TAGS' END,
    CASE WHEN NOT r.vat_is_fine THEN 'VAT' END,
    CASE WHEN NOT r.tax_category_is_fine THEN 'TAX_CATEGORY' END
  ]::TEXT[], NULL) AS missing_info
  FROM (
    SELECT mb.charge_type NOT IN (
        'PAYROLL', 'INTERNAL', 'DIVIDEND', 'CONVERSION', 'VAT', 'CREDITCARD_BANK', 'FINANCIAL',
        'BUSINESS_TRIP', 'BANK_DEPOSIT', 'FOREIGN_SECURITIES'
      )
      AND NOT mb.is_general_fees
      AND b.no_invoices_required IS NOT TRUE
      AND ec.documents_optional_flag IS NOT TRUE AS should_have_documents
    OFFSET 0
  ) sd
  CROSS JOIN LATERAL (
    SELECT
      mb.business_not_required
        OR b.id IS NOT NULL
        OR (mb.books_security_executions AND mb.main_business_id IS NULL)
        OR mb.is_multi_security AS business_is_fine,
      NOT sd.should_have_documents
        OR (
          f.has_invalid_documents IS NOT TRUE
          AND (
            COALESCE(ec.invoices_count, 0) > 0
            OR (b.can_settle_with_receipt IS TRUE AND COALESCE(ec.receipts_count, 0) > 0)
          )
          AND f.missing_allocation_number IS NOT TRUE
        ) AS documents_are_fine,
      mb.charge_type = 'FINANCIAL'
        OR (
          (COALESCE(ec.transactions_count, 0) >= 1 OR mb.books_security_executions)
          AND ec.invalid_transactions IS NOT TRUE
        ) AS transactions_are_fine,
      -- String.prototype.trim: whitespace and line terminators
      length(btrim(
        COALESCE(ec.user_description, ''),
        (SELECT string_agg(chr(code), '') FROM unnest(
          ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279]
          || ARRAY(SELECT generate_series(8192, 8202))
        ) code)
      )) > 0 AS description_is_fine,
      NOT sd.should_have_documents
        OR mb.is_general_fees
        OR (
          COALESCE(ec.documents_invoice_vat_amount, ec.documents_receipt_vat_amount) IS NOT NULL
          AND (
            ec.optional_vat IS TRUE
            OR (b.id IS NOT NULL AND (
              b.country IS DISTINCT FROM f.locality
              OR b.exempt_dealer IS TRUE
              OR b.optional_vat IS TRUE
            ))
            OR COALESCE(ec.documents_invoice_vat_amount, ec.documents_receipt_vat_amount) <> 0
          )
        ) AS vat_is_fine,
      mb.charge_type IN ('PAYROLL', 'INTERNAL', 'FOREIGN_SECURITIES')
        OR ec.tax_category_id IS NOT NULL AS tax_category_is_fine
    OFFSET 0
  ) r
  WHERE f.charge_id IS NOT NULL`;

function missingInfoJoins(dividendPaymentBusinessIds: readonly string[]): Sql {
  return sql`
  LEFT JOIN mi_facts f ON f.charge_id = ec.id
  LEFT JOIN LATERAL (${mainBusinessAndRequirements(dividendPaymentBusinessIds)}) mb ON TRUE
  LEFT JOIN accounter_schema.businesses b
    ON NOT mb.business_not_required AND b.id = mb.main_business_id
  LEFT JOIN LATERAL (${missingInfoList}) mi ON TRUE`;
}

// --- the list: filters, sort, page -------------------------------------------------------------

const FIRST_DATE = sql`COALESCE(ec.documents_min_date, ec.transactions_min_event_date, ec.securities_executions_min_date)`;
const LAST_DATE = sql`COALESCE(ec.documents_max_date, ec.transactions_max_event_date, ec.securities_executions_max_date)`;
const LATEST_OF_ANY_DATE = sql`GREATEST(ec.documents_max_date, ec.transactions_max_event_date, ec.transactions_max_debit_date, ec.ledger_max_invoice_date, ec.ledger_max_value_date, ec.securities_executions_max_date)`;
const EARLIEST_OF_ANY_DATE = sql`LEAST(ec.documents_min_date, ec.transactions_min_event_date, ec.transactions_min_debit_date, ec.ledger_min_invoice_date, ec.ledger_min_value_date, ec.securities_executions_min_date)`;

/** `NOT COALESCE(array && list, FALSE)`: a charge with none of the excluded things is kept. */
function overlapsNone(column: string, list: readonly string[], cast = ''): Sql {
  return sql`NOT COALESCE(${raw(column)} && ${list}${raw(cast)}, FALSE)`;
}

/** The predicates of the filters that are set, over `enriched_charges ec`. */
function listConditions(filter: ChargesFilter): Sql[] {
  const conditions: Array<Sql | false | null> = [
    !!filter.businessIds && sql`ec.business_array && ${filter.businessIds}`,
    !!filter.excludedBusinessIds && overlapsNone('ec.business_array', filter.excludedBusinessIds),
    !!filter.fromDate && sql`${FIRST_DATE} >= ${filter.fromDate}::DATE`,
    !!filter.fromAnyDate && sql`${LATEST_OF_ANY_DATE} >= ${filter.fromAnyDate}::DATE`,
    !!filter.toDate && sql`${LAST_DATE} <= ${filter.toDate}::DATE`,
    !!filter.toAnyDate && sql`${EARLIEST_OF_ANY_DATE} <= ${filter.toAnyDate}::DATE`,
    chargeTypeCondition(filter.chargeType),
    !!filter.type && sql`ec.type = ${filter.type}::accounter_schema.charge_type`,
    filter.withoutInvoice && sql`COALESCE(ec.invoices_count, 0) = 0`,
    filter.withoutReceipt &&
      sql`(COALESCE(ec.receipts_count, 0) = 0 AND (ec.no_invoices_required IS FALSE))`,
    filter.withoutDocuments && sql`COALESCE(ec.documents_count, 0) = 0`,
    filter.withoutTransactions && sql`COALESCE(ec.transactions_count, 0) = 0`,
    filter.withOpenDocuments && sql`ec.open_docs_flag IS TRUE`,
    filter.withoutLedger && sql`COALESCE(ec.ledger_count, 0) = 0`,
    !!filter.accountantStatuses &&
      sql`ec.accountant_status = ANY (${filter.accountantStatuses}::accounter_schema.accountant_status[])`,
    !!filter.tags && sql`ec.tags && ${filter.tags}`,
    !!filter.excludedTags && overlapsNone('ec.tags', filter.excludedTags),
    filter.withoutTags && sql`COALESCE(array_length(ec.tags, 1), 0) = 0`,
    !!filter.businessTripIds && sql`ec.business_trip_id = ANY (${filter.businessTripIds}::uuid[])`,
    !!filter.accountIds && sql`ec.account_array && ${filter.accountIds}::uuid[]`,
    !!filter.excludedAccountIds &&
      overlapsNone('ec.account_array', filter.excludedAccountIds, '::uuid[]'),
    filter.withMissingCounterparty &&
      sql`(COALESCE(ec.missing_counterparty_transactions, false) = true OR COALESCE(ec.missing_counterparty_documents, false) = true)`,
    !!filter.missingInfo && sql`mi.missing_info && ${filter.missingInfo}::TEXT[]`,
  ];
  return conditions.filter((condition): condition is Sql => !!condition);
}

/** INCOME and EXPENSE split by the sign of the transactions; any other value but ALL matches nothing. */
function chargeTypeCondition(chargeType: string): Sql | null {
  switch (chargeType) {
    case 'ALL':
      return null;
    case 'INCOME':
      return sql`ec.transactions_event_amount > 0`;
    case 'EXPENSE':
      return sql`ec.transactions_event_amount <= 0`;
    default:
      return sql`FALSE`;
  }
}

const SORT_KEYS: Record<string, Sql> = {
  event_date: sql`(COALESCE(ec.transactions_min_debit_date, ec.transactions_min_event_date, ec.documents_min_date, ec.ledger_min_value_date, ec.ledger_min_invoice_date, ec.securities_executions_min_date), COALESCE(ec.documents_min_date, ec.transactions_min_event_date), ec.id)`,
  event_amount: sql`(ec.event_amount, ec.id)`,
  abs_event_amount: sql`ABS(cast(ec.event_amount as DECIMAL))`,
};

/** The chosen sort, then id; id alone when the column is unknown or the direction unset. */
function orderBy({ sortColumn, asc }: ChargesFilter): Sql {
  const key =
    sortColumn != null && Object.hasOwn(SORT_KEYS, sortColumn) ? SORT_KEYS[sortColumn] : null;
  if (!key || (asc !== true && asc !== false)) {
    return sql`ORDER BY ec.id`;
  }
  return sql`ORDER BY ${key} ${raw(asc ? 'ASC' : 'DESC')}, ec.id`;
}

/** No LIMIT / OFFSET for null: every row. */
function page({ limit, offset }: ChargesFilter): Sql {
  return sql`${limit == null ? empty : sql`LIMIT ${limit}`} ${offset == null ? empty : sql`OFFSET ${offset}`}`;
}

/** The whole statement for `filter`. */
export function chargesByFiltersQuery(filter: ChargesFilter): Sql {
  const withMissingInfo = !!filter.missingInfo;
  const ctes = [
    filter.freeText &&
      cte('search_matches', chargesMentioning(filter.freeText, filter.freeTextNumeric)),
    filter.excludedFreeText &&
      cte(
        'excluded_matches',
        chargesMentioning(filter.excludedFreeText, filter.excludedFreeTextNumeric),
      ),
    cte('filtered_charges', filteredCharges(filter), { materialized: true }),
    cte('years_of_relevance', yearsOfRelevance),
    cte('transactions_by_charge', transactionsByCharge),
    cte('documents_by_charge', documentsByCharge),
    cte('businesses_by_charge', businessesByCharge),
    cte('tags_by_charge', tagsByCharge('filtered_charges')),
    cte('ledger_by_charge', ledgerByCharge('filtered_charges')),
    cte('securities_executions_by_charge', securitiesExecutionsByCharge),
    cte('enriched_charges', enrichedCharges),
    ...(withMissingInfo ? missingInfoCtes : []),
  ].filter((piece): piece is Sql => !!piece);

  return sql`
    WITH ${join(ctes, ',\n')}
    SELECT
      ec.*,
      ABS(ec.event_amount) as abs_event_amount,
      COUNT(*) OVER () AS total_count,
      ${withMissingInfo ? sql`mi.missing_info` : sql`NULL::TEXT[] AS missing_info`}
    FROM enriched_charges ec
    ${withMissingInfo ? missingInfoJoins(filter.dividendPaymentBusinessIds) : empty}
    ${where(listConditions(filter))}
    ${orderBy(filter)}
    ${page(filter)}`;
}
