import { Op, sql, type BaseSqlExpression, type Literal } from '@sequelize/core';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  businessesByCharge,
  cte,
  documentsByCharge,
  ledgerByCharge,
  securitiesExecutionsByCharge,
  tagsByCharge,
  transactionsByCharge,
  yearsOfRelevance,
} from './charge-aggregates.sql.js';
import type { accountant_status, charge_type, currency } from './charges.models.js';
import { MISSING_INFO_CTES, missingInfoJoins } from './missing-info.sql.js';

/**
 * The filters of the charges list, normalized by the provider: a filter that is not set is
 * `undefined`, so each one adds its predicate only when it is set.
 */
export interface ChargeListFilters {
  ownerIds?: readonly (string | null)[];
  IDs?: readonly (string | null)[];
  /** Lower-cased, trimmed, never empty. */
  freeText?: string;
  /** `freeText` with thousands separators stripped, when it has a digit in it. */
  freeTextNumeric?: string;
  excludedFreeText?: string;
  excludedFreeTextNumeric?: string;
  businessIds?: readonly string[];
  excludedBusinessIds?: readonly string[];
  fromDate?: string;
  toDate?: string;
  fromAnyDate?: string;
  toAnyDate?: string;
  /** Anything but INCOME / EXPENSE matches nothing, as it always has. */
  chargeType?: string;
  type?: charge_type;
  withoutInvoice?: boolean;
  withoutReceipt?: boolean;
  withoutDocuments?: boolean;
  withoutTransactions?: boolean;
  withOpenDocuments?: boolean;
  withoutLedger?: boolean;
  accountantStatuses?: readonly accountant_status[];
  tags?: readonly string[];
  excludedTags?: readonly string[];
  withoutTags?: boolean;
  businessTripIds?: readonly string[];
  accountIds?: readonly string[];
  excludedAccountIds?: readonly string[];
  withMissingCounterparty?: boolean;
  missingInfo?: readonly string[];
  dividendPaymentBusinessIds: readonly string[];
  /** `null` sorts by id alone. */
  sort: { column: string | null | undefined; ascending: boolean | null | undefined };
  limit?: number | string;
  offset?: number | string;
}

const EMPTY = sql.literal('');

/** `WHERE a AND b …`, or nothing when no predicate applies. */
function where(predicates: Array<BaseSqlExpression | false | undefined>): Literal {
  const applied = predicates.filter((predicate): predicate is BaseSqlExpression => !!predicate);
  return applied.length === 0
    ? EMPTY
    : sql`WHERE ${sql.join(
        applied.map(predicate => sql`(${predicate})`),
        ' AND ',
      )}`;
}

const column = (name: string) => sql.col(name);
/** `array && values`. (Not `sql.where(…, Op.overlap, …)`: its builder rejects a null entry.) */
const overlaps = (name: string, values: readonly unknown[]) => sql`${column(name)} && ${values}`;
/** The arrays come from LEFT JOINs, and `NULL && array` is NULL, which would drop the row. */
const overlapsNone = (name: string, values: readonly unknown[]) =>
  sql`NOT COALESCE(${overlaps(name, values)}, FALSE)`;
const isIn = (name: string, values: readonly unknown[]) => sql.where(column(name), Op.in, values);
const isZero = (name: string) => sql`COALESCE(${column(name)}, 0) = 0`;

/** The ILIKE targets of a free-text search, per table: what a charge "mentions". */
const TEXT_SOURCES = [
  { from: 'accounter_schema.charges', id: 'id', columns: ['user_description'] },
  {
    from: 'accounter_schema.transactions',
    id: 'charge_id',
    columns: ['source_description', 'source_reference'],
  },
  {
    from: 'accounter_schema.documents',
    id: 'charge_id',
    columns: ['description', 'remarks', 'serial_number'],
  },
  // counterparty names, by the charge's transactions and by either side of its documents
  {
    from: 'accounter_schema.transactions t JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id',
    id: 't.charge_id',
    columns: ['fe.name'],
  },
  {
    from: 'accounter_schema.documents d JOIN accounter_schema.financial_entities fe ON fe.id = d.creditor_id',
    id: 'd.charge_id',
    columns: ['fe.name'],
  },
  {
    from: 'accounter_schema.documents d JOIN accounter_schema.financial_entities fe ON fe.id = d.debtor_id',
    id: 'd.charge_id',
    columns: ['fe.name'],
  },
] as const;

