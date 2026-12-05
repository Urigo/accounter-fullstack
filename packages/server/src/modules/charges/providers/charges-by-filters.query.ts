import { sql, type Compilable, type InferResult, type QueryCreator, type RawBuilder } from 'kysely';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  chargesDb,
  type accountant_status,
  type charge_type,
  type ChargeRow,
  type ChargesDB,
  type currency,
  type document_type,
} from './charges.entities.js';

/**
 * The charges list: every charge in scope, enriched with what its transactions, documents, ledger
 * records, tags and counterparties add up to, then filtered, sorted and paged. One statement, built
 * from the named CTEs below; a filter that is not set adds nothing to it.
 */

/** What `getChargesByFilters` passes in, already normalized: `null` means "no such filter". */
export interface ChargesFilters {
  ownerIds: readonly (string | null | void)[] | null;
  IDs: readonly (string | null | void)[] | null;
  freeText: string | null;
  freeTextNumeric: string | null;
  excludedFreeText: string | null;
  excludedFreeTextNumeric: string | null;
  businessIds: string[] | null;
  excludedBusinessIds: string[] | null;
  fromDate: string | null;
  toDate: string | null;
  fromAnyDate: string | null;
  toAnyDate: string | null;
  chargeType: string;
  type: charge_type | null;
  withoutInvoice: boolean;
  withoutReceipt: boolean;
  withoutDocuments: boolean;
  withoutTransactions: boolean;
  withOpenDocuments: boolean;
  withoutLedger: boolean;
  withoutTags: boolean;
  withMissingCounterparty: boolean;
  accountantStatuses: readonly accountant_status[] | null;
  tags: string[] | null;
  excludedTags: string[] | null;
  businessTripIds: string[] | null;
  accountIds: string[] | null;
  excludedAccountIds: string[] | null;
  missingInfo: string[] | null;
  dividendPaymentBusinessIds: string[];
  /** Only `true` and `false` sort; anything else (an explicit `undefined`) leaves the id order. */
  asc: boolean | null | void;
  sortColumn: string | null | void;
  limit: number | string | null;
  offset: number | string | null;
}

export function chargesByFiltersQuery(f: ChargesFilters) {
  const enriched = withTextSearch(chargesDb, f)
    .with(
      cte => cte('filtered_charges').materialized(),
      qc => filteredCharges(qc, f),
    )
    .with('years_of_relevance', yearsOfRelevance)
    .with('transactions_by_charge', transactionsByCharge)
    .with('documents_by_charge', documentsByCharge)
    .with('businesses_by_charge', businessesByCharge)
    .with('tags_by_charge', tagsByCharge)
    .with('ledger_by_charge', ledgerByCharge)
    .with('securities_executions_by_charge', securitiesExecutionsByCharge)
    .with('enriched_charges', enrichedCharges);

  const listed = withMissingInfoCtes(enriched, f)
    .selectFrom('enriched_charges as ec')
    .selectAll('ec')
    .select([
      sql<string | null>`ABS(ec.event_amount)`.as('abs_event_amount'),
      sql<string | null>`COUNT(*) OVER ()`.as('total_count'),
    ])
    .$call(qb => rowFilters(f).reduce((q, predicate) => q.where(predicate), qb))
    .$call(qb => sortKeys(f).reduce((q, [key, direction]) => q.orderBy(key, direction), qb))
    .$call(qb => (f.limit == null ? qb : qb.limit(Number(f.limit))))
    .$call(qb => (f.offset == null ? qb : qb.offset(Number(f.offset))));

  if (!f.missingInfo) {
    return listed.select(sql<string[] | null>`NULL::TEXT[]`.as('missing_info'));
  }
  return listed
    .leftJoin('mi_facts as f', 'f.charge_id', 'ec.id')
    .leftJoinLateral(chargeProfile(f.dividendPaymentBusinessIds).as('mb'), join => join.onTrue())
    .leftJoin('businesses as b', join =>
      join.on(sql<boolean>`NOT mb.business_not_required`).onRef('b.id', '=', 'mb.main_business_id'),
    )
    .leftJoinLateral(missingReasons().as('mi'), join => join.onTrue())
    .select('mi.missing_info')
    .where(sql<boolean>`mi.missing_info && ${f.missingInfo}::TEXT[]`);
}

/* ------------------------------------------------------------------------------------------------
 * Free text
 * --------------------------------------------------------------------------------------------- */

type ChargeIds = { id: string | null };
type SearchDB = ChargesDB & { search_matches: ChargeIds; excluded_matches: ChargeIds };

/**
 * `search_matches` / `excluded_matches`, each only when its text is set. The cast types both as
 * present: `filteredCharges` reads each only under the same condition that adds it.
 */
function withTextSearch(qc: QueryCreator<ChargesDB>, f: ChargesFilters) {
  let root = qc as QueryCreator<SearchDB>;
  if (f.freeText) {
    const [text, numeric] = [f.freeText, f.freeTextNumeric];
    root = root.with('search_matches', q => chargesMentioning(q, text, numeric));
  }
  if (f.excludedFreeText) {
    const [text, numeric] = [f.excludedFreeText, f.excludedFreeTextNumeric];
    root = root.with('excluded_matches', q => chargesMentioning(q, text, numeric));
  }
  return root;
}

const containing = (text: string) => sql<string>`'%' || ${text} || '%'`;
const asText = (column: string) => sql<string>`${sql.ref(column)}::TEXT`;
const absAsText = (column: string) => sql<string>`ABS(${sql.ref(column)})::TEXT`;

/**
 * The charges whose description, transactions, documents or counterparties mention `text`, or whose
 * transaction or document amounts contain `amount` (the text with thousands separators stripped,
 * set only when it has a digit). Each branch is meant to hit a trigram index on its own.
 */
