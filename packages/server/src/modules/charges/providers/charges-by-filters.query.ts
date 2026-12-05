import {
  sql,
  type Compilable,
  type Expression,
  type ExpressionBuilder,
  type QueryCreator,
  type Selectable,
  type SqlBool,
} from 'kysely';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type {
  AccounterSchemaAccountantStatus,
  AccounterSchemaBusinesses,
  AccounterSchemaChargeType,
  AccounterSchemaCurrency,
  AccounterSchemaDocuments,
} from '../../../shared/kysely/__generated__/database.js';
import {
  EMPTY_UUID_ARRAY,
  firstElement,
  kysely,
  lit,
  pgArray,
  type DB,
} from '../../../shared/kysely/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  businessesByCharge,
  documentsByCharge,
  ledgerByCharge,
  tagsByCharge,
  transactionsByCharge,
  type ChargeRow,
  type ScopedCharges,
} from './charge-aggregates.query.js';

/**
 * The charges list: every charge in scope, enriched with what its transactions, documents,
 * counterparties, tags and ledger say about it, filtered and sorted. One statement:
 *
 *   filtered_charges     the charges in scope (ids, owners, free text), MATERIALIZED
 *   *_by_charge          one aggregate row per charge, each reading filtered_charges
 *   enriched_charges     filtered_charges joined to the aggregates
 *   mi_*                 only with a missing-info filter: what validateCharge needs
 *
 * and a final SELECT over enriched_charges with the list filters, the sort and the page.
 */

/** The list filters, already normalized: `null` (or `false`) means "don't filter on it". */
export interface ChargeListFilters {
  ids: readonly (string | null | void)[] | null;
  ownerIds: readonly (string | null | void)[] | null;
  /** Lower-cased and trimmed; `freeTextNumeric` is its digits-only form, or null. */
  freeText: string | null;
  freeTextNumeric: string | null;
  excludedFreeText: string | null;
  excludedFreeTextNumeric: string | null;
  businessIds: readonly string[] | null;
  excludedBusinessIds: readonly string[] | null;
  tags: readonly string[] | null;
  excludedTags: readonly string[] | null;
  accountIds: readonly string[] | null;
  excludedAccountIds: readonly string[] | null;
  businessTripIds: readonly string[] | null;
  accountantStatuses: readonly AccounterSchemaAccountantStatus[] | null;
  fromDate: string | null;
  toDate: string | null;
  fromAnyDate: string | null;
  toAnyDate: string | null;
  /** 'ALL', 'INCOME' or 'EXPENSE'; anything else matches nothing. */
  chargeType: string;
  type: AccounterSchemaChargeType | null;
  withoutInvoice: boolean;
  withoutReceipt: boolean;
  withoutDocuments: boolean;
  withoutTransactions: boolean;
  withOpenDocuments: boolean;
  withoutLedger: boolean;
  withoutTags: boolean;
  withMissingCounterparty: boolean;
  missingInfo: readonly MissingChargeInfo[] | null;
  dividendPaymentBusinessIds: readonly string[];
  /** Sort direction: anything but true/false leaves only the `id` tie-break. */
  asc: boolean | null | undefined;
  /** 'event_date', 'event_amount' or 'abs_event_amount'; anything else sorts by id only. */
  sortColumn: string | null | undefined;
  /** null: every row. Postgres reads `LIMIT NULL` as no limit and `OFFSET NULL` as 0. */
  limit: number | string | null;
  offset: number | string | null;
}

type RowOf<Q> = Q extends Compilable<infer O> ? O : never;

// ---------------------------------------------------------------------------------------------
// filtered_charges
// ---------------------------------------------------------------------------------------------

/**
 * The ids of the charges whose description, transactions, documents or counterparties mention
 * `text`, or whose transaction or document amounts contain `numeric`. The positive search and
 * the exclusion both use it. The pattern is passed whole (`%text%`), which is what the
 * `'%' || $text || '%'` of the SQL it replaced evaluated to.
 */
function chargesMentioning(text: string, numeric: string | null) {
  const pattern = `%${text}%`;
  const numericPattern = numeric === null ? null : `%${numeric}%`;
  const db = kysely;

  return (
    db
      .selectFrom('accounter_schema.charges')
      .select('id')
      .where('user_description', 'ilike', pattern)
      .union(
        db
          .selectFrom('accounter_schema.transactions')
          .select('charge_id as id')
          .where(eb =>
            eb.or([
              eb('source_description', 'ilike', pattern),
              eb('source_reference', 'ilike', pattern),
            ]),
          ),
      )
      .union(
        db
          .selectFrom('accounter_schema.documents')
          .select(eb => eb.ref('charge_id').$notNull().as('id'))
          .where(eb =>
            eb.or([
              eb('description', 'ilike', pattern),
              eb('remarks', 'ilike', pattern),
              eb('serial_number', 'ilike', pattern),
            ]),
          ),
      )
      .$if(numericPattern !== null, q =>
        q
          // transaction amounts, signed or not
          .union(
            db
              .selectFrom('accounter_schema.transactions')
              .select('charge_id as id')
              .where(eb =>
                eb.or([
                  eb(eb.cast('amount', 'text'), 'ilike', numericPattern),
                  eb(eb.cast(eb.fn('abs', ['amount']), 'text'), 'ilike', numericPattern),
                ]),
              ),
          )
          // document totals and VAT, signed or not
          .union(
            db
              .selectFrom('accounter_schema.documents')
              .select(eb => eb.ref('charge_id').$notNull().as('id'))
              .where(eb =>
                eb.or([
                  eb(eb.cast('total_amount', 'text'), 'ilike', numericPattern),
                  eb(eb.cast(eb.fn('abs', ['total_amount']), 'text'), 'ilike', numericPattern),
                  eb(eb.cast('vat_amount', 'text'), 'ilike', numericPattern),
                  eb(eb.cast(eb.fn('abs', ['vat_amount']), 'text'), 'ilike', numericPattern),
                ]),
              ),
          ),
      )
      // counterparty names: a transaction's business, a document's creditor or debtor
      .union(
        db
          .selectFrom('accounter_schema.transactions as t')
          .innerJoin('accounter_schema.financial_entities as fe', 'fe.id', 't.business_id')
          .select('t.charge_id as id')
          .where('fe.name', 'ilike', pattern),
      )
      .union(
        db
          .selectFrom('accounter_schema.documents as d')
          .innerJoin('accounter_schema.financial_entities as fe', 'fe.id', 'd.creditor_id')
          .select(eb => eb.ref('d.charge_id').$notNull().as('id'))
          .where('fe.name', 'ilike', pattern),
      )
      .union(
        db
          .selectFrom('accounter_schema.documents as d')
          .innerJoin('accounter_schema.financial_entities as fe', 'fe.id', 'd.debtor_id')
          .select(eb => eb.ref('d.charge_id').$notNull().as('id'))
          .where('fe.name', 'ilike', pattern),
      )
  );
}