/** Amounts, matched as text against a search term with its thousands separators stripped. */
const NUMERIC_SOURCES = [
  {
    from: 'accounter_schema.transactions',
    id: 'charge_id',
    columns: ['amount::TEXT', 'ABS(amount)::TEXT'],
  },
  {
    from: 'accounter_schema.documents',
    id: 'charge_id',
    columns: [
      'total_amount::TEXT',
      'ABS(total_amount)::TEXT',
      'vat_amount::TEXT',
      'ABS(vat_amount)::TEXT',
    ],
  },
] as const;

type Source = { from: string; id: string; columns: readonly string[] };

function mentioning(sources: readonly Source[], term: string): Literal[] {
  const pattern = `%${term}%`;
  return sources.map(
    ({ from, id, columns }) => sql`
      SELECT ${sql.literal(id)} FROM ${sql.literal(from)}
      WHERE ${sql.join(
        columns.map(target => sql`${sql.literal(target)} ILIKE ${pattern}`),
        ' OR ',
      )}`,
  );
}

/**
 * Ids of the charges whose description, transactions, documents or counterparties mention the
 * term (or, given `numeric`, whose amounts contain it). The search uses the trigram indexes before
 * any aggregation runs.
 */
function chargesMentioning(term: string, numeric: string | undefined): Literal {
  const branches = [
    ...mentioning(TEXT_SOURCES, term),
    ...(numeric ? mentioning(NUMERIC_SOURCES, numeric) : []),
  ];
  return sql.join(branches, '\n    UNION');
}

/**
 * The charges in scope, before any aggregation: "the source of truth" every aggregate joins to.
 * A charge whose columns are all NULL never enters `excluded_matches`, so "does not mention X"
 * keeps charges with no text at all.
 */
function filteredCharges(filters: ChargeListFilters): Literal {
  return sql`
    SELECT c.*
    FROM accounter_schema.charges c
    ${filters.freeText ? sql`INNER JOIN search_matches sm ON c.id = sm.id` : EMPTY}
    ${where([
      filters.IDs && isIn('c.id', filters.IDs),
      filters.ownerIds && isIn('c.owner_id', filters.ownerIds),
      !!filters.excludedFreeText &&
        sql`NOT EXISTS (SELECT 1 FROM excluded_matches em WHERE em.id = c.id)`,
    ])}`;
}

const ENRICHED_CHARGES = sql`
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
    LEFT JOIN (SELECT DISTINCT charge_id FROM accounter_schema.depreciation) d ON d.charge_id = c.id`;
// node-postgres has no array parser for the custom accounter_schema.currency OID, so a currency[]
// would arrive as the raw literal ('{USD}'): the enum arrays above are cast to TEXT[].

/** The first date a charge has: its documents', else its transactions', else its securities'. */
const FIRST_DATE = sql.fn(
  'COALESCE',
  column('ec.documents_min_date'),
  column('ec.transactions_min_event_date'),
  column('ec.securities_executions_min_date'),
);
const LAST_DATE = sql.fn(
  'COALESCE',
  column('ec.documents_max_date'),
  column('ec.transactions_max_event_date'),
  column('ec.securities_executions_max_date'),
);
/** The latest date of any kind on the charge. */
const LATEST_ANY_DATE = sql.fn(
  'GREATEST',
  ...[
    'documents_max_date',
    'transactions_max_event_date',
    'transactions_max_debit_date',
    'ledger_max_invoice_date',
    'ledger_max_value_date',
    'securities_executions_max_date',
  ].map(name => column(`ec.${name}`)),
);
const EARLIEST_ANY_DATE = sql.fn(
  'LEAST',
  ...[
    'documents_min_date',
    'transactions_min_event_date',
    'transactions_min_debit_date',
    'ledger_min_invoice_date',
    'ledger_min_value_date',
    'securities_executions_min_date',
  ].map(name => column(`ec.${name}`)),
);

const asDate = (value: string) => sql`${value}::DATE`;

function byChargeType(chargeType: string): Literal | undefined {
  switch (chargeType) {
    case 'ALL':
      return undefined;
    case 'INCOME':
      return sql`ec.transactions_event_amount > 0`;
    case 'EXPENSE':
      return sql`ec.transactions_event_amount <= 0`;
    default:
      return sql`FALSE`;
  }
}