function chargesMentioning(qc: QueryCreator<ChargesDB>, text: string, amount: string | null) {
  const like = containing(text);
  const amountLike = amount == null ? null : containing(amount);

  const description = qc
    .selectFrom('charges')
    .select('id')
    .where('user_description', 'ilike', like)
    .$castTo<ChargeIds>();
  const others = [
    qc
      .selectFrom('transactions')
      .select('charge_id as id')
      .where(eb =>
        eb.or([eb('source_description', 'ilike', like), eb('source_reference', 'ilike', like)]),
      ),
    qc
      .selectFrom('documents')
      .select('charge_id as id')
      .where(eb =>
        eb.or([
          eb('description', 'ilike', like),
          eb('remarks', 'ilike', like),
          eb('serial_number', 'ilike', like),
        ]),
      ),
    ...(amountLike
      ? [
          qc
            .selectFrom('transactions')
            .select('charge_id as id')
            .where(eb =>
              eb.or([
                eb(asText('amount'), 'ilike', amountLike),
                eb(absAsText('amount'), 'ilike', amountLike),
              ]),
            ),
          qc
            .selectFrom('documents')
            .select('charge_id as id')
            .where(eb =>
              eb.or(
                ['total_amount', 'vat_amount'].flatMap(column => [
                  eb(asText(column), 'ilike', amountLike),
                  eb(absAsText(column), 'ilike', amountLike),
                ]),
              ),
            ),
        ]
      : []),
    qc
      .selectFrom('transactions as t')
      .innerJoin('financial_entities as fe', 'fe.id', 't.business_id')
      .select('t.charge_id as id')
      .where('fe.name', 'ilike', like),
    qc
      .selectFrom('documents as d')
      .innerJoin('financial_entities as fe', 'fe.id', 'd.creditor_id')
      .select('d.charge_id as id')
      .where('fe.name', 'ilike', like),
    qc
      .selectFrom('documents as d')
      .innerJoin('financial_entities as fe', 'fe.id', 'd.debtor_id')
      .select('d.charge_id as id')
      .where('fe.name', 'ilike', like),
  ];
  return others.reduce((all, branch) => all.union(branch), description);
}

/* ------------------------------------------------------------------------------------------------
 * The charges in scope, and what each one's rows add up to
 * --------------------------------------------------------------------------------------------- */

/** The source of truth for every CTE below: the charges in scope, before the row filters. */
function filteredCharges(qc: QueryCreator<SearchDB>, f: ChargesFilters) {
  return qc
    .selectFrom('charges as c')
    .$if(!!f.freeText, qb => qb.innerJoin('search_matches as sm', 'c.id', 'sm.id'))
    .selectAll('c')
    .$if(!!f.IDs, qb => qb.where('c.id', 'in', f.IDs as string[]))
    .$if(!!f.ownerIds, qb => qb.where('c.owner_id', 'in', f.ownerIds as string[]))
    .$if(!!f.excludedFreeText, qb =>
      qb.where(({ exists, not, selectFrom }) =>
        not(
          exists(
            selectFrom('excluded_matches as em')
              .select(sql`1`.as('one'))
              .whereRef('em.id', '=', 'c.id'),
          ),
        ),
      ),
    );
}

/** The schema plus `filtered_charges`, the charges in scope that every aggregate CTE joins. */
export type FilteredDB = ChargesDB & { filtered_charges: ChargeRow };

function yearsOfRelevance(qc: QueryCreator<FilteredDB>) {
  return qc
    .selectFrom('charge_spread as cs')
    .innerJoin('filtered_charges as fc', 'fc.id', 'cs.charge_id')
    .select([
      'cs.charge_id',
      sql<TimelessDateString[]>`array_agg(cs.year_of_relevance)`.as('years_of_relevance'),
    ])
    .groupBy('cs.charge_id');
}

const debitDate = sql`COALESCE(t.debit_date_override, t.debit_date)`;
const debitTimestamp = sql`COALESCE(t.debit_timestamp, t.debit_date)`;

export function transactionsByCharge(qc: QueryCreator<FilteredDB>) {
  return qc
    .selectFrom('transactions as t')
    .innerJoin('filtered_charges as fc', 'fc.id', 't.charge_id')
    .select([
      't.charge_id',
      sql<TimelessDateString>`min(t.event_date)`.as('min_event_date'),
      sql<TimelessDateString>`max(t.event_date)`.as('max_event_date'),
      sql<TimelessDateString | null>`min(${debitDate})`.as('min_debit_date'),
      sql<TimelessDateString | null>`max(${debitDate})`.as('max_debit_date'),
      sql<Date | null>`min(${debitTimestamp})`.as('min_debit_timestamp'),
      sql<Date | null>`max(${debitTimestamp})`.as('max_debit_timestamp'),
      sql<string>`COALESCE(sum(t.amount) FILTER (WHERE t.is_fee IS NOT TRUE), sum(t.amount))`.as(
        'fee_excluded_event_amount',
      ),
      sql<currency[]>`COALESCE(
        array_agg(DISTINCT t.currency) FILTER (WHERE t.is_fee IS NOT TRUE),
        array_agg(DISTINCT t.currency)
      )`.as('fee_excluded_currency_array'),
      sql<string>`sum(t.amount)`.as('event_amount'),
      sql<string>`count(*)`.as('transactions_count'),
      sql<boolean>`count(*) FILTER (WHERE t.business_id IS NULL OR ${debitDate} IS NULL) > 0`.as(
        'invalid_transactions',
      ),
      sql<boolean>`count(*) FILTER (WHERE t.business_id IS NULL) > 0`.as(
        'missing_counterparty_transactions',
      ),
      sql<currency[]>`array_agg(DISTINCT t.currency)`.as('currency_array'),
      sql<string[]>`array_agg(DISTINCT t.account_id)`.as('account_array'),
    ])
    .groupBy('t.charge_id');
}

const INVOICES = ['INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE'] as const;
const RECEIPTS = ['RECEIPT', 'INVOICE_RECEIPT'] as const;
const ACCOUNTANCY_DOCUMENTS = ['INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_INVOICE'] as const;

/** `d.type = ANY (ARRAY['INVOICE'::accounter_schema.document_type, ...])` */
function typeIn(types: readonly document_type[]) {
  const literals = types.map(type => sql`${sql.lit(type)}::accounter_schema.document_type`);
  return sql<boolean>`d.type = ANY (ARRAY[${sql.join(literals)}])`;
}
const isType = (type: document_type) =>
  sql<boolean>`d.type = ${sql.lit(type)}::accounter_schema.document_type`;
const settlesWithReceipt = sql<boolean>`businesses.can_settle_with_receipt = true`;

