import type { Knex } from 'knex';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type { accountant_status, charge_type, NumberOrString } from '../charges-query.types.js';
import {
  businessesByCharge,
  documentsByCharge,
  ledgerByCharge,
  securitiesExecutionsByCharge,
  tagsByCharge,
  transactionsByCharge,
  yearsOfRelevance,
} from './charge-aggregates.query.js';
import { joinMissingInfo, withMissingInfoFacts } from './charges-missing-info.query.js';
import { listOrNull, qb } from './charges.knex.js';

/**
 * The filters of `getChargesByFilters`, normalized: a list filter is `null` unless it has a value
 * to filter by, and the free texts are trimmed and lowercased (see the provider).
 */
export interface ChargesFilter {
  ownerIds: readonly (string | null | void)[] | null;
  IDs: readonly (string | null | void)[] | null;
  businessIds: readonly string[] | null;
  excludedBusinessIds: readonly string[] | null;
  tags: readonly string[] | null;
  excludedTags: readonly string[] | null;
  accountIds: readonly string[] | null;
  excludedAccountIds: readonly string[] | null;
  businessTripIds: readonly string[] | null;
  accountantStatuses: readonly accountant_status[] | null;
  missingInfo: readonly MissingChargeInfo[] | null;
  freeText: string | null;
  freeTextNumeric: string | null;
  excludedFreeText: string | null;
  excludedFreeTextNumeric: string | null;
  fromDate?: string | null | void;
  toDate?: string | null | void;
  fromAnyDate?: string | null | void;
  toAnyDate?: string | null | void;
  chargeType: string;
  type?: charge_type | null | void;
  withoutInvoice?: boolean | null | void;
  withoutReceipt?: boolean | null | void;
  withoutDocuments?: boolean | null | void;
  withoutTransactions?: boolean | null | void;
  withOpenDocuments?: boolean | null | void;
  withoutLedger?: boolean | null | void;
  withoutTags?: boolean | null | void;
  withMissingCounterparty?: boolean | null | void;
  asc: boolean | null | void;
  sortColumn: string | null | void;
  limit?: NumberOrString | null | void;
  offset?: NumberOrString | null | void;
  dividendPaymentBusinessIds: readonly string[];
}

const raw = (sql: string) => qb.raw(sql);

/**
 * The charges a text appears in: their description, the descriptions, references and amounts of
 * their transactions and documents, and the names of their counterparties.
 */
function chargesMentioning(text: string, numericText: string | null) {
  const pattern = `%${text}%`;
  const numericPattern = `%${numericText}%`;
  const counterpartyNamed = (table: string, entity: string) =>
    qb
      .select('x.charge_id')
      .from(`accounter_schema.${table} as x`)
      .join('accounter_schema.financial_entities as fe', 'fe.id', `x.${entity}`)
      .whereILike('fe.name', pattern);
  const amountMatches = (column: string) => (q: Knex.QueryBuilder) =>
    q
      .orWhereRaw(`${column}::TEXT ILIKE ?`, [numericPattern])
      .orWhereRaw(`ABS(${column})::TEXT ILIKE ?`, [numericPattern]);

  const [first, ...rest]: Knex.QueryBuilder[] = [
    qb.select('id').from('accounter_schema.charges').whereILike('user_description', pattern),
    qb
      .select('charge_id')
      .from('accounter_schema.transactions')
      .where(q =>
        q.whereILike('source_description', pattern).orWhereILike('source_reference', pattern),
      ),
    qb
      .select('charge_id')
      .from('accounter_schema.documents')
      .where(q =>
        q
          .whereILike('description', pattern)
          .orWhereILike('remarks', pattern)
          .orWhereILike('serial_number', pattern),
      ),
    // Amounts are matched only by a text with a digit in it, thousands separators stripped.
    ...(numericText === null
      ? []
      : [
          qb
            .select('charge_id')
            .from('accounter_schema.transactions')
            .where(amountMatches('amount')),
          qb
            .select('charge_id')
            .from('accounter_schema.documents')
            .where(q =>
              q.where(amountMatches('total_amount')).orWhere(amountMatches('vat_amount')),
            ),
        ]),
    counterpartyNamed('transactions', 'business_id'),
    counterpartyNamed('documents', 'creditor_id'),
    counterpartyNamed('documents', 'debtor_id'),
  ];
  return first!.union(rest);
}

/**
 * The charges in scope, before any aggregate: by owner, id and free text. Materialized, since
 * every aggregate CTE joins it.
 */