/** The predicates on the enriched charges, one per filter that is set. */
function enrichedChargePredicates(
  filters: ChargeListFilters,
): Array<BaseSqlExpression | false | undefined> {
  return [
    filters.businessIds && overlaps('ec.business_array', filters.businessIds),
    filters.excludedBusinessIds && overlapsNone('ec.business_array', filters.excludedBusinessIds),
    filters.fromDate !== undefined && sql`${FIRST_DATE} >= ${asDate(filters.fromDate)}`,
    filters.fromAnyDate !== undefined && sql`${LATEST_ANY_DATE} >= ${asDate(filters.fromAnyDate)}`,
    filters.toDate !== undefined && sql`${LAST_DATE} <= ${asDate(filters.toDate)}`,
    filters.toAnyDate !== undefined && sql`${EARLIEST_ANY_DATE} <= ${asDate(filters.toAnyDate)}`,
    filters.chargeType !== undefined && byChargeType(filters.chargeType),
    filters.type !== undefined && sql.where(column('ec.type'), Op.eq, filters.type),
    filters.withoutInvoice && isZero('ec.invoices_count'),
    filters.withoutReceipt &&
      sql`${isZero('ec.receipts_count')} AND (ec.no_invoices_required IS FALSE)`,
    filters.withoutDocuments && isZero('ec.documents_count'),
    filters.withoutTransactions && isZero('ec.transactions_count'),
    filters.withOpenDocuments && sql`ec.open_docs_flag IS TRUE`,
    filters.withoutLedger && isZero('ec.ledger_count'),
    filters.accountantStatuses &&
      sql`ec.accountant_status = ANY (${filters.accountantStatuses}::accounter_schema.accountant_status[])`,
    filters.tags && overlaps('ec.tags', filters.tags),
    filters.excludedTags && overlapsNone('ec.tags', filters.excludedTags),
    filters.withoutTags && sql`COALESCE(array_length(ec.tags, 1), 0) = 0`,
    filters.businessTripIds && isIn('ec.business_trip_id', filters.businessTripIds),
    filters.accountIds && overlaps('ec.account_array', filters.accountIds),
    filters.excludedAccountIds && overlapsNone('ec.account_array', filters.excludedAccountIds),
    filters.withMissingCounterparty &&
      sql`COALESCE(ec.missing_counterparty_transactions, false) = true OR COALESCE(ec.missing_counterparty_documents, false) = true`,
    filters.missingInfo && overlaps('mi.missing_info', filters.missingInfo),
  ];
}

/** Sort keys by column. ORDER BY puts the id after the key, so ties keep a stable order. */
const SORT_KEYS = new Map<string, Literal>([
  [
    'event_date',
    sql`(COALESCE(ec.transactions_min_debit_date, ec.transactions_min_event_date, ec.documents_min_date, ec.ledger_min_value_date, ec.ledger_min_invoice_date, ec.securities_executions_min_date), COALESCE(ec.documents_min_date, ec.transactions_min_event_date), ec.id)`,
  ],
  ['event_amount', sql`(ec.event_amount, ec.id)`],
  ['abs_event_amount', sql`ABS(cast(ec.event_amount as DECIMAL))`],
]);

/** The requested sort key, then the id. An unknown column or direction sorts by id alone. */
function orderBy({ column: sortColumn, ascending }: ChargeListFilters['sort']): Literal {
  const key = sortColumn == null ? undefined : SORT_KEYS.get(sortColumn);
  if (!key || ascending == null) {
    return sql`ORDER BY ec.id`;
  }
  return sql`ORDER BY ${key} ${sql.literal(ascending ? 'ASC' : 'DESC')}, ec.id`;
}

/** Unset means every row: only the paged lists pass these. */
function page(limit: number | string | undefined, offset: number | string | undefined): Literal {
  return sql`${limit == null ? EMPTY : sql`LIMIT ${limit}`} ${offset == null ? EMPTY : sql`OFFSET ${offset}`}`;
}

/**
 * The charges list: the charges in scope, each enriched with the aggregates of its transactions,
 * documents, ledger, tags and counterparties, then filtered, sorted and paged. `total_count` is the
 * number of matching charges before paging, the same on every row.
 */