/** A document amount from the owner's side: as is when the owner is the creditor, else negated. */
const fromCreditor = (column: 'total_amount' | 'vat_amount') =>
  sql`d.${sql.ref(column)} * CASE WHEN d.creditor_id = fc.owner_id THEN 1 ELSE '-1'::integer END::double precision`;
/** A document amount negated when the owner is the debtor, else as is. */
const fromDebtor = (column: 'total_amount' | 'vat_amount') =>
  sql`d.${sql.ref(column)} * CASE WHEN d.debtor_id = fc.owner_id THEN '-1'::integer ELSE 1 END::double precision`;

const sumWhere = (amount: RawBuilder<unknown>, where: RawBuilder<boolean>) =>
  sql<number | null>`sum(${amount}) FILTER (WHERE ${where})`;
const countWhere = (where: RawBuilder<boolean>) => sql<string>`count(*) FILTER (WHERE ${where})`;

export function documentsByCharge(qc: QueryCreator<FilteredDB>) {
  const receiptsThatSettle = sql<boolean>`${settlesWithReceipt} AND ${typeIn(RECEIPTS)}`;
  const isMissingAField = sql<boolean>`(
    d.debtor_id IS NULL OR d.creditor_id IS NULL OR d.date IS NULL OR d.serial_number IS NULL
    OR d.vat_amount IS NULL OR d.total_amount IS NULL OR d.charge_id IS NULL OR d.currency_code IS NULL
  )`;
  return (
    qc
      .selectFrom('documents as d')
      .innerJoin('filtered_charges as fc', 'fc.id', 'd.charge_id')
      // The counterparty is whichever side of the document is not the owner. Written as an
      // equality so Postgres can use a hash/index join instead of a nested loop.
      .leftJoin('businesses', join =>
        join.on(
          sql<boolean>`businesses.id = CASE
            WHEN d.creditor_id = fc.owner_id THEN d.debtor_id
            WHEN d.debtor_id = fc.owner_id THEN d.creditor_id
          END`,
        ),
      )
      .leftJoin('documents_issued as doc_issued', 'd.id', 'doc_issued.id')
      .select([
        'd.charge_id',
        sql<TimelessDateString | null>`min(d.date) FILTER (WHERE ${typeIn(ACCOUNTANCY_DOCUMENTS)})`.as(
          'min_event_date',
        ),
        sql<TimelessDateString | null>`min(d.date)`.as('min_any_event_date'),
        sql<TimelessDateString | null>`max(d.date) FILTER (WHERE ${typeIn(ACCOUNTANCY_DOCUMENTS)})`.as(
          'max_event_date',
        ),
        sql<TimelessDateString | null>`max(d.date)`.as('max_any_event_date'),
        sumWhere(fromCreditor('total_amount'), receiptsThatSettle).as('receipt_event_amount'),
        sumWhere(fromCreditor('total_amount'), typeIn(INVOICES)).as('invoice_event_amount'),
        sumWhere(fromCreditor('vat_amount'), receiptsThatSettle).as('receipt_vat_amount'),
        sumWhere(fromCreditor('vat_amount'), typeIn(INVOICES)).as('invoice_vat_amount'),
        countWhere(typeIn(INVOICES)).as('invoices_count'),
        countWhere(typeIn(RECEIPTS)).as('receipts_count'),
        sql<string>`count(*)`.as('documents_count'),
        sql<boolean>`${countWhere(
          sql`(${typeIn(ACCOUNTANCY_DOCUMENTS)}) AND ${isMissingAField} OR ${isType('UNPROCESSED')}`,
        )} > 0`.as('invalid_documents'),
        sql<boolean>`${countWhere(
          sql`${typeIn(ACCOUNTANCY_DOCUMENTS)} AND (d.creditor_id IS NULL OR d.debtor_id IS NULL)`,
        )} > 0`.as('missing_counterparty_documents'),
        sql<currency[] | null>`array_agg(d.currency_code) FILTER (
          WHERE (${receiptsThatSettle}) OR ${typeIn(INVOICES)}
        )`.as('currency_array'),
        sumWhere(fromDebtor('total_amount'), typeIn(INVOICES)).as('js_invoice_event_amount'),
        sumWhere(fromDebtor('total_amount'), typeIn(RECEIPTS)).as('js_receipt_event_amount'),
        sumWhere(fromDebtor('total_amount'), isType('PROFORMA')).as('js_proforma_event_amount'),
        sumWhere(fromDebtor('vat_amount'), typeIn(INVOICES)).as('js_invoice_vat_amount'),
        sumWhere(fromDebtor('vat_amount'), typeIn(RECEIPTS)).as('js_receipt_vat_amount'),
        sql<currency[] | null>`array_agg(DISTINCT d.currency_code) FILTER (
          WHERE d.currency_code IS NOT NULL AND ${typeIn(ACCOUNTANCY_DOCUMENTS)}
        )`.as('js_accountancy_currency_array'),
        sql<currency[] | null>`array_agg(DISTINCT d.currency_code) FILTER (
          WHERE d.currency_code IS NOT NULL AND ${isType('PROFORMA')}
        )`.as('js_proforma_currency_array'),
        sql<boolean>`COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false)`.as('open_docs_flag'),
      ])
      .groupBy('d.charge_id')
  );
}

/**
 * Every business a charge touches, through its transactions, documents, ledger records and (unless
 * left out) misc expenses; `is_fee` marks the ones that can't be its main counterparty.
 */