function filteredCharges(filter: ChargesFilter) {
  return qb
    .select('c.*')
    .from('accounter_schema.charges as c')
    .modify(q => {
      if (filter.freeText !== null) q.join('search_matches as sm', 'sm.id', 'c.id');
      if (filter.IDs) q.whereIn('c.id', listOrNull(filter.IDs));
      if (filter.ownerIds) q.whereIn('c.owner_id', listOrNull(filter.ownerIds));
      if (filter.excludedFreeText !== null) {
        // A charge whose columns are all NULL never enters the set, so "does not mention X" keeps
        // charges with no text at all.
        q.whereNotExists(
          qb.select(raw('1')).from('excluded_matches as em').where('em.id', qb.ref('c.id')),
        );
      }
    });
}

/** Each charge with its aggregates (`ec`): the columns of the result. */
function enrichedCharges() {
  return (
    qb
      .select(
        'c.id',
        'c.owner_id',
        'c.is_property',
        'c.accountant_status',
        'c.user_description',
        'c.created_at',
        'c.updated_at',
        raw('COALESCE(c.tax_category_id, tcm.tax_category_id) AS tax_category_id'),
        raw(
          `COALESCE(
          CASE
            WHEN dbc.invoices_count > 0 THEN dbc.js_invoice_event_amount
            WHEN dbc.receipts_count > 0 THEN dbc.js_receipt_event_amount
            ELSE dbc.js_proforma_event_amount
          END::numeric,
          tbc.event_amount
        ) AS event_amount`,
        ),
        {
          transactions_min_event_date: 'tbc.min_event_date',
          transactions_max_event_date: 'tbc.max_event_date',
          transactions_min_debit_date: 'tbc.min_debit_date',
          transactions_max_debit_date: 'tbc.max_debit_date',
          transactions_min_debit_timestamp: 'tbc.min_debit_timestamp',
          transactions_max_debit_timestamp: 'tbc.max_debit_timestamp',
          transactions_fee_excluded_amount: 'tbc.fee_excluded_event_amount',
          account_array: 'tbc.account_array',
        },
        // Enum arrays are cast to TEXT[]: node-postgres has no array parser registered for the custom
        // accounter_schema.currency OID, so a currency[] arrives in JS as the raw array literal
        // ('{USD}') rather than an array. TEXT[] is parsed natively.
        raw('tbc.fee_excluded_currency_array::TEXT[] AS transactions_fee_excluded_currencies'),
        { transactions_event_amount: 'tbc.event_amount' },
        raw(
          `CASE WHEN array_length(tbc.currency_array, 1) = 1 THEN tbc.currency_array[1]
          ELSE NULL::accounter_schema.currency END AS transactions_currency`,
        ),
        'tbc.transactions_count',
        'tbc.invalid_transactions',
        'tbc.missing_counterparty_transactions',
        'dbc.missing_counterparty_documents',
        raw('COALESCE(dbc.min_event_date, dbc.min_any_event_date) AS documents_min_date'),
        raw('COALESCE(dbc.max_event_date, dbc.max_any_event_date) AS documents_max_date'),
        raw(
          'COALESCE(dbc.invoice_event_amount, dbc.receipt_event_amount) AS documents_event_amount',
        ),
        raw('COALESCE(dbc.invoice_vat_amount, dbc.receipt_vat_amount) AS documents_vat_amount'),
        {
          documents_invoice_amount: 'dbc.js_invoice_event_amount',
          documents_receipt_amount: 'dbc.js_receipt_event_amount',
          documents_proforma_amount: 'dbc.js_proforma_event_amount',
          documents_invoice_vat_amount: 'dbc.js_invoice_vat_amount',
          documents_receipt_vat_amount: 'dbc.js_receipt_vat_amount',
        },
        raw('dbc.js_accountancy_currency_array::TEXT[] AS documents_accountancy_currencies'),
        raw('dbc.js_proforma_currency_array::TEXT[] AS documents_proforma_currencies'),
        raw(
          `CASE WHEN array_length(dbc.currency_array, 1) = 1 THEN dbc.currency_array[1]
          ELSE NULL::accounter_schema.currency END AS documents_currency`,
        ),
        'dbc.invoices_count',
        'dbc.receipts_count',
        'dbc.documents_count',
        'dbc.invalid_documents',
        'dbc.open_docs_flag',
        'bbc.business_array',
        { main_business_array: 'bbc.filtered_business_array', business_id: 'b.id' },
        raw('COALESCE(b.can_settle_with_receipt, false) AS can_settle_with_receipt'),
        { tags: 'tgc.tags_array' },
        'btc.business_trip_id',
        'lbc.ledger_count',
        'lbc.ledger_financial_entities',
        {
          ledger_min_value_date: 'lbc.min_value_date',
          ledger_max_value_date: 'lbc.max_value_date',
          ledger_min_invoice_date: 'lbc.min_invoice_date',
          ledger_max_invoice_date: 'lbc.max_invoice_date',
          securities_executions_min_date: 'sebc.min_date',
          securities_executions_max_date: 'sebc.max_date',
        },
        'y.years_of_relevance',
        'c.invoice_payment_currency_diff',
        'c.type',
        'c.optional_vat',
        raw('COALESCE(b.no_invoices_required, false) AS no_invoices_required'),
        'c.documents_optional_flag',
      )
      .from('filtered_charges as c')
      .leftJoin('transactions_by_charge as tbc', 'tbc.charge_id', 'c.id')
      .leftJoin('documents_by_charge as dbc', 'dbc.charge_id', 'c.id')
      .leftJoin('businesses_by_charge as bbc', 'bbc.charge_id', 'c.id')
      // The main counterparty, when the charge has exactly one.
      .leftJoin('accounter_schema.businesses as b', join =>
        join
          .on('b.id', raw('bbc.filtered_business_array[1]'))
          .andOn(raw('array_length(bbc.filtered_business_array, 1) = 1')),
      )
      .leftJoin('accounter_schema.business_tax_category_match as tcm', join =>
        join.on('tcm.business_id', 'b.id').andOn('tcm.owner_id', 'c.owner_id'),
      )
      .leftJoin('tags_by_charge as tgc', 'tgc.charge_id', 'c.id')
      .leftJoin('accounter_schema.business_trip_charges as btc', 'btc.charge_id', 'c.id')
      .leftJoin('ledger_by_charge as lbc', 'lbc.charge_id', 'c.id')
      .leftJoin('securities_executions_by_charge as sebc', 'sebc.charge_id', 'c.id')
      .leftJoin('years_of_relevance as y', 'y.charge_id', 'c.id')
  );
}