/**
 * The charges in scope; the source of truth for the rest of the query. A charge whose text
 * columns are all NULL never mentions anything, so "does not mention X" keeps it.
 */
function filteredCharges(f: ChargeListFilters) {
  const { freeText, excludedFreeText } = f;
  return (
    kysely
      .selectFrom('accounter_schema.charges as c')
      .$if(freeText !== null, q =>
        q.innerJoin(chargesMentioning(freeText!, f.freeTextNumeric).as('sm'), 'sm.id', 'c.id'),
      )
      .selectAll('c')
      // A null entry is sent as NULL, as before; it matches nothing.
      .$if(f.ids !== null, q => q.where('c.id', 'in', f.ids as string[]))
      .$if(f.ownerIds !== null, q => q.where('c.owner_id', 'in', f.ownerIds as string[]))
      .$if(excludedFreeText !== null, q =>
        q.where(eb =>
          eb.not(
            eb.exists(
              eb
                .selectFrom(
                  chargesMentioning(excludedFreeText!, f.excludedFreeTextNumeric).as('em'),
                )
                .select(eb.lit(1).as('one'))
                .whereRef('em.id', '=', 'c.id'),
            ),
          ),
        ),
      )
  );
}

// ---------------------------------------------------------------------------------------------
// enriched_charges
// ---------------------------------------------------------------------------------------------

function yearsOfRelevance(db: ScopedCharges) {
  return db
    .selectFrom('accounter_schema.charge_spread as cs')
    .innerJoin('filtered_charges as fc', 'fc.id', 'cs.charge_id')
    .select(eb => [
      'cs.charge_id',
      eb.fn
        .agg<TimelessDateString[]>('array_agg', ['cs.year_of_relevance'])
        .as('years_of_relevance'),
    ])
    .groupBy('cs.charge_id');
}

/**
 * Securities executions a charge books directly (stock distributions) carry its only dates
 * until a ledger is generated for it.
 */
function securitiesExecutionsByCharge(db: ScopedCharges) {
  return db
    .selectFrom('accounter_schema.charges_securities_executions as cse')
    .innerJoin('filtered_charges as fc', 'fc.id', 'cse.charge_id')
    .innerJoin(
      'accounter_schema.poalim_securities_transactions as pst',
      'pst.id',
      'cse.execution_id',
    )
    .select(eb => {
      const date = eb.fn.coalesce('pst.value_date', 'pst.trade_date');
      return [
        eb.ref('cse.charge_id').$notNull().as('charge_id'),
        eb.fn.min(date).as('min_date'),
        eb.fn.max(date).as('max_date'),
      ];
    })
    .groupBy('cse.charge_id');
}

type AggregatesDB = DB & {
  filtered_charges: ChargeRow;
  years_of_relevance: RowOf<ReturnType<typeof yearsOfRelevance>>;
  transactions_by_charge: RowOf<ReturnType<typeof transactionsByCharge>>;
  documents_by_charge: RowOf<ReturnType<typeof documentsByCharge>>;
  businesses_by_charge: RowOf<ReturnType<typeof businessesByCharge>>;
  tags_by_charge: RowOf<ReturnType<typeof tagsByCharge>>;
  ledger_by_charge: RowOf<ReturnType<typeof ledgerByCharge>>;
  securities_executions_by_charge: RowOf<ReturnType<typeof securitiesExecutionsByCharge>>;
};

function enrichedCharges(db: QueryCreator<AggregatesDB>) {
  return (
    db
      .selectFrom('filtered_charges as c')
      .leftJoin('transactions_by_charge as tbc', 'tbc.charge_id', 'c.id')
      .leftJoin('documents_by_charge as dbc', 'dbc.charge_id', 'c.id')
      .leftJoin('businesses_by_charge as bbc', 'bbc.charge_id', 'c.id')
      // the main counterparty, when there is exactly one
      .leftJoin('accounter_schema.businesses as b', join =>
        join.on(eb =>
          eb.and([
            eb('b.id', '=', firstElement(eb.ref('bbc.filtered_business_array'))),
            eb(eb.fn('array_length', ['bbc.filtered_business_array', eb.lit(1)]), '=', lit(1)),
          ]),
        ),
      )
      .leftJoin('accounter_schema.business_tax_category_match as tcm', join =>
        join.onRef('tcm.business_id', '=', 'b.id').onRef('tcm.owner_id', '=', 'c.owner_id'),
      )
      .leftJoin('tags_by_charge as tgc', 'tgc.charge_id', 'c.id')
      .leftJoin('accounter_schema.business_trip_charges as btc', 'btc.charge_id', 'c.id')
      .leftJoin('ledger_by_charge as lbc', 'lbc.charge_id', 'c.id')
      .leftJoin('securities_executions_by_charge as sebc', 'sebc.charge_id', 'c.id')
      .leftJoin('years_of_relevance as y', 'y.charge_id', 'c.id')
      .select(eb => {
        /** `CASE WHEN array_length(a, 1) = 1 THEN a[1] ELSE NULL::accounter_schema.currency END` */
        const singleCurrency = (array: 'tbc.currency_array' | 'dbc.currency_array') =>
          eb
            .case()
            .when(eb(eb.fn('array_length', [array, eb.lit(1)]), '=', lit(1)))
            .then(firstElement(eb.ref(array)))
            .else(
              eb.cast<AccounterSchemaCurrency | null>(eb.lit(null), sql`accounter_schema.currency`),
            )
            .end();
        return [
          'c.id',
          'c.owner_id',
          'c.is_property',
          'c.accountant_status',
          'c.user_description',
          'c.created_at',
          'c.updated_at',
          eb.fn.coalesce('c.tax_category_id', 'tcm.tax_category_id').as('tax_category_id'),
          eb.fn
            .coalesce(
              eb.cast<string | null>(
                eb
                  .case()
                  .when('dbc.invoices_count', '>', lit(0))
                  .then(eb.ref('dbc.js_invoice_event_amount'))
                  .when('dbc.receipts_count', '>', lit(0))
                  .then(eb.ref('dbc.js_receipt_event_amount'))
                  .else(eb.ref('dbc.js_proforma_event_amount'))
                  .end(),
                'numeric',
              ),
              'tbc.event_amount',
            )
            .as('event_amount'),
          'tbc.min_event_date as transactions_min_event_date',
          'tbc.max_event_date as transactions_max_event_date',
          'tbc.min_debit_date as transactions_min_debit_date',
          'tbc.max_debit_date as transactions_max_debit_date',
          'tbc.min_debit_timestamp as transactions_min_debit_timestamp',
          'tbc.max_debit_timestamp as transactions_max_debit_timestamp',
          'tbc.fee_excluded_event_amount as transactions_fee_excluded_amount',
          'tbc.account_array',
          // Enum arrays go out as TEXT[]: node-postgres has no array parser for the custom
          // accounter_schema.currency OID, so a currency[] would arrive as the literal '{USD}'.
          eb
            .cast<string[] | null>('tbc.fee_excluded_currency_array', sql`TEXT[]`)
            .as('transactions_fee_excluded_currencies'),
          'tbc.event_amount as transactions_event_amount',
          singleCurrency('tbc.currency_array').as('transactions_currency'),
          'tbc.transactions_count',
          'tbc.invalid_transactions',
          'tbc.missing_counterparty_transactions',
          'dbc.missing_counterparty_documents',
          eb.fn.coalesce('dbc.min_event_date', 'dbc.min_any_event_date').as('documents_min_date'),
          eb.fn.coalesce('dbc.max_event_date', 'dbc.max_any_event_date').as('documents_max_date'),
          eb.fn
            .coalesce('dbc.invoice_event_amount', 'dbc.receipt_event_amount')
            .as('documents_event_amount'),
          eb.fn
            .coalesce('dbc.invoice_vat_amount', 'dbc.receipt_vat_amount')
            .as('documents_vat_amount'),
          'dbc.js_invoice_event_amount as documents_invoice_amount',
          'dbc.js_receipt_event_amount as documents_receipt_amount',
          'dbc.js_proforma_event_amount as documents_proforma_amount',
          'dbc.js_invoice_vat_amount as documents_invoice_vat_amount',
          'dbc.js_receipt_vat_amount as documents_receipt_vat_amount',
          eb
            .cast<string[] | null>('dbc.js_accountancy_currency_array', sql`TEXT[]`)
            .as('documents_accountancy_currencies'),
          eb
            .cast<string[] | null>('dbc.js_proforma_currency_array', sql`TEXT[]`)
            .as('documents_proforma_currencies'),
          singleCurrency('dbc.currency_array').as('documents_currency'),
          'dbc.invoices_count',
          'dbc.receipts_count',
          'dbc.documents_count',
          'dbc.invalid_documents',
          'dbc.open_docs_flag',
          'bbc.business_array',
          'bbc.filtered_business_array as main_business_array',
          'b.id as business_id',
          eb.fn.coalesce('b.can_settle_with_receipt', eb.lit(false)).as('can_settle_with_receipt'),
          'tgc.tags_array as tags',
          'btc.business_trip_id',
          'lbc.ledger_count',
          'lbc.ledger_financial_entities',
          'lbc.min_value_date as ledger_min_value_date',
          'lbc.max_value_date as ledger_max_value_date',
          'lbc.min_invoice_date as ledger_min_invoice_date',
          'lbc.max_invoice_date as ledger_max_invoice_date',
          'sebc.min_date as securities_executions_min_date',
          'sebc.max_date as securities_executions_max_date',
          'y.years_of_relevance',
          'c.invoice_payment_currency_diff',
          'c.type',
          'c.optional_vat',
          eb.fn.coalesce('b.no_invoices_required', eb.lit(false)).as('no_invoices_required'),
          'c.documents_optional_flag',
        ];
      })
  );
}