function chargeBusinesses(qc: QueryCreator<FilteredDB>, miscExpenses: boolean) {
  const ledgerSide = (
    column: 'credit_entity1' | 'credit_entity2' | 'debit_entity1' | 'debit_entity2',
  ) =>
    qc
      .selectFrom('ledger_records as lr')
      .innerJoin('filtered_charges as fc', 'fc.id', 'lr.charge_id')
      .select([
        'lr.charge_id',
        sql.ref<string>(`lr.${column}`).as('business_id'),
        sql<boolean>`true`.as('is_fee'),
      ])
      .where(`lr.${column}`, 'is not', null);
  const documentSide = (column: 'creditor_id' | 'debtor_id') =>
    qc
      .selectFrom('documents as d')
      .innerJoin('filtered_charges as fc', 'fc.id', 'd.charge_id')
      .select([
        'd.charge_id',
        sql.ref<string>(`d.${column}`).as('business_id'),
        sql<boolean>`false`.as('is_fee'),
      ])
      .where(`d.${column}`, 'is not', null)
      // The join to filtered_charges leaves no document without a charge.
      .$narrowType<{ charge_id: string }>();
  const miscExpenseSide = (column: 'creditor_id' | 'debtor_id') =>
    qc
      .selectFrom('misc_expenses as me')
      .innerJoin('filtered_charges as fc', 'fc.id', 'me.charge_id')
      .select([
        'me.charge_id',
        sql.ref<string>(`me.${column}`).as('business_id'),
        sql<boolean>`true`.as('is_fee'),
      ])
      .where(`me.${column}`, 'is not', null);

  return qc
    .selectFrom('transactions as t')
    .innerJoin('filtered_charges as fc', 'fc.id', 't.charge_id')
    .select(['t.charge_id', sql<string>`t.business_id`.as('business_id'), 't.is_fee'])
    .where('t.business_id', 'is not', null)
    .union(documentSide('creditor_id'))
    .union(documentSide('debtor_id'))
    .union(ledgerSide('credit_entity1'))
    .union(ledgerSide('credit_entity2'))
    .union(ledgerSide('debit_entity1'))
    .union(ledgerSide('debit_entity2'))
    .$if(miscExpenses, qb =>
      qb.union(miscExpenseSide('creditor_id')).union(miscExpenseSide('debtor_id')),
    );
}

export function businessesByCharge(qc: QueryCreator<FilteredDB>, { miscExpenses = true } = {}) {
  const perCharge = qc
    .selectFrom(chargeBusinesses(qc, miscExpenses).as('b'))
    .select([
      'b.charge_id',
      sql<string[]>`array_agg(DISTINCT b.business_id)`.as('business_array'),
      sql<string[]>`array_remove(
        array_agg(DISTINCT CASE WHEN b.is_fee THEN NULL::uuid ELSE b.business_id END),
        NULL::uuid
      )`.as('filtered_business_array'),
    ])
    .groupBy('b.charge_id');
  // The owner is never its own counterparty.
  return qc
    .selectFrom(perCharge.as('base'))
    .innerJoin('filtered_charges as fc', 'fc.id', 'base.charge_id')
    .select([
      'base.charge_id',
      sql<string[]>`array_remove(base.business_array, fc.owner_id)`.as('business_array'),
      sql<string[]>`array_remove(base.filtered_business_array, fc.owner_id)`.as(
        'filtered_business_array',
      ),
    ]);
}

export function tagsByCharge(qc: QueryCreator<FilteredDB>) {
  return qc
    .selectFrom('charge_tags as ct')
    .innerJoin('filtered_charges as fc', 'fc.id', 'ct.charge_id')
    .select(['ct.charge_id', sql<string[]>`array_agg(ct.tag_id)`.as('tags_array')])
    .groupBy('ct.charge_id');
}

export function ledgerByCharge(qc: QueryCreator<FilteredDB>) {
  const recordEntities = qc
    .selectFrom('ledger_records as lr')
    .innerJoin('filtered_charges as fc', 'fc.id', 'lr.charge_id')
    .select([
      'lr.charge_id',
      'lr.id',
      'lr.value_date',
      'lr.invoice_date',
      sql<
        string | null
      >`unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2])`.as(
        'financial_entity',
      ),
    ]);
  return qc
    .selectFrom(recordEntities.as('x'))
    .select([
      sql<string>`count(DISTINCT x.id)`.as('ledger_count'),
      sql<string[]>`array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid)`.as(
        'ledger_financial_entities',
      ),
      sql<TimelessDateString>`min(x.value_date)`.as('min_value_date'),
      sql<TimelessDateString>`max(x.value_date)`.as('max_value_date'),
      sql<TimelessDateString>`min(x.invoice_date)`.as('min_invoice_date'),
      sql<TimelessDateString>`max(x.invoice_date)`.as('max_invoice_date'),
      'x.charge_id',
    ])
    .groupBy('x.charge_id');
}

/** Securities executions a charge books directly carry its only dates until it has a ledger. */
function securitiesExecutionsByCharge(qc: QueryCreator<FilteredDB>) {
  return qc
    .selectFrom('charges_securities_executions as cse')
    .innerJoin('filtered_charges as fc', 'fc.id', 'cse.charge_id')
    .innerJoin('poalim_securities_transactions as pst', 'pst.id', 'cse.execution_id')
    .select([
      'cse.charge_id',
      sql<TimelessDateString>`min(COALESCE(pst.value_date, pst.trade_date))`.as('min_date'),
      sql<TimelessDateString>`max(COALESCE(pst.value_date, pst.trade_date))`.as('max_date'),
    ])
    .groupBy('cse.charge_id');
}

type AggregatesDB = FilteredDB & {
  transactions_by_charge: Row<typeof transactionsByCharge>;
  documents_by_charge: Row<typeof documentsByCharge>;
  businesses_by_charge: Row<typeof businessesByCharge>;
  tags_by_charge: Row<typeof tagsByCharge>;
  ledger_by_charge: Row<typeof ledgerByCharge>;
  securities_executions_by_charge: Row<typeof securitiesExecutionsByCharge>;
  years_of_relevance: Row<typeof yearsOfRelevance>;
};
/** The row type of the query a builder function returns. */
type Row<F extends (...args: never[]) => Compilable<unknown>> = InferResult<ReturnType<F>>[number];