export function chargesByFiltersQuery(filters: ChargeListFilters): Literal {
  const { freeText, excludedFreeText, missingInfo } = filters;
  const ctes = [
    freeText && cte('search_matches', chargesMentioning(freeText, filters.freeTextNumeric)),
    excludedFreeText &&
      cte('excluded_matches', chargesMentioning(excludedFreeText, filters.excludedFreeTextNumeric)),
    cte('filtered_charges', filteredCharges(filters), { materialized: true }),
    cte('years_of_relevance', yearsOfRelevance('filtered_charges')),
    cte('transactions_by_charge', transactionsByCharge('filtered_charges')),
    cte('documents_by_charge', documentsByCharge('filtered_charges')),
    cte('businesses_by_charge', businessesByCharge('filtered_charges', { withMiscExpenses: true })),
    cte('tags_by_charge', tagsByCharge('filtered_charges')),
    cte('ledger_by_charge', ledgerByCharge('filtered_charges')),
    cte('securities_executions_by_charge', securitiesExecutionsByCharge('filtered_charges')),
    cte('enriched_charges', ENRICHED_CHARGES),
    ...(missingInfo ? MISSING_INFO_CTES : []),
  ].filter((part): part is Literal => !!part);

  return sql`
    WITH ${sql.join(ctes, ',\n')}
    SELECT
      ec.*,
      ABS(ec.event_amount) AS abs_event_amount,
      COUNT(*) OVER () AS total_count,
      ${missingInfo ? sql`mi.missing_info` : sql`NULL::TEXT[] AS missing_info`}
    FROM enriched_charges ec
    ${missingInfo ? missingInfoJoins(filters.dividendPaymentBusinessIds) : EMPTY}
    ${where(enrichedChargePredicates(filters))}
    ${orderBy(filters.sort)}
    ${page(filters.limit, filters.offset)}`;
}

/** A row of the charges list, as `pg` returns it. */
export interface ChargeListRow {
  abs_event_amount: string | null;
  account_array: string[] | null;
  accountant_status: accountant_status;
  business_array: string[] | null;
  business_id: string;
  business_trip_id: string | null;
  can_settle_with_receipt: boolean | null;
  created_at: Date;
  documents_accountancy_currencies: string[] | null;
  documents_count: string | null;
  documents_currency: currency | null;
  documents_event_amount: number | null;
  documents_invoice_amount: number | null;
  documents_invoice_vat_amount: number | null;
  documents_max_date: TimelessDateString | null;
  documents_min_date: TimelessDateString | null;
  documents_optional_flag: boolean;
  documents_proforma_amount: number | null;
  documents_proforma_currencies: string[] | null;
  documents_receipt_amount: number | null;
  documents_receipt_vat_amount: number | null;
  documents_vat_amount: number | null;
  event_amount: string | null;
  id: string;
  invalid_documents: boolean | null;
  invalid_transactions: boolean | null;
  invoice_payment_currency_diff: boolean | null;
  invoices_count: string | null;
  is_property: boolean;
  ledger_count: string | null;
  ledger_financial_entities: string[] | null;
  ledger_max_invoice_date: TimelessDateString | null;
  ledger_max_value_date: TimelessDateString | null;
  ledger_min_invoice_date: TimelessDateString | null;
  ledger_min_value_date: TimelessDateString | null;
  main_business_array: string[] | null;
  missing_counterparty_documents: boolean | null;
  missing_counterparty_transactions: boolean | null;
  missing_info: string[] | null;
  no_invoices_required: boolean | null;
  open_docs_flag: boolean | null;
  optional_vat: boolean;
  owner_id: string;
  receipts_count: string | null;
  securities_executions_max_date: TimelessDateString | null;
  securities_executions_min_date: TimelessDateString | null;
  tags: string[] | null;
  tax_category_id: string | null;
  total_count: string | null;
  transactions_count: string | null;
  transactions_currency: currency | null;
  transactions_event_amount: string | null;
  transactions_fee_excluded_amount: string | null;
  transactions_fee_excluded_currencies: string[] | null;
  transactions_max_debit_date: TimelessDateString | null;
  transactions_max_debit_timestamp: Date | null;
  transactions_max_event_date: TimelessDateString | null;
  transactions_min_debit_date: TimelessDateString | null;
  transactions_min_debit_timestamp: Date | null;
  transactions_min_event_date: TimelessDateString | null;
  type: charge_type | null;
  updated_at: Date;
  user_description: string | null;
  years_of_relevance: TimelessDateString[] | null;
}