function enrichedChargesQuery(f: ChargeListFilters) {
  return kysely
    .with(cte => cte('filtered_charges').materialized(), filteredCharges(f))
    .with('years_of_relevance', yearsOfRelevance)
    .with('transactions_by_charge', transactionsByCharge)
    .with('documents_by_charge', documentsByCharge)
    .with('businesses_by_charge', db => businessesByCharge(db, { includeMiscExpenses: true }))
    .with('tags_by_charge', tagsByCharge)
    .with('ledger_by_charge', ledgerByCharge)
    .with('securities_executions_by_charge', securitiesExecutionsByCharge)
    .with('enriched_charges', enrichedCharges);
}

export type EnrichedChargeRow = RowOf<ReturnType<typeof enrichedCharges>>;

// ---------------------------------------------------------------------------------------------
// The list: filters, sort, page
// ---------------------------------------------------------------------------------------------

type ListScope = ExpressionBuilder<DB & { ec: EnrichedChargeRow }, 'ec'>;
type Predicate = (eb: ListScope) => Expression<SqlBool>;

/** The WHERE of the list, one predicate per filter that is set. They are ANDed. */
function listPredicates(f: ChargeListFilters): Predicate[] {
  const predicates: Predicate[] = [];
  const add = (predicate: Predicate) => predicates.push(predicate);
  // An `&&` that a missing array (a charge with none of the thing) must not turn into NULL.
  const overlaps = (
    eb: ListScope,
    array: Expression<string[] | null>,
    values: Expression<string[]>,
  ) => eb.fn.coalesce(eb(array, '&&', values), eb.lit(false));
  const list = (eb: ListScope, values: readonly string[]) => eb.val([...values]);

  const { businessIds, excludedBusinessIds, tags, excludedTags, accountIds, excludedAccountIds } =
    f;
  if (businessIds) add(eb => eb('ec.business_array', '&&', list(eb, businessIds)));
  if (excludedBusinessIds)
    add(eb => eb.not(overlaps(eb, eb.ref('ec.business_array'), list(eb, excludedBusinessIds))));

  const { fromDate, toDate, fromAnyDate, toAnyDate } = f;
  const asDate = (eb: ListScope, date: string) => eb.cast<TimelessDateString>(eb.val(date), 'date');
  if (fromDate !== null)
    add(eb =>
      eb(
        eb.fn.coalesce(
          'ec.documents_min_date',
          'ec.transactions_min_event_date',
          'ec.securities_executions_min_date',
        ),
        '>=',
        asDate(eb, fromDate),
      ),
    );
  if (fromAnyDate !== null)
    add(eb =>
      eb(
        eb.fn('greatest', [
          'ec.documents_max_date',
          'ec.transactions_max_event_date',
          'ec.transactions_max_debit_date',
          'ec.ledger_max_invoice_date',
          'ec.ledger_max_value_date',
          'ec.securities_executions_max_date',
        ]),
        '>=',
        asDate(eb, fromAnyDate),
      ),
    );
  if (toDate !== null)
    add(eb =>
      eb(
        eb.fn.coalesce(
          'ec.documents_max_date',
          'ec.transactions_max_event_date',
          'ec.securities_executions_max_date',
        ),
        '<=',
        asDate(eb, toDate),
      ),
    );
  if (toAnyDate !== null)
    add(eb =>
      eb(
        eb.fn('least', [
          'ec.documents_min_date',
          'ec.transactions_min_event_date',
          'ec.transactions_min_debit_date',
          'ec.ledger_min_invoice_date',
          'ec.ledger_min_value_date',
          'ec.securities_executions_min_date',
        ]),
        '<=',
        asDate(eb, toAnyDate),
      ),
    );

  if (f.chargeType === 'INCOME') add(eb => eb('ec.transactions_event_amount', '>', lit(0)));
  else if (f.chargeType === 'EXPENSE') add(eb => eb('ec.transactions_event_amount', '<=', lit(0)));
  else if (f.chargeType !== 'ALL') add(eb => eb.lit(false));

  const { type } = f;
  if (type !== null) add(eb => eb('ec.type', '=', type));

  const countIsZero = (
    eb: ListScope,
    count:
      | 'ec.invoices_count'
      | 'ec.receipts_count'
      | 'ec.documents_count'
      | 'ec.transactions_count'
      | 'ec.ledger_count',
  ) => eb(eb.fn.coalesce(count, lit(0)), '=', lit(0));
  if (f.withoutInvoice) add(eb => countIsZero(eb, 'ec.invoices_count'));
  if (f.withoutReceipt)
    add(eb =>
      eb.and([countIsZero(eb, 'ec.receipts_count'), eb('ec.no_invoices_required', 'is', false)]),
    );
  if (f.withoutDocuments) add(eb => countIsZero(eb, 'ec.documents_count'));
  if (f.withoutTransactions) add(eb => countIsZero(eb, 'ec.transactions_count'));
  if (f.withOpenDocuments) add(eb => eb('ec.open_docs_flag', 'is', true));
  if (f.withoutLedger) add(eb => countIsZero(eb, 'ec.ledger_count'));

  const { accountantStatuses } = f;
  if (accountantStatuses)
    add(eb =>
      eb(
        'ec.accountant_status',
        '=',
        eb.fn.any(
          eb.cast<AccounterSchemaAccountantStatus[]>(
            eb.val([...accountantStatuses]),
            sql`accounter_schema.accountant_status[]`,
          ),
        ),
      ),
    );

  if (tags) add(eb => eb('ec.tags', '&&', list(eb, tags)));
  if (excludedTags) add(eb => eb.not(overlaps(eb, eb.ref('ec.tags'), list(eb, excludedTags))));
  if (f.withoutTags)
    add(eb =>
      eb(eb.fn.coalesce(eb.fn('array_length', ['ec.tags', eb.lit(1)]), lit(0)), '=', lit(0)),
    );

  const uuids = (eb: ListScope, ids: readonly string[]) =>
    eb.cast<string[]>(list(eb, ids), sql`uuid[]`);
  const { businessTripIds } = f;
  if (businessTripIds)
    add(eb => eb('ec.business_trip_id', '=', eb.fn.any(uuids(eb, businessTripIds))));
  if (accountIds) add(eb => eb('ec.account_array', '&&', uuids(eb, accountIds)));
  if (excludedAccountIds)
    add(eb => eb.not(overlaps(eb, eb.ref('ec.account_array'), uuids(eb, excludedAccountIds))));

  if (f.withMissingCounterparty)
    add(eb =>
      eb.or([
        eb(
          eb.fn.coalesce('ec.missing_counterparty_transactions', eb.lit(false)),
          '=',
          eb.lit(true),
        ),
        eb(eb.fn.coalesce('ec.missing_counterparty_documents', eb.lit(false)), '=', eb.lit(true)),
      ]),
    );

  return predicates;
}