const FIRST_DATE =
  'COALESCE(ec.documents_min_date, ec.transactions_min_event_date, ec.securities_executions_min_date)';
const LAST_DATE =
  'COALESCE(ec.documents_max_date, ec.transactions_max_event_date, ec.securities_executions_max_date)';
const LATEST_OF_ANY_DATE = `GREATEST(ec.documents_max_date, ec.transactions_max_event_date,
  ec.transactions_max_debit_date, ec.ledger_max_invoice_date, ec.ledger_max_value_date,
  ec.securities_executions_max_date)`;
const EARLIEST_OF_ANY_DATE = `LEAST(ec.documents_min_date, ec.transactions_min_event_date,
  ec.transactions_min_debit_date, ec.ledger_min_invoice_date, ec.ledger_min_value_date,
  ec.securities_executions_min_date)`;

/** The predicates on the enriched charges, one per filter that is set. */
function whereChargeMatches(q: Knex.QueryBuilder, f: ChargesFilter) {
  if (f.businessIds) q.whereRaw('ec.business_array && ?::uuid[]', [[...f.businessIds]]);
  if (f.excludedBusinessIds) {
    q.whereRaw('NOT COALESCE(ec.business_array && ?::uuid[], FALSE)', [[...f.excludedBusinessIds]]);
  }
  if (f.fromDate != null) q.whereRaw(`${FIRST_DATE} >= ?::DATE`, [f.fromDate]);
  if (f.fromAnyDate != null) q.whereRaw(`${LATEST_OF_ANY_DATE} >= ?::DATE`, [f.fromAnyDate]);
  if (f.toDate != null) q.whereRaw(`${LAST_DATE} <= ?::DATE`, [f.toDate]);
  if (f.toAnyDate != null) q.whereRaw(`${EARLIEST_OF_ANY_DATE} <= ?::DATE`, [f.toAnyDate]);
  if (f.chargeType === 'INCOME') q.where('ec.transactions_event_amount', '>', 0);
  else if (f.chargeType === 'EXPENSE') q.where('ec.transactions_event_amount', '<=', 0);
  // Any other value than ALL, INCOME and EXPENSE matches no charge, as the SQL always did.
  else if (f.chargeType !== 'ALL') q.whereRaw('FALSE');
  if (f.type != null) q.where('ec.type', f.type);
  if (f.withoutInvoice) q.whereRaw('COALESCE(ec.invoices_count, 0) = 0');
  if (f.withoutReceipt) {
    q.whereRaw('(COALESCE(ec.receipts_count, 0) = 0 AND (ec.no_invoices_required IS FALSE))');
  }
  if (f.withoutDocuments) q.whereRaw('COALESCE(ec.documents_count, 0) = 0');
  if (f.withoutTransactions) q.whereRaw('COALESCE(ec.transactions_count, 0) = 0');
  if (f.withOpenDocuments) q.whereRaw('ec.open_docs_flag IS TRUE');
  if (f.withoutLedger) q.whereRaw('COALESCE(ec.ledger_count, 0) = 0');
  if (f.accountantStatuses) q.whereIn('ec.accountant_status', f.accountantStatuses);
  if (f.tags) q.whereRaw('ec.tags && ?::uuid[]', [[...f.tags]]);
  if (f.excludedTags)
    q.whereRaw('NOT COALESCE(ec.tags && ?::uuid[], FALSE)', [[...f.excludedTags]]);
  if (f.withoutTags) q.whereRaw('COALESCE(array_length(ec.tags, 1), 0) = 0');
  if (f.businessTripIds) q.whereIn('ec.business_trip_id', f.businessTripIds);
  if (f.accountIds) q.whereRaw('ec.account_array && ?::uuid[]', [[...f.accountIds]]);
  if (f.excludedAccountIds) {
    q.whereRaw('NOT COALESCE(ec.account_array && ?::uuid[], FALSE)', [[...f.excludedAccountIds]]);
  }
  if (f.withMissingCounterparty) {
    q.whereRaw(
      `(COALESCE(ec.missing_counterparty_transactions, false) = true
        OR COALESCE(ec.missing_counterparty_documents, false) = true)`,
    );
  }
  if (f.missingInfo) q.whereRaw('mi.missing_info && ?::TEXT[]', [[...f.missingInfo]]);
}