/** One row per charge in scope, with everything the list shows and filters on. */
function enrichedCharges(qc: QueryCreator<AggregatesDB>) {
  // A single currency, or none when there are several (or no rows).
  const onlyCurrency = (array: string) =>
    sql<currency | null>`CASE
      WHEN array_length(${sql.raw(array)}, 1) = 1 THEN ${sql.raw(array)}[1]
      ELSE NULL::accounter_schema.currency
    END`;
  return (
    qc
      .selectFrom('filtered_charges as c')
      .leftJoin('transactions_by_charge as tbc', 'tbc.charge_id', 'c.id')
      .leftJoin('documents_by_charge as dbc', 'dbc.charge_id', 'c.id')
      .leftJoin('businesses_by_charge as bbc', 'bbc.charge_id', 'c.id')
      // The main counterparty, when the charge has exactly one.
      .leftJoin('businesses as b', join =>
        join
          .on(sql<boolean>`b.id = bbc.filtered_business_array[1]`)
          .on(sql<boolean>`array_length(bbc.filtered_business_array, 1) = 1`),
      )
      .leftJoin('business_tax_category_match as tcm', join =>
        join.onRef('tcm.business_id', '=', 'b.id').onRef('tcm.owner_id', '=', 'c.owner_id'),
      )
      .leftJoin('tags_by_charge as tgc', 'tgc.charge_id', 'c.id')
      .leftJoin('business_trip_charges as btc', 'btc.charge_id', 'c.id')
      .leftJoin('ledger_by_charge as lbc', 'lbc.charge_id', 'c.id')
      .leftJoin('securities_executions_by_charge as sebc', 'sebc.charge_id', 'c.id')
      .leftJoin('years_of_relevance as y', 'y.charge_id', 'c.id')
      .leftJoin(
        qc.selectFrom('depreciation').select('charge_id').distinct().as('d'),
        'd.charge_id',
        'c.id',
      )
      .select(eb => [
        'c.id',
        'c.owner_id',
        'c.is_property',
        'c.accountant_status',
        'c.user_description',
        'c.created_at',
        'c.updated_at',
        eb.fn.coalesce('c.tax_category_id', 'tcm.tax_category_id').as('tax_category_id'),
        sql<string | null>`COALESCE(
          CASE
            WHEN dbc.invoices_count > 0 THEN dbc.js_invoice_event_amount
            WHEN dbc.receipts_count > 0 THEN dbc.js_receipt_event_amount
            ELSE dbc.js_proforma_event_amount
          END::numeric,
          tbc.event_amount
        )`.as('event_amount'),
        'tbc.min_event_date as transactions_min_event_date',
        'tbc.max_event_date as transactions_max_event_date',
        'tbc.min_debit_date as transactions_min_debit_date',
        'tbc.max_debit_date as transactions_max_debit_date',
        'tbc.min_debit_timestamp as transactions_min_debit_timestamp',
        'tbc.max_debit_timestamp as transactions_max_debit_timestamp',
        'tbc.fee_excluded_event_amount as transactions_fee_excluded_amount',
        'tbc.account_array',
        // Enum arrays go out as TEXT[]: node-postgres has no array parser for the custom currency
        // OID, so a currency[] would arrive as the raw literal '{USD}'.
        sql<string[] | null>`tbc.fee_excluded_currency_array::TEXT[]`.as(
          'transactions_fee_excluded_currencies',
        ),
        'tbc.event_amount as transactions_event_amount',
        onlyCurrency('tbc.currency_array').as('transactions_currency'),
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
        sql<string[] | null>`dbc.js_accountancy_currency_array::TEXT[]`.as(
          'documents_accountancy_currencies',
        ),
        sql<string[] | null>`dbc.js_proforma_currency_array::TEXT[]`.as(
          'documents_proforma_currencies',
        ),
        onlyCurrency('dbc.currency_array').as('documents_currency'),
        'dbc.invoices_count',
        'dbc.receipts_count',
        'dbc.documents_count',
        'dbc.invalid_documents',
        'dbc.open_docs_flag',
        'bbc.business_array',
        'bbc.filtered_business_array as main_business_array',
        // pgtyped typed this non-null although it is null for most charges; kept as callers read it.
        sql<string>`b.id`.as('business_id'),
        sql<boolean | null>`COALESCE(b.can_settle_with_receipt, false)`.as(
          'can_settle_with_receipt',
        ),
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
        sql<boolean | null>`COALESCE(b.no_invoices_required, false)`.as('no_invoices_required'),
        'c.documents_optional_flag',
      ])
  );
}

/* ------------------------------------------------------------------------------------------------
 * Filters, sort
 * --------------------------------------------------------------------------------------------- */

type EnrichedDB = AggregatesDB & { enriched_charges: Row<typeof enrichedCharges> };

const firstDate = sql`COALESCE(ec.documents_min_date, ec.transactions_min_event_date, ec.securities_executions_min_date)`;
const lastDate = sql`COALESCE(ec.documents_max_date, ec.transactions_max_event_date, ec.securities_executions_max_date)`;
const latestOfAnyDate = sql`GREATEST(
  ec.documents_max_date, ec.transactions_max_event_date, ec.transactions_max_debit_date,
  ec.ledger_max_invoice_date, ec.ledger_max_value_date, ec.securities_executions_max_date
)`;
const earliestOfAnyDate = sql`LEAST(
  ec.documents_min_date, ec.transactions_min_event_date, ec.transactions_min_debit_date,
  ec.ledger_min_invoice_date, ec.ledger_min_value_date, ec.securities_executions_min_date
)`;
const overlaps = (column: string, values: string[]) =>
  sql<boolean>`${sql.ref(column)} && ${values}::uuid[]`;
/** NULL-safe "has none of": a charge with no such rows at all is kept. */
const overlapsNone = (column: string, values: string[]) =>
  sql<boolean>`NOT COALESCE(${overlaps(column, values)}, FALSE)`;
const isNoneOrZero = (column: string) => sql<boolean>`COALESCE(${sql.ref(column)}, 0) = 0`;

/** One predicate per filter that is set, ANDed together over the enriched rows. */
function rowFilters(f: ChargesFilters): RawBuilder<boolean>[] {
  const predicates = [
    f.businessIds && overlaps('ec.business_array', f.businessIds),
    f.excludedBusinessIds && overlapsNone('ec.business_array', f.excludedBusinessIds),
    f.fromDate != null && sql`${firstDate} >= ${f.fromDate}::DATE`,
    f.fromAnyDate != null && sql`${latestOfAnyDate} >= ${f.fromAnyDate}::DATE`,
    f.toDate != null && sql`${lastDate} <= ${f.toDate}::DATE`,
    f.toAnyDate != null && sql`${earliestOfAnyDate} <= ${f.toAnyDate}::DATE`,
    f.chargeType !== 'ALL' && chargeKind(f.chargeType),
    f.type != null && sql`ec.type = ${f.type}`,
    f.withoutInvoice && isNoneOrZero('ec.invoices_count'),
    f.withoutReceipt &&
      sql`${isNoneOrZero('ec.receipts_count')} AND (ec.no_invoices_required IS FALSE)`,
    f.withoutDocuments && isNoneOrZero('ec.documents_count'),
    f.withoutTransactions && isNoneOrZero('ec.transactions_count'),
    f.withOpenDocuments && sql`ec.open_docs_flag IS TRUE`,
    f.withoutLedger && isNoneOrZero('ec.ledger_count'),
    f.accountantStatuses &&
      sql`ec.accountant_status = ANY (${f.accountantStatuses}::accounter_schema.accountant_status[])`,
    f.tags && overlaps('ec.tags', f.tags),
    f.excludedTags && overlapsNone('ec.tags', f.excludedTags),
    f.withoutTags && sql`COALESCE(array_length(ec.tags, 1), 0) = 0`,
    f.businessTripIds && sql`ec.business_trip_id = ANY (${f.businessTripIds}::uuid[])`,
    f.accountIds && overlaps('ec.account_array', f.accountIds),
    f.excludedAccountIds && overlapsNone('ec.account_array', f.excludedAccountIds),
    f.withMissingCounterparty &&
      sql`(COALESCE(ec.missing_counterparty_transactions, false) = true
        OR COALESCE(ec.missing_counterparty_documents, false) = true)`,
  ];
  return predicates.filter(predicate => !!predicate) as RawBuilder<boolean>[];
}