/** The sort key and its direction, or null when only the `id` tie-break applies. */
function sortKey(f: ChargeListFilters) {
  if (f.asc !== true && f.asc !== false) return null;
  const direction = f.asc ? 'asc' : 'desc';
  switch (f.sortColumn) {
    case 'event_date':
      return {
        direction,
        key: (eb: ListScope) =>
          eb.refTuple(
            // Kysely's typed coalesce takes up to five arguments
            eb.fn<TimelessDateString | null>('coalesce', [
              'ec.transactions_min_debit_date',
              'ec.transactions_min_event_date',
              'ec.documents_min_date',
              'ec.ledger_min_value_date',
              'ec.ledger_min_invoice_date',
              'ec.securities_executions_min_date',
            ]),
            eb.fn.coalesce('ec.documents_min_date', 'ec.transactions_min_event_date'),
            'ec.id',
          ),
      } as const;
    case 'event_amount':
      return {
        direction,
        key: (eb: ListScope) => eb.refTuple('ec.event_amount', 'ec.id'),
      } as const;
    case 'abs_event_amount':
      return {
        direction,
        key: (eb: ListScope) => eb.fn('abs', [eb.cast('ec.event_amount', 'decimal')]),
      } as const;
    default:
      return null;
  }
}

/** `ec.*` plus what the list adds to every row. */
function listColumns(eb: ListScope) {
  return [
    eb.fn<string | null>('abs', ['ec.event_amount']).as('abs_event_amount'),
    // the number of matching charges, taken before the page: identical on every row
    eb.fn.countAll<string>().over().as('total_count'),
  ];
}

// ---------------------------------------------------------------------------------------------
// Missing info: what validateCharge (helpers/validate.helper.ts) reports a charge as missing,
// worked out in SQL so the list can filter by it. Same reasons, same order, and each step names
// the TypeScript it mirrors. Two deliberate differences: it uses the admin context of the owner
// of each charge (the TypeScript uses that of the request), and an invoice whose exchange rate is
// missing counts as missing its allocation number (the TypeScript throws).
//
// The per-charge steps are subqueries ending in OFFSET 0 so Postgres computes each once: without
// it the planner copies a step into every expression that reads it. Kysely has no FROM-less
// subquery that can see the outer row, so each step selects from a one-row `(SELECT 1)` instead.
// ---------------------------------------------------------------------------------------------

/** getAllSecurityBusinessIds */
function securityBusinesses(db: ScopedCharges) {
  return db.selectFrom('accounter_schema.businesses_securities as bs').select('bs.id');
}

type MissingInfoCtes = {
  mi_security_businesses: RowOf<ReturnType<typeof securityBusinesses>>;
};
type MissingInfoCreator = QueryCreator<DB & { filtered_charges: ChargeRow } & MissingInfoCtes>;

/**
 * linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
 * securities of those it does when it is a securities charge (by Poalim key, else by ISIN)
 */
function linkedExecutionBusinesses(db: ScopedCharges) {
  return db
    .selectFrom('accounter_schema.charges_securities_executions as cse')
    .innerJoin('filtered_charges as fc', 'fc.id', 'cse.charge_id')
    .leftJoin('accounter_schema.poalim_securities_transactions as pst', join =>
      join
        .onRef('pst.id', '=', 'cse.execution_id')
        .onRef('pst.owner_id', '=', 'fc.owner_id')
        .on('fc.type', '=', lit('FOREIGN_SECURITIES')),
    )
    .leftJoin('accounter_schema.security_identifiers as by_key', join =>
      join
        .onRef('by_key.owner_id', '=', 'fc.owner_id')
        .on('by_key.identifier_type', '=', lit('POALIM_SECURITY_KEY'))
        .onRef('by_key.identifier_value', '=', 'pst.security'),
    )
    .leftJoin('accounter_schema.security_identifiers as by_isin', join =>
      join
        .on('by_key.business_id', 'is', null)
        .onRef('by_isin.owner_id', '=', 'fc.owner_id')
        .on('by_isin.identifier_type', '=', lit('ISIN'))
        .on(eb =>
          eb(
            'by_isin.identifier_value',
            '=',
            eb.fn<string | null>('nullif', ['pst.isin', lit('')]),
          ),
        ),
    )
    .select(eb => [
      eb.ref('cse.charge_id').$notNull().as('charge_id'),
      eb
        .fn<string[]>('array_remove', [
          eb.fn
            .agg<string[]>('array_agg', [
              eb.fn.coalesce('by_key.business_id', 'by_isin.business_id'),
            ])
            .distinct(),
          eb.lit(null),
        ])
        .as('linked_business_ids'),
    ])
    .groupBy('cse.charge_id');
}