const SORT_KEYS = new Map(
  Object.entries({
    event_date: `(
    COALESCE(ec.transactions_min_debit_date, ec.transactions_min_event_date, ec.documents_min_date,
      ec.ledger_min_value_date, ec.ledger_min_invoice_date, ec.securities_executions_min_date),
    COALESCE(ec.documents_min_date, ec.transactions_min_event_date),
    ec.id
  )`,
    event_amount: '(ec.event_amount, ec.id)',
    abs_event_amount: 'ABS(cast(ec.event_amount as DECIMAL))',
  }),
);

/** The sort asked for, if `asc` is set and the column is one of the three, then the id. */
function orderCharges(q: Knex.QueryBuilder, { asc, sortColumn }: ChargesFilter) {
  const key = sortColumn ? SORT_KEYS.get(sortColumn) : undefined;
  if (key && (asc === true || asc === false)) q.orderByRaw(`${key} ${asc ? 'ASC' : 'DESC'}`);
  q.orderBy('ec.id');
}

function page(q: Knex.QueryBuilder, { limit, offset }: ChargesFilter) {
  if (limit != null) q.limit(Number(limit));
  if (offset != null) q.offset(Number(offset));
}

export function chargesByFiltersQuery(filter: ChargesFilter) {
  const withMissingInfo = filter.missingInfo !== null;

  return qb
    .queryBuilder()
    .modify(q => {
      if (filter.freeText !== null) {
        q.with('search_matches', chargesMentioning(filter.freeText, filter.freeTextNumeric));
      }
      if (filter.excludedFreeText !== null) {
        q.with(
          'excluded_matches',
          chargesMentioning(filter.excludedFreeText, filter.excludedFreeTextNumeric),
        );
      }
    })
    .withMaterialized('filtered_charges', filteredCharges(filter))
    .with('years_of_relevance', yearsOfRelevance('filtered_charges'))
    .with('transactions_by_charge', transactionsByCharge('filtered_charges'))
    .with('documents_by_charge', documentsByCharge('filtered_charges'))
    .with(
      'businesses_by_charge',
      businessesByCharge('filtered_charges', { withMiscExpenses: true }),
    )
    .with('tags_by_charge', tagsByCharge('filtered_charges'))
    .with('ledger_by_charge', ledgerByCharge('filtered_charges'))
    .with('securities_executions_by_charge', securitiesExecutionsByCharge('filtered_charges'))
    .with('enriched_charges', enrichedCharges())
    .modify(q => {
      if (withMissingInfo) withMissingInfoFacts(q);
    })
    .select(
      'ec.*',
      raw('ABS(ec.event_amount) as abs_event_amount'),
      raw('COUNT(*) OVER () AS total_count'),
      withMissingInfo ? 'mi.missing_info' : raw('NULL::TEXT[] AS missing_info'),
    )
    .from('enriched_charges as ec')
    .modify(q => {
      if (withMissingInfo) joinMissingInfo(q, filter.dividendPaymentBusinessIds);
    })
    .modify(whereChargeMatches, filter)
    .modify(orderCharges, filter)
    .modify(page, filter);
}