/** Income or expense by the transactions total; any other kind than ALL matches nothing. */
function chargeKind(kind: string) {
  switch (kind) {
    case 'INCOME':
      return sql<boolean>`ec.transactions_event_amount > 0`;
    case 'EXPENSE':
      return sql<boolean>`ec.transactions_event_amount <= 0`;
    default:
      return sql<boolean>`FALSE`;
  }
}

const SORT_KEYS: Record<string, RawBuilder<unknown>> = {
  event_date: sql`(
    COALESCE(ec.transactions_min_debit_date, ec.transactions_min_event_date, ec.documents_min_date,
             ec.ledger_min_value_date, ec.ledger_min_invoice_date, ec.securities_executions_min_date),
    COALESCE(ec.documents_min_date, ec.transactions_min_event_date),
    ec.id
  )`,
  event_amount: sql`(ec.event_amount, ec.id)`,
  abs_event_amount: sql`ABS(cast(ec.event_amount as DECIMAL))`,
};

/**
 * The sort the list asked for, then the charge id, so equal keys keep a stable order. Only an
 * explicit `true` or `false` sorts; an `asc` passed as `undefined` leaves the id order.
 */
function sortKeys(f: ChargesFilters): [RawBuilder<unknown>, 'asc' | 'desc'][] {
  const direction = f.asc === true ? 'asc' : f.asc === false ? 'desc' : null;
  const key = direction && f.sortColumn ? SORT_KEYS[f.sortColumn] : undefined;
  const id: [RawBuilder<unknown>, 'asc'] = [sql`ec.id`, 'asc'];
  return key && direction ? [[key, direction], id] : [id];
}

/* ------------------------------------------------------------------------------------------------
 * Missing info
 *
 * What validateCharge (helpers/validate.helper.ts) reports a charge as missing, worked out in SQL so
 * the list can filter by it. Same reasons, same order, and each step names the TypeScript it
 * mirrors. Two deliberate differences: it uses the admin context of the owner of each charge (the
 * TypeScript uses that of the request), and an invoice whose exchange rate is missing counts as
 * missing its allocation number (the TypeScript throws). Added only when the filter asks for it.
 * --------------------------------------------------------------------------------------------- */

/** getAllSecurityBusinessIds */
function securityBusinesses(qc: QueryCreator<EnrichedDB>) {
  return qc.selectFrom('businesses_securities as bs').select('bs.id');
}

/**
 * linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
 * securities of those it does when it is a securities charge (by Poalim key, else by ISIN).
 */
function linkedExecutions(qc: QueryCreator<EnrichedDB>) {
  return qc
    .selectFrom('charges_securities_executions as cse')
    .innerJoin('filtered_charges as fc', 'fc.id', 'cse.charge_id')
    .leftJoin('poalim_securities_transactions as pst', join =>
      join
        .onRef('pst.id', '=', 'cse.execution_id')
        .onRef('pst.owner_id', '=', 'fc.owner_id')
        .on('fc.type', '=', sql.lit('FOREIGN_SECURITIES')),
    )
    .leftJoin('security_identifiers as by_key', join =>
      join
        .onRef('by_key.owner_id', '=', 'fc.owner_id')
        .on('by_key.identifier_type', '=', sql.lit('POALIM_SECURITY_KEY'))
        .onRef('by_key.identifier_value', '=', 'pst.security'),
    )
    .leftJoin('security_identifiers as by_isin', join =>
      join
        .on('by_key.business_id', 'is', null)
        .onRef('by_isin.owner_id', '=', 'fc.owner_id')
        .on('by_isin.identifier_type', '=', sql.lit('ISIN'))
        .on(sql<boolean>`by_isin.identifier_value = NULLIF(pst.isin, '')`),
    )
    .select([
      'cse.charge_id',
      sql<string[]>`array_remove(
        array_agg(DISTINCT COALESCE(by_key.business_id, by_isin.business_id)),
        NULL
      )`.as('linked_business_ids'),
    ])
    .groupBy('cse.charge_id');
}

/** pruneOffsettingSecurityCandidates: the securities whose trades net to zero in every currency */
function offsettingSecurities(
  qc: QueryCreator<EnrichedDB & { mi_security_businesses: { id: string } }>,
) {
  const nets = qc
    .selectFrom('transactions as t')
    .innerJoin('filtered_charges as fc', 'fc.id', 't.charge_id')
    .innerJoin('mi_security_businesses as sb', 'sb.id', 't.business_id')
    .select([
      't.charge_id',
      't.business_id',
      sql<string>`round(sum(t.amount)::NUMERIC, 2)`.as('net'),
    ])
    .where('t.is_fee', 'is not', true)
    .groupBy(['t.charge_id', 't.business_id', 't.currency']);
  const offsetting = qc
    .selectFrom(nets.as('nets'))
    .select(['nets.charge_id', 'nets.business_id'])
    .groupBy(['nets.charge_id', 'nets.business_id'])
    .having(sql<boolean>`bool_and(nets.net = 0)`);
  return qc
    .selectFrom(offsetting.as('offsetting'))
    .select([
      'offsetting.charge_id',
      sql<string[]>`array_agg(offsetting.business_id)`.as('business_ids'),
    ])
    .groupBy('offsetting.charge_id');
}