/**
 * pruneOffsettingSecurityCandidates: the securities whose trades in a charge net to zero in
 * every currency
 */
function offsettingSecurities(db: MissingInfoCreator) {
  const netPerCurrency = db
    .selectFrom('accounter_schema.transactions as t')
    .innerJoin('filtered_charges as fc', 'fc.id', 't.charge_id')
    .innerJoin('mi_security_businesses as sb', 'sb.id', 't.business_id')
    .select(eb => [
      't.charge_id',
      eb.ref('t.business_id').$notNull().as('business_id'),
      eb.fn('round', [eb.cast(eb.fn.sum('t.amount'), 'numeric'), eb.lit(2)]).as('net'),
    ])
    .where('t.is_fee', 'is not', true)
    .groupBy(['t.charge_id', 't.business_id', 't.currency']);
  const offsetting = db
    .selectFrom(netPerCurrency.as('nets'))
    .select(['nets.charge_id', 'nets.business_id'])
    .groupBy(['nets.charge_id', 'nets.business_id'])
    .having(eb => eb.fn.agg<boolean>('bool_and', [eb('nets.net', '=', lit(0))]));

  return db
    .selectFrom(offsetting.as('offsetting'))
    .select(eb => [
      'offsetting.charge_id',
      eb.fn.agg<string[]>('array_agg', ['offsetting.business_id']).as('business_ids'),
    ])
    .groupBy('offsetting.charge_id');
}

/** The bar an invoice's amount before VAT, in local currency, must reach to need an allocation number. */
function allocationNumberBar(
  eb: ExpressionBuilder<DB & { d: Selectable<AccounterSchemaDocuments> }, 'd'>,
) {
  const year = sql<number>`EXTRACT(YEAR FROM ${eb.ref('d.date')})`;
  const month = sql<number>`EXTRACT(MONTH FROM ${eb.ref('d.date')})`;
  return eb
    .case()
    .when(year, '=', eb.lit(2025))
    .then(eb.lit(20_000))
    .when(eb.and([eb(year, '=', eb.lit(2026)), eb(month, '<', eb.lit(6))]))
    .then(eb.lit(10_000))
    .else(eb.lit(5000))
    .end();
}

/**
 * basicDocumentValidation, and validateDocumentAllocation for the invoices it asks an
 * allocation number of
 */
function documentIssues(db: ScopedCharges) {
  return db
    .selectFrom('accounter_schema.documents as d')
    .innerJoin('filtered_charges as fc', 'fc.id', 'd.charge_id')
    .innerJoin('accounter_schema.user_context as uc', 'uc.owner_id', 'fc.owner_id')
    .select(eb => {
      const isValid = eb
        .case()
        .when('d.type', '=', lit('UNPROCESSED'))
        .then(eb.lit(false))
        .when('d.type', '=', lit('OTHER'))
        .then(eb.lit(true))
        .else(
          eb.and([
            eb('d.debtor_id', 'is not', null),
            eb('d.creditor_id', 'is not', null),
            eb('d.date', 'is not', null),
            eb('d.total_amount', 'is not', null),
            eb('d.currency_code', 'is not', null),
            eb(eb.fn.coalesce('d.serial_number', lit('')), '<>', lit('')),
            eb('d.charge_id', 'is not', null),
            eb.or([
              eb('d.type', 'not in', [
                lit('INVOICE'),
                lit('CREDIT_INVOICE'),
                lit('INVOICE_RECEIPT'),
              ]),
              eb('d.vat_amount', 'is not', null),
            ]),
          ]),
        )
        .end();

      // the amount before VAT in the local currency of the owner, at the latest rate on or
      // before the date of the document, against the bar for its year
      const belowBar = eb
        .selectFrom(oneRow().as('one'))
        .leftJoinLateral(
          eb =>
            eb
              .selectFrom('accounter_schema.exchange_rates as er')
              .selectAll('er')
              .whereRef('er.exchange_date', '<=', 'd.date')
              .orderBy('er.exchange_date', 'desc')
              .limit(1)
              .as('er'),
          join => join.on('d.currency_code', '<>', eb.ref('uc.default_local_currency')),
        )
        .select(eb => {
          const rate = eb
            .case()
            .when('d.currency_code', '=', eb.ref('uc.default_local_currency'))
            .then(eb.lit(1))
            .else(
              eb.cast<number>(
                eb
                  .case('d.currency_code')
                  .when(lit('USD'))
                  .then(eb.ref('er.usd'))
                  .when(lit('EUR'))
                  .then(eb.ref('er.eur'))
                  .when(lit('GBP'))
                  .then(eb.ref('er.gbp'))
                  .when(lit('CAD'))
                  .then(eb.ref('er.cad'))
                  .when(lit('JPY'))
                  .then(eb.ref('er.jpy'))
                  .when(lit('AUD'))
                  .then(eb.ref('er.aud'))
                  .when(lit('SEK'))
                  .then(eb.ref('er.sek'))
                  .end(),
                'double precision',
              ),
            )
            .end();
          // Kysely does not parenthesize a nested binary operation: `eb.parens` keeps `(a - b) * rate`
          const beforeVat = eb.parens(
            eb(eb.fn('abs', ['d.total_amount']), '-', eb.fn('abs', ['d.vat_amount'])),
          );
          return eb(eb(beforeVat, '*', rate), '<', allocationNumberBar(eb)).as('below_bar');
        });

      return [
        'd.charge_id',
        eb.fn.agg<boolean>('bool_or', [eb.not(isValid)]).as('has_invalid'),
        eb.fn
          .agg<boolean>('bool_or', [
            eb.and([
              eb('d.type', 'in', [lit('INVOICE'), lit('INVOICE_RECEIPT')]),
              eb(eb.fn.coalesce('d.vat_amount', lit(0)), '<>', lit(0)),
              eb.or([
                eb('d.date', 'is', null),
                eb(eb.fn.coalesce('d.total_amount', lit(0)), '=', lit(0)),
                eb('d.currency_code', 'is', null),
                eb.and([
                  eb(eb.fn.coalesce('d.allocation_number', lit('')), '=', lit('')),
                  eb('d.date', '>=', lit('2025-01-01')),
                  eb.not(eb.fn.coalesce(belowBar, eb.lit(false))),
                ]),
              ]),
            ]),
          ])
          .as('missing_allocation_number'),
      ];
    })
    .groupBy('d.charge_id');
}