/** basicDocumentValidation, and validateDocumentAllocation for the invoices it asks one of */
function documentProblems(qc: QueryCreator<EnrichedDB>) {
  const isValid = sql<boolean>`CASE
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
  END`;
  // The amount before VAT in the local currency of the owner, at the latest rate on or before the
  // date of the document, against the bar for its year.
  const latestRate = qc
    .selectFrom('exchange_rates as er')
    .selectAll('er')
    .where(sql<boolean>`er.exchange_date <= d.date`)
    .orderBy('er.exchange_date', 'desc')
    .limit(1);
  const belowAllocationBar = qc
    .selectFrom(sql`(SELECT 1)`.as('one'))
    .leftJoinLateral(latestRate.as('er'), join =>
      join.on(sql<boolean>`d.currency_code <> uc.default_local_currency`),
    )
    .select(
      sql<boolean>`(abs(d.total_amount) - abs(d.vat_amount)) * CASE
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
        END`.as('below'),
    );
  const missesAllocationNumber = sql<boolean>`d.type IN ('INVOICE', 'INVOICE_RECEIPT')
    AND COALESCE(d.vat_amount, 0) <> 0
    AND (
      d.date IS NULL
      OR COALESCE(d.total_amount, 0) = 0
      OR d.currency_code IS NULL
      OR (
        COALESCE(d.allocation_number, '') = ''
        AND d.date >= '2025-01-01'
        AND NOT COALESCE((${belowAllocationBar}), FALSE)
      )
    )`;
  return qc
    .selectFrom('documents as d')
    .innerJoin('filtered_charges as fc', 'fc.id', 'd.charge_id')
    .innerJoin('user_context as uc', 'uc.owner_id', 'fc.owner_id')
    .select([
      'd.charge_id',
      sql<boolean>`bool_or(NOT ${isValid})`.as('has_invalid'),
      sql<boolean>`bool_or(${missesAllocationNumber})`.as('missing_allocation_number'),
    ])
    .groupBy('d.charge_id');
}

type ExecutionsDB = EnrichedDB & {
  mi_executions: Row<typeof linkedExecutions>;
  mi_offsetting: Row<typeof offsettingSecurities>;
  mi_documents: Row<typeof documentProblems>;
};

/** One row per charge, so the list joins the lot once. */
function missingInfoFacts(qc: QueryCreator<ExecutionsDB>) {
  return qc
    .selectFrom('filtered_charges as fc')
    .innerJoin('user_context as uc', 'uc.owner_id', 'fc.owner_id')
    .leftJoin('mi_executions as mx', 'mx.charge_id', 'fc.id')
    .leftJoin('mi_offsetting as mo', 'mo.charge_id', 'fc.id')
    .leftJoin('mi_documents as md', 'md.charge_id', 'fc.id')
    .select([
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
      sql<boolean>`mx.charge_id IS NOT NULL`.as('has_executions'),
      sql<string[]>`COALESCE(mx.linked_business_ids, '{}'::UUID[])`.as('linked_business_ids'),
      sql<string[]>`COALESCE(mo.business_ids, '{}'::UUID[])`.as('offsetting_business_ids'),
      'md.has_invalid as has_invalid_documents',
      'md.missing_allocation_number',
    ]);
}

function addMissingInfoCtes(qc: QueryCreator<EnrichedDB>) {
  return qc
    .with('mi_security_businesses', securityBusinesses)
    .with('mi_executions', linkedExecutions)
    .with('mi_offsetting', offsettingSecurities)
    .with('mi_documents', documentProblems)
    .with('mi_facts', missingInfoFacts);
}
type MissingInfoDB =
  ReturnType<typeof addMissingInfoCtes> extends QueryCreator<infer DB> ? DB : never;

/** The cast types the mi_* CTEs as present: only the missing-info joins read them, under the same test. */
function withMissingInfoCtes(qc: QueryCreator<EnrichedDB>, f: ChargesFilters) {
  return f.missingInfo ? addMissingInfoCtes(qc) : (qc as QueryCreator<MissingInfoDB>);
}

/*
 * The steps below are per-charge expressions over the CTEs above, each ending in OFFSET 0 so
 * Postgres computes it once: without it the planner copies a step into every expression that reads
 * it.
 */

/** getChargeBusinesses: the candidates for main counterparty */
const candidates = () =>
  chargesDb
    .selectNoFrom([
      sql<string[]>`COALESCE(ec.main_business_array, '{}'::UUID[])`.as('sql_main'),
      sql<string[]>`COALESCE(ec.main_business_array, '{}'::UUID[]) || ARRAY(
        SELECT unnest(f.linked_business_ids)
        EXCEPT
        SELECT unnest(COALESCE(ec.main_business_array, '{}'::UUID[]))
      )`.as('candidates'),
      sql<string[]>`COALESCE(ec.business_array, '{}'::UUID[]) || f.linked_business_ids`.as(
        'all_business_ids',
      ),
      sql<
        string[]
      >`(SELECT COALESCE(array_agg(sb.id), '{}'::UUID[]) FROM mi_security_businesses sb)`.as(
        'security_ids',
      ),
    ])
    .offset(0);

/** pruneOffsettingSecurityCandidates: when a security carries exposure, the offsetting ones give way */
const narrowed = () =>
  chargesDb
    .selectFrom(
      chargesDb
        .selectNoFrom(
          sql<string[]>`ARRAY(
            SELECT u FROM unnest(cand.candidates) u
            WHERE NOT u = ANY (f.offsetting_business_ids)
          )`.as('kept'),
        )
        .offset(0)
        .as('k'),
    )
    .select(
      sql<string[]>`CASE WHEN cardinality(cand.candidates) > 1 AND kept && cand.security_ids
        THEN kept ELSE cand.candidates
      END`.as('main_ids'),
    )
    .offset(0);

const mainBusiness = () =>
  chargesDb
    .selectNoFrom([
      sql<string | null>`CASE
        WHEN cardinality(cand.candidates) > cardinality(cand.sql_main)
          THEN CASE WHEN cardinality(narrowed.main_ids) = 1 THEN narrowed.main_ids[1] END
        ELSE COALESCE(
          ec.business_id,
          CASE WHEN cardinality(cand.sql_main) > 1 AND cardinality(narrowed.main_ids) = 1
            THEN narrowed.main_ids[1]
          END
        )
      END`.as('main_business_id'),
      sql<boolean>`cardinality(narrowed.main_ids) > 1
        AND narrowed.main_ids <@ cand.security_ids`.as('spans_several_securities'),
    ])
    .offset(0);