type FactsDB = DB & {
  filtered_charges: ChargeRow;
  mi_executions: RowOf<ReturnType<typeof linkedExecutionBusinesses>>;
  mi_offsetting: RowOf<ReturnType<typeof offsettingSecurities>>;
  mi_documents: RowOf<ReturnType<typeof documentIssues>>;
};

/** One row per charge, so the list below joins the lot once */
function missingInfoFacts(db: QueryCreator<FactsDB>) {
  return db
    .selectFrom('filtered_charges as fc')
    .innerJoin('accounter_schema.user_context as uc', 'uc.owner_id', 'fc.owner_id')
    .leftJoin('mi_executions as mx', 'mx.charge_id', 'fc.id')
    .leftJoin('mi_offsetting as mo', 'mo.charge_id', 'fc.id')
    .leftJoin('mi_documents as md', 'md.charge_id', 'fc.id')
    .select(eb => [
      'fc.id as charge_id',
      'uc.bank_deposit_business_id',
      'uc.securities_context',
      'uc.dividend_withholding_tax_business_id',
      'uc.vat_business_id',
      'uc.isracard_business_id',
      'uc.amex_business_id',
      'uc.cal_business_id',
      'uc.otsar_hahayal_credit_card_business_id',
      'uc.general_fee_tax_category_id',
      'uc.locality',
      eb('mx.charge_id', 'is not', null).as('has_executions'),
      eb.fn.coalesce('mx.linked_business_ids', EMPTY_UUID_ARRAY).as('linked_business_ids'),
      eb.fn.coalesce('mo.business_ids', EMPTY_UUID_ARRAY).as('offsetting_business_ids'),
      'md.has_invalid as has_invalid_documents',
      'md.missing_allocation_number',
    ]);
}

function withMissingInfoCtes(db: ReturnType<typeof enrichedChargesQuery>) {
  return db
    .with('mi_security_businesses', securityBusinesses)
    .with('mi_executions', linkedExecutionBusinesses)
    .with('mi_offsetting', offsettingSecurities)
    .with('mi_documents', documentIssues)
    .with('mi_facts', missingInfoFacts);
}

/** A one-row FROM for the per-charge steps (see above) */
function oneRow() {
  return kysely.selectNoFrom(eb => eb.lit(1).as('one'));
}

type FactsRow = RowOf<ReturnType<typeof missingInfoFacts>>;
// The scopes below type the left-joined rows as not null: Kysely's AND/OR take only non-null
// booleans. The SQL handles the NULLs as written.
type ChargeScope = DB & MissingInfoCtes & { ec: EnrichedChargeRow; f: FactsRow };

/** `ARRAY(SELECT unnest(a) EXCEPT SELECT unnest(b))` */
function arrayExcept(a: Expression<string[] | null>, b: Expression<string[] | null>) {
  return sql<string[]>`ARRAY(SELECT unnest(${a}) EXCEPT SELECT unnest(${b}))`;
}

/** `ARRAY(SELECT u FROM unnest(a) u WHERE NOT u = ANY (b))`: a without b, in a's order */
function arrayWithout(a: Expression<string[] | null>, b: Expression<string[] | null>) {
  return sql<string[]>`ARRAY(SELECT u FROM unnest(${a}) u WHERE NOT u = ANY (${b}))`;
}

/** getChargeBusinesses: the candidates for main counterparty */
function businessCandidates(eb: ExpressionBuilder<ChargeScope, 'ec' | 'f'>) {
  const sqlMain = eb.fn.coalesce('ec.main_business_array', EMPTY_UUID_ARRAY);
  return eb
    .selectFrom(oneRow().as('one'))
    .select(eb => [
      sqlMain.as('sql_main'),
      eb(sqlMain, '||', arrayExcept(eb.ref('f.linked_business_ids'), sqlMain)).as('candidates'),
      eb(
        eb.fn.coalesce('ec.business_array', EMPTY_UUID_ARRAY),
        '||',
        eb.ref('f.linked_business_ids'),
      ).as('all_business_ids'),
      eb
        .selectFrom('mi_security_businesses as sb')
        .select(eb =>
          eb.fn.coalesce(eb.fn.agg<string[]>('array_agg', ['sb.id']), EMPTY_UUID_ARRAY).as('ids'),
        )
        .as('security_ids'),
    ])
    .offset(0);
}

type CandidatesRow = RowOf<ReturnType<typeof businessCandidates>>;
type CandidatesScope = ChargeScope & { cand: CandidatesRow };

/** pruneOffsettingSecurityCandidates: when a security carries exposure, the securities that net to zero give way */
function narrowedCandidates(eb: ExpressionBuilder<CandidatesScope, 'f' | 'cand'>) {
  const kept = eb
    .selectFrom(oneRow().as('one'))
    .select(arrayWithout(eb.ref('cand.candidates'), eb.ref('f.offsetting_business_ids')).as('kept'))
    .offset(0);
  return eb
    .selectFrom(kept.as('k'))
    .select(eb => [
      eb
        .case()
        .when(
          eb.and([
            eb(eb.fn('cardinality', ['cand.candidates']), '>', lit(1)),
            eb('k.kept', '&&', eb.ref('cand.security_ids')),
          ]),
        )
        .then(eb.ref('k.kept'))
        .else(eb.ref('cand.candidates'))
        .end()
        .as('main_ids'),
    ])
    .offset(0);
}

type NarrowedScope = CandidatesScope & { narrowed: RowOf<ReturnType<typeof narrowedCandidates>> };

function mainBusiness(eb: ExpressionBuilder<NarrowedScope, 'ec' | 'cand' | 'narrowed'>) {
  const cardinality = (array: 'cand.candidates' | 'cand.sql_main' | 'narrowed.main_ids') =>
    eb.fn<number>('cardinality', [array]);
  const singleNarrowed = firstElement(eb.ref('narrowed.main_ids'));
  return eb
    .selectFrom(oneRow().as('one'))
    .select(eb => [
      eb
        .case()
        .when(cardinality('cand.candidates'), '>', cardinality('cand.sql_main'))
        .then(
          eb.case().when(cardinality('narrowed.main_ids'), '=', lit(1)).then(singleNarrowed).end(),
        )
        .else(
          eb.fn.coalesce(
            'ec.business_id',
            eb
              .case()
              .when(
                eb.and([
                  eb(cardinality('cand.sql_main'), '>', lit(1)),
                  eb(cardinality('narrowed.main_ids'), '=', lit(1)),
                ]),
              )
              .then(singleNarrowed)
              .end(),
          ),
        )
        .end()
        .as('main_business_id'),
      eb
        .and([
          eb(cardinality('narrowed.main_ids'), '>', lit(1)),
          eb('narrowed.main_ids', '<@', eb.ref('cand.security_ids')),
        ])
        .as('spans_several_securities'),
    ])
    .offset(0);
}

type BusinessScope = NarrowedScope & { biz: RowOf<ReturnType<typeof mainBusiness>> };

/** getChargeType / deriveChargeType */
function chargeType(
  eb: ExpressionBuilder<BusinessScope, 'ec' | 'f' | 'cand' | 'biz'>,
  dividendPaymentBusinessIds: readonly string[],
) {
  const business = eb.ref('biz.main_business_id');
  const derived = eb
    .case()
    .when('ec.business_trip_id', 'is not', null)
    .then(lit('BUSINESS_TRIP'))
    .when(
      eb.and([
        eb('f.bank_deposit_business_id', 'is not', null),
        eb.or([
          eb(business, '=', eb.ref('f.bank_deposit_business_id')),
          eb('f.bank_deposit_business_id', '=', eb.fn.any('cand.all_business_ids')),
        ]),
      ]),
    )
    .then(lit('BANK_DEPOSIT'))
    .when(
      eb.or([
        eb(business, '=', eb.fn.any('cand.security_ids')),
        eb('cand.all_business_ids', '&&', eb.ref('cand.security_ids')),
        eb(
          eb.fn('lower', [
            sql<string>`${eb.ref('f.securities_context')} ->> 'foreignSecuritiesBusinessId'`,
          ]),
          '=',
          // array_append is what `all_business_ids || main_business_id` resolves to
          eb.fn.any(
            eb.cast<string[]>(
              eb.fn<string[]>('array_append', ['cand.all_business_ids', business]),
              sql`TEXT[]`,
            ),
          ),
        ),
      ]),
    )
    .then(lit('FOREIGN_SECURITIES'))
    // account_array is already distinct
    .when(
      eb(
        eb.fn('cardinality', [eb.fn('array_remove', ['ec.account_array', eb.lit(null)])]),
        '>',
        lit(1),
      ),
    )
    .then(lit('INTERNAL'))
    .when(
      'cand.all_business_ids',
      '&&',
      // `&&` and `||` share a precedence level in Postgres: without the parens this is `(a && b) || c`
      eb.parens(
        eb(
          pgArray([eb.ref('f.dividend_withholding_tax_business_id')]),
          '||',
          eb.cast<string[]>(eb.val([...dividendPaymentBusinessIds]), sql`UUID[]`),
        ),
      ),
    )
    .then(lit('DIVIDEND'))
    .when(business, '=', eb.ref('f.vat_business_id'))
    .then(lit('VAT'))
    .when(
      business,
      '=',
      eb.fn.any(
        pgArray([
          eb.ref('f.isracard_business_id'),
          eb.ref('f.amex_business_id'),
          eb.ref('f.cal_business_id'),
          eb.ref('f.otsar_hahayal_credit_card_business_id'),
        ]),
      ),
    )
    .then(lit('CREDITCARD_BANK'))
    .else(lit('COMMON'))
    .end();

  return eb
    .selectFrom(oneRow().as('one'))
    .select(eb => [
      eb.fn
        .coalesce(
          'ec.type',
          eb.cast<AccounterSchemaChargeType>(derived, sql`accounter_schema.charge_type`),
        )
        .as('charge_type'),
      eb.fn
        .coalesce(
          eb('ec.tax_category_id', '=', eb.ref('f.general_fee_tax_category_id')),
          eb.lit(false),
        )
        .as('is_general_fees'),
    ])
    .offset(0);
}

type TypeScope = BusinessScope & { ct: RowOf<ReturnType<typeof chargeType>> };

function requirements(eb: ExpressionBuilder<TypeScope, 'f' | 'biz' | 'ct'>) {
  const isSecurities = eb('ct.charge_type', '=', lit('FOREIGN_SECURITIES'));
  return eb
    .selectFrom(oneRow().as('one'))
    .select(eb => [
      eb.and([isSecurities, eb.ref('f.has_executions')]).as('books_security_executions'),
      eb.and([isSecurities, eb.ref('biz.spans_several_securities')]).as('is_multi_security'),
      eb
        .or([
          eb('ct.charge_type', 'in', [lit('INTERNAL'), lit('PAYROLL'), lit('FINANCIAL')]),
          eb.ref('ct.is_general_fees'),
        ])
        .as('business_not_required'),
    ])
    .offset(0);
}

/** The main business, the charge type and what they make the charge need */
function mainBusinessAndType(
  eb: ExpressionBuilder<ChargeScope, 'ec' | 'f'>,
  dividendPaymentBusinessIds: readonly string[],
) {
  return eb
    .selectFrom(eb => businessCandidates(eb).as('cand'))
    .crossJoinLateral(eb => narrowedCandidates(eb).as('narrowed'))
    .crossJoinLateral(eb => mainBusiness(eb).as('biz'))
    .crossJoinLateral(eb => chargeType(eb, dividendPaymentBusinessIds).as('ct'))
    .crossJoinLateral(eb => requirements(eb).as('req'))
    .select(['biz.main_business_id', 'ct.charge_type', 'ct.is_general_fees'])
    .selectAll('req');
}

type MainBusinessRow = RowOf<ReturnType<typeof mainBusinessAndType>>;
type ListedScope = ChargeScope & {
  mb: MainBusinessRow;
  b: Selectable<AccounterSchemaBusinesses>;
};

/** JavaScript's String.prototype.trim: whitespace and line terminators */
const TRIMMED_CHARACTERS = String.fromCodePoint(
  9,
  10,
  11,
  12,
  13,
  32,
  160,
  5760,
  8232,
  8233,
  8239,
  8287,
  12_288,
  65_279,
  ...Array.from({ length: 11 }, (_, i) => 8192 + i),
);