/** getChargeType / deriveChargeType */
const chargeType = (dividendPaymentBusinessIds: string[]) =>
  chargesDb
    .selectNoFrom([
      sql<charge_type>`COALESCE(ec.type, CASE
        WHEN ec.business_trip_id IS NOT NULL THEN 'BUSINESS_TRIP'
        WHEN f.bank_deposit_business_id IS NOT NULL
          AND (biz.main_business_id = f.bank_deposit_business_id
               OR f.bank_deposit_business_id = ANY (cand.all_business_ids)) THEN 'BANK_DEPOSIT'
        WHEN biz.main_business_id = ANY (cand.security_ids)
          OR cand.all_business_ids && cand.security_ids
          OR lower(f.securities_context ->> 'foreignSecuritiesBusinessId')
            = ANY ((cand.all_business_ids || biz.main_business_id)::TEXT[])
          THEN 'FOREIGN_SECURITIES'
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
      END::accounter_schema.charge_type)`.as('charge_type'),
      sql<boolean>`COALESCE(ec.tax_category_id = f.general_fee_tax_category_id, FALSE)`.as(
        'is_general_fees',
      ),
    ])
    .offset(0);

const requirements = () =>
  chargesDb
    .selectNoFrom([
      sql<boolean>`ct.charge_type = 'FOREIGN_SECURITIES' AND f.has_executions`.as(
        'books_security_executions',
      ),
      sql<boolean>`ct.charge_type = 'FOREIGN_SECURITIES' AND biz.spans_several_securities`.as(
        'is_multi_security',
      ),
      sql<boolean>`ct.charge_type IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ct.is_general_fees`.as(
        'business_not_required',
      ),
    ])
    .offset(0);

/** The main counterparty, the charge type and what that type requires, per charge. */
const chargeProfile = (dividendPaymentBusinessIds: string[]) =>
  chargesDb
    .selectFrom(candidates().as('cand'))
    .crossJoinLateral(narrowed().as('narrowed'))
    .crossJoinLateral(mainBusiness().as('biz'))
    .crossJoinLateral(chargeType(dividendPaymentBusinessIds).as('ct'))
    .crossJoinLateral(requirements().as('req'))
    .select([
      'biz.main_business_id',
      'ct.charge_type',
      'ct.is_general_fees',
      'req.books_security_executions',
      'req.is_multi_security',
      'req.business_not_required',
    ]);

/** String.prototype.trim: whitespace and line terminators */
const TRIMMED_CHARACTERS = sql`(SELECT string_agg(chr(code), '') FROM unnest(
  ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279]
  || ARRAY(SELECT generate_series(8192, 8202))
) code)`;

/** What the charge is missing: each check validateCharge makes, TRUE when the charge passes it. */
const missingReasons = () => {
  const shouldHaveDocuments = chargesDb
    .selectNoFrom(
      sql<boolean>`mb.charge_type NOT IN (
          'PAYROLL', 'INTERNAL', 'DIVIDEND', 'CONVERSION', 'VAT', 'CREDITCARD_BANK', 'FINANCIAL',
          'BUSINESS_TRIP', 'BANK_DEPOSIT', 'FOREIGN_SECURITIES'
        )
        AND NOT mb.is_general_fees
        AND b.no_invoices_required IS NOT TRUE
        AND ec.documents_optional_flag IS NOT TRUE`.as('should_have_documents'),
    )
    .offset(0);
  const checks = chargesDb
    .selectNoFrom([
      sql<boolean>`mb.business_not_required
        OR b.id IS NOT NULL
        OR (mb.books_security_executions AND mb.main_business_id IS NULL)
        OR mb.is_multi_security`.as('business_is_fine'),
      sql<boolean>`NOT sd.should_have_documents
        OR (
          f.has_invalid_documents IS NOT TRUE
          AND (
            COALESCE(ec.invoices_count, 0) > 0
            OR (b.can_settle_with_receipt IS TRUE AND COALESCE(ec.receipts_count, 0) > 0)
          )
          AND f.missing_allocation_number IS NOT TRUE
        )`.as('documents_are_fine'),
      sql<boolean>`mb.charge_type = 'FINANCIAL'
        OR (
          (COALESCE(ec.transactions_count, 0) >= 1 OR mb.books_security_executions)
          AND ec.invalid_transactions IS NOT TRUE
        )`.as('transactions_are_fine'),
      sql<boolean>`length(btrim(COALESCE(ec.user_description, ''), ${TRIMMED_CHARACTERS})) > 0`.as(
        'description_is_fine',
      ),
      sql<boolean>`NOT sd.should_have_documents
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
        )`.as('vat_is_fine'),
      sql<boolean>`mb.charge_type IN ('PAYROLL', 'INTERNAL', 'FOREIGN_SECURITIES')
        OR ec.tax_category_id IS NOT NULL`.as('tax_category_is_fine'),
    ])
    .offset(0);
  return chargesDb
    .selectFrom(shouldHaveDocuments.as('sd'))
    .crossJoinLateral(checks.as('r'))
    .select(
      sql<string[]>`array_remove(ARRAY[
        CASE WHEN NOT r.business_is_fine THEN 'COUNTERPARTY' END,
        CASE WHEN NOT r.documents_are_fine THEN 'DOCUMENTS' END,
        CASE WHEN NOT r.transactions_are_fine THEN 'TRANSACTIONS' END,
        CASE WHEN NOT r.description_is_fine THEN 'DESCRIPTION' END,
        CASE WHEN COALESCE(array_length(ec.tags, 1), 0) = 0 THEN 'TAGS' END,
        CASE WHEN NOT r.vat_is_fine THEN 'VAT' END,
        CASE WHEN NOT r.tax_category_is_fine THEN 'TAX_CATEGORY' END
      ]::TEXT[], NULL)`.as('missing_info'),
    )
    .where(sql<boolean>`f.charge_id IS NOT NULL`);
};

export type ChargesByFiltersRow = Row<typeof chargesByFiltersQuery>;