function missingInfoList(eb: ExpressionBuilder<ListedScope, 'ec' | 'f' | 'mb' | 'b'>) {
  const shouldHaveDocuments = eb
    .selectFrom(oneRow().as('one'))
    .select(eb =>
      eb
        .and([
          eb(
            'mb.charge_type',
            'not in',
            [
              'PAYROLL',
              'INTERNAL',
              'DIVIDEND',
              'CONVERSION',
              'VAT',
              'CREDITCARD_BANK',
              'FINANCIAL',
              'BUSINESS_TRIP',
              'BANK_DEPOSIT',
              'FOREIGN_SECURITIES',
            ].map(type => lit(type)),
          ),
          eb.not(eb.ref('mb.is_general_fees')),
          eb('b.no_invoices_required', 'is not', true),
          eb('ec.documents_optional_flag', 'is not', true),
        ])
        .as('should_have_documents'),
    )
    .offset(0);

  const vatAmount = eb.fn.coalesce(
    'ec.documents_invoice_vat_amount',
    'ec.documents_receipt_vat_amount',
  );
  const checks = (
    eb: ExpressionBuilder<
      ListedScope & { sd: { should_have_documents: SqlBool } },
      'ec' | 'f' | 'mb' | 'b' | 'sd'
    >,
  ) =>
    eb
      .selectFrom(oneRow().as('one'))
      .select(eb => [
        eb
          .or([
            eb.ref('mb.business_not_required'),
            eb('b.id', 'is not', null),
            eb.and([eb.ref('mb.books_security_executions'), eb('mb.main_business_id', 'is', null)]),
            eb.ref('mb.is_multi_security'),
          ])
          .as('business_is_fine'),
        eb
          .or([
            eb.not(eb.ref('sd.should_have_documents')),
            eb.and([
              eb('f.has_invalid_documents', 'is not', true),
              eb.or([
                eb(eb.fn.coalesce('ec.invoices_count', lit(0)), '>', lit(0)),
                eb.and([
                  eb('b.can_settle_with_receipt', 'is', true),
                  eb(eb.fn.coalesce('ec.receipts_count', lit(0)), '>', lit(0)),
                ]),
              ]),
              eb('f.missing_allocation_number', 'is not', true),
            ]),
          ])
          .as('documents_are_fine'),
        eb
          .or([
            eb('mb.charge_type', '=', lit('FINANCIAL')),
            eb.and([
              eb.or([
                eb(eb.fn.coalesce('ec.transactions_count', lit(0)), '>=', lit(1)),
                eb.ref('mb.books_security_executions'),
              ]),
              eb('ec.invalid_transactions', 'is not', true),
            ]),
          ])
          .as('transactions_are_fine'),
        eb(
          eb.fn('length', [
            eb.fn('btrim', [
              eb.fn.coalesce('ec.user_description', lit('')),
              eb.val(TRIMMED_CHARACTERS),
            ]),
          ]),
          '>',
          lit(0),
        ).as('description_is_fine'),
        eb
          .or([
            eb.not(eb.ref('sd.should_have_documents')),
            eb.ref('mb.is_general_fees'),
            eb.and([
              eb(vatAmount, 'is not', null),
              eb.or([
                eb('ec.optional_vat', 'is', true),
                eb.and([
                  eb('b.id', 'is not', null),
                  eb.or([
                    eb('b.country', 'is distinct from', eb.ref('f.locality')),
                    eb('b.exempt_dealer', 'is', true),
                    eb('b.optional_vat', 'is', true),
                  ]),
                ]),
                eb(vatAmount, '<>', lit(0)),
              ]),
            ]),
          ])
          .as('vat_is_fine'),
        eb
          .or([
            eb('mb.charge_type', 'in', [
              lit('PAYROLL'),
              lit('INTERNAL'),
              lit('FOREIGN_SECURITIES'),
            ]),
            eb('ec.tax_category_id', 'is not', null),
          ])
          .as('tax_category_is_fine'),
      ])
      .offset(0);

  return eb
    .selectFrom(shouldHaveDocuments.as('sd'))
    .crossJoinLateral(eb => checks(eb).as('r'))
    .select(eb => {
      const missingWhen = (notFine: Expression<SqlBool>, reason: MissingChargeInfo) =>
        eb.case().when(notFine).then(lit(reason)).end();
      return eb
        .fn<MissingChargeInfo[]>('array_remove', [
          eb.cast(
            pgArray([
              missingWhen(
                eb.not(eb.ref('r.business_is_fine')),
                'COUNTERPARTY' as MissingChargeInfo,
              ),
              missingWhen(eb.not(eb.ref('r.documents_are_fine')), 'DOCUMENTS' as MissingChargeInfo),
              missingWhen(
                eb.not(eb.ref('r.transactions_are_fine')),
                'TRANSACTIONS' as MissingChargeInfo,
              ),
              missingWhen(
                eb.not(eb.ref('r.description_is_fine')),
                'DESCRIPTION' as MissingChargeInfo,
              ),
              missingWhen(
                eb(
                  eb.fn.coalesce(eb.fn('array_length', ['ec.tags', eb.lit(1)]), lit(0)),
                  '=',
                  lit(0),
                ),
                'TAGS' as MissingChargeInfo,
              ),
              missingWhen(eb.not(eb.ref('r.vat_is_fine')), 'VAT' as MissingChargeInfo),
              missingWhen(
                eb.not(eb.ref('r.tax_category_is_fine')),
                'TAX_CATEGORY' as MissingChargeInfo,
              ),
            ]),
            sql`TEXT[]`,
          ),
          eb.lit(null),
        ])
        .as('missing_info');
    })
    .where('f.charge_id', 'is not', null);
}

// ---------------------------------------------------------------------------------------------
// The query
// ---------------------------------------------------------------------------------------------

export function chargesByFiltersQuery(f: ChargeListFilters) {
  const predicates = listPredicates(f);
  const sort = sortKey(f);
  const { limit, offset, missingInfo, dividendPaymentBusinessIds } = f;

  if (!missingInfo) {
    return enrichedChargesQuery(f)
      .selectFrom('enriched_charges as ec')
      .selectAll('ec')
      .select(eb => [
        ...listColumns(eb),
        sql<MissingChargeInfo[] | null>`NULL::TEXT[]`.as('missing_info'),
      ])
      .$call(q => predicates.reduce((query, predicate) => query.where(predicate), q))
      .$if(sort !== null, q => q.orderBy(sort!.key, sort!.direction))
      .orderBy('ec.id')
      .$if(limit !== null, q => q.limit(limit as number))
      .$if(offset !== null, q => q.offset(offset as number));
  }

  return withMissingInfoCtes(enrichedChargesQuery(f))
    .selectFrom('enriched_charges as ec')
    .leftJoin('mi_facts as f', 'f.charge_id', 'ec.id')
    .leftJoinLateral(
      eb => mainBusinessAndType(eb, dividendPaymentBusinessIds).as('mb'),
      join => join.onTrue(),
    )
    .leftJoin('accounter_schema.businesses as b', join =>
      join.on(eb =>
        eb.and([
          eb.not(eb.ref('mb.business_not_required')).$notNull(),
          eb('b.id', '=', eb.ref('mb.main_business_id')),
        ]),
      ),
    )
    .leftJoinLateral(
      eb => missingInfoList(eb).as('mi'),
      join => join.onTrue(),
    )
    .selectAll('ec')
    .select(eb => [...listColumns(eb), 'mi.missing_info'])
    .$call(q => predicates.reduce((query, predicate) => query.where(predicate), q))
    .where(eb =>
      eb(
        'mi.missing_info',
        '&&',
        eb.cast<MissingChargeInfo[]>(eb.val([...missingInfo]), sql`TEXT[]`),
      ),
    )
    .$if(sort !== null, q => q.orderBy(sort!.key, sort!.direction))
    .orderBy('ec.id')
    .$if(limit !== null, q => q.limit(limit as number))
    .$if(offset !== null, q => q.offset(offset as number));
}

export type ChargesByFiltersRow = RowOf<ReturnType<typeof chargesByFiltersQuery>>;
