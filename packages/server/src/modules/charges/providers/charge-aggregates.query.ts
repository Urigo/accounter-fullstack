/**
 * Per-charge aggregates over a set of charges (a CTE of charge rows), one CTE each: what the
 * transactions, documents, counterparties, tags, ledger and securities executions of each charge
 * add up to. `getChargesByFilters` and `getSimilarCharges` both build on them.
 */
import { and, eq, getColumns, isNotNull, sql, type SQL } from 'drizzle-orm';
import { alias, union, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { qb } from '../../../shared/drizzle/run-query.js';
import {
  businesses,
  charges,
  chargeSpread,
  chargesSecuritiesExecutions,
  chargeTags,
  documents,
  documentsIssued,
  ledgerRecords,
  miscExpenses,
  poalimSecuritiesTransactions,
  transactions,
} from '../../../shared/drizzle/schema.js';
import { coalesce, enumArray, filtered } from '../../../shared/drizzle/sql-helpers.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { currency } from '../types.js';

/** `SELECT charges.* FROM charges`, to narrow down into a charge set. */
export const selectChargeRows = () => qb.select(getColumns(charges)).from(charges).$dynamic();

/** A set of charge rows the aggregates are computed for, as a CTE. */
export function chargeSet<TName extends string>(
  name: TName,
  rows: ReturnType<typeof selectChargeRows>,
) {
  return qb.$with(name).as(rows);
}
export type ChargeSet = ReturnType<typeof chargeSet<'filtered_charges' | 'owner_charges'>>;

const t = transactions;
const d = documents;
const lr = ledgerRecords;

const debitDate = coalesce<TimelessDateString>(t.debit_date_override, t.debit_date);
const isNotFee = sql`${t.is_fee} IS NOT TRUE`;
const count = sql<string | null>`count(*)`;
const anyOf = (condition: SQL) => sql<boolean | null>`${filtered(count, condition)} > 0`;

export function transactionsByCharge(fc: ChargeSet) {
  return qb.$with('transactions_by_charge').as(
    qb
      .select({
        charge_id: t.charge_id,
        min_event_date: sql<TimelessDateString | null>`min(${t.event_date})`.as('min_event_date'),
        max_event_date: sql<TimelessDateString | null>`max(${t.event_date})`.as('max_event_date'),
        min_debit_date: sql<TimelessDateString | null>`min(${debitDate})`.as('min_debit_date'),
        max_debit_date: sql<TimelessDateString | null>`max(${debitDate})`.as('max_debit_date'),
        min_debit_timestamp:
          sql<Date | null>`min(COALESCE(${t.debit_timestamp}, ${t.debit_date}))`.as(
            'min_debit_timestamp',
          ),
        max_debit_timestamp:
          sql<Date | null>`max(COALESCE(${t.debit_timestamp}, ${t.debit_date}))`.as(
            'max_debit_timestamp',
          ),
        fee_excluded_event_amount: coalesce<string | null>(
          filtered(sql`sum(${t.amount})`, isNotFee),
          sql`sum(${t.amount})`,
        ).as('fee_excluded_event_amount'),
        fee_excluded_currency_array: coalesce<currency[] | null>(
          filtered(sql`array_agg(DISTINCT ${t.currency})`, isNotFee),
          sql`array_agg(DISTINCT ${t.currency})`,
        ).as('fee_excluded_currency_array'),
        event_amount: sql<string | null>`sum(${t.amount})`.as('event_amount'),
        transactions_count: count.as('transactions_count'),
        invalid_transactions: anyOf(sql`${t.business_id} IS NULL OR ${debitDate} IS NULL`).as(
          'invalid_transactions',
        ),
        missing_counterparty_transactions: anyOf(sql`${t.business_id} IS NULL`).as(
          'missing_counterparty_transactions',
        ),
        currency_array: sql<currency[] | null>`array_agg(DISTINCT ${t.currency})`.as(
          'currency_array',
        ),
        account_array: sql<string[] | null>`array_agg(DISTINCT ${t.account_id})`.as(
          'account_array',
        ),
      })
      .from(t)
      .innerJoin(fc, eq(fc.id, t.charge_id))
      .groupBy(t.charge_id),
  );
}

const ACCOUNTING_TYPES = ['INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_INVOICE'] as const;
const INVOICE_TYPES = ['INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE'] as const;
const RECEIPT_TYPES = ['RECEIPT', 'INVOICE_RECEIPT'] as const;
const typeIn = (types: readonly string[]) =>
  sql`${d.type} = ANY (${enumArray('accounter_schema.document_type', types)})`;
const typeIs = (type: string) =>
  sql`${d.type} = ${sql.raw(`'${type}'`)}::accounter_schema.document_type`;

export function documentsByCharge(fc: ChargeSet) {
  // The counterparty is whichever side of the document is not the owner. Written as an equality so
  // Postgres can use a hash/index join instead of a nested loop over every (document, business).
  const counterparty = alias(businesses, 'businesses');
  const issued = alias(documentsIssued, 'doc_issued');
  const settlesWithReceipt = sql`${counterparty.can_settle_with_receipt} = true`;
  /** Positive when the owner is the creditor. */
  const ownerSide = (amount: SQL | typeof d.total_amount) =>
    sql`${amount} * CASE WHEN ${d.creditor_id} = ${fc.owner_id} THEN 1 ELSE '-1'::integer END::double precision`;
  /** Negative when the owner is the debtor. */
  const debtorSide = (amount: SQL | typeof d.total_amount) =>
    sql`${amount} * CASE WHEN ${d.debtor_id} = ${fc.owner_id} THEN '-1'::integer ELSE 1 END::double precision`;
  const sumOf = (amount: SQL, condition: SQL) =>
    filtered(sql<number | null>`sum(${amount})`, condition);
  const settledReceipts = sql`${settlesWithReceipt} AND ${typeIn(RECEIPT_TYPES)}`;

  return qb.$with('documents_by_charge').as(
    qb
      .select({
        charge_id: d.charge_id,
        min_event_date: filtered(
          sql<TimelessDateString | null>`min(${d.date})`,
          typeIn(ACCOUNTING_TYPES),
        ).as('min_event_date'),
        min_any_event_date: sql<TimelessDateString | null>`min(${d.date})`.as('min_any_event_date'),
        max_event_date: filtered(
          sql<TimelessDateString | null>`max(${d.date})`,
          typeIn(ACCOUNTING_TYPES),
        ).as('max_event_date'),
        max_any_event_date: sql<TimelessDateString | null>`max(${d.date})`.as('max_any_event_date'),
        receipt_event_amount: sumOf(ownerSide(d.total_amount), settledReceipts).as(
          'receipt_event_amount',
        ),
        invoice_event_amount: sumOf(ownerSide(d.total_amount), typeIn(INVOICE_TYPES)).as(
          'invoice_event_amount',
        ),
        receipt_vat_amount: sumOf(ownerSide(d.vat_amount), settledReceipts).as(
          'receipt_vat_amount',
        ),
        invoice_vat_amount: sumOf(ownerSide(d.vat_amount), typeIn(INVOICE_TYPES)).as(
          'invoice_vat_amount',
        ),
        invoices_count: filtered(count, typeIn(INVOICE_TYPES)).as('invoices_count'),
        receipts_count: filtered(count, typeIn(RECEIPT_TYPES)).as('receipts_count'),
        documents_count: count.as('documents_count'),
        invalid_documents: anyOf(
          sql`(${typeIn(ACCOUNTING_TYPES)}) AND (${d.debtor_id} IS NULL OR ${d.creditor_id} IS NULL OR ${d.date} IS NULL OR ${d.serial_number} IS NULL OR ${d.vat_amount} IS NULL OR ${d.total_amount} IS NULL OR ${d.charge_id} IS NULL OR ${d.currency_code} IS NULL) OR ${typeIs('UNPROCESSED')}`,
        ).as('invalid_documents'),
        missing_counterparty_documents: anyOf(
          sql`${typeIn(ACCOUNTING_TYPES)} AND (${d.creditor_id} IS NULL OR ${d.debtor_id} IS NULL)`,
        ).as('missing_counterparty_documents'),
        currency_array: filtered(
          sql<currency[] | null>`array_agg(${d.currency_code})`,
          sql`(${settledReceipts}) OR ${typeIn(INVOICE_TYPES)}`,
        ).as('currency_array'),
        js_invoice_event_amount: sumOf(debtorSide(d.total_amount), typeIn(INVOICE_TYPES)).as(
          'js_invoice_event_amount',
        ),
        js_receipt_event_amount: sumOf(debtorSide(d.total_amount), typeIn(RECEIPT_TYPES)).as(
          'js_receipt_event_amount',
        ),
        js_proforma_event_amount: sumOf(debtorSide(d.total_amount), typeIs('PROFORMA')).as(
          'js_proforma_event_amount',
        ),
        js_invoice_vat_amount: sumOf(debtorSide(d.vat_amount), typeIn(INVOICE_TYPES)).as(
          'js_invoice_vat_amount',
        ),
        js_receipt_vat_amount: sumOf(debtorSide(d.vat_amount), typeIn(RECEIPT_TYPES)).as(
          'js_receipt_vat_amount',
        ),
        js_accountancy_currency_array: filtered(
          sql<currency[] | null>`array_agg(DISTINCT ${d.currency_code})`,
          sql`${d.currency_code} IS NOT NULL AND ${typeIn(ACCOUNTING_TYPES)}`,
        ).as('js_accountancy_currency_array'),
        js_proforma_currency_array: filtered(
          sql<currency[] | null>`array_agg(DISTINCT ${d.currency_code})`,
          sql`${d.currency_code} IS NOT NULL AND ${typeIs('PROFORMA')}`,
        ).as('js_proforma_currency_array'),
        open_docs_flag: sql<boolean | null>`COALESCE(BOOL_OR(${issued.status} = 'OPEN'), false)`.as(
          'open_docs_flag',
        ),
      })
      .from(d)
      .innerJoin(fc, eq(fc.id, d.charge_id))
      .leftJoin(
        counterparty,
        eq(
          counterparty.id,
          sql`CASE WHEN ${d.creditor_id} = ${fc.owner_id} THEN ${d.debtor_id} WHEN ${d.debtor_id} = ${fc.owner_id} THEN ${d.creditor_id} END`,
        ),
      )
      .leftJoin(issued, eq(d.id, issued.id))
      .groupBy(d.charge_id),
  );
}

/**
 * Every business a charge touches (`business_array`) and those of its non-fee lines
 * (`main_business_array` candidates), without the owner. Ledger records and misc expenses count
 * as fee lines.
 */
export function businessesByCharge(
  fc: ChargeSet,
  { withMiscExpenses }: { withMiscExpenses: boolean },
) {
  const me = miscExpenses;
  const line = (
    table: typeof t | typeof d | typeof lr | typeof me,
    chargeId: AnyPgColumn,
    businessId: AnyPgColumn,
    isFee: boolean | AnyPgColumn,
  ) =>
    qb
      .select({
        charge_id: sql<string>`${chargeId}`.as('charge_id'),
        business_id: sql<string>`${businessId}`.as('business_id'),
        is_fee: sql<boolean>`${typeof isFee === 'boolean' ? sql.raw(String(isFee)) : isFee}`.as(
          'is_fee',
        ),
      })
      .from(table)
      .innerJoin(fc, eq(fc.id, chargeId))
      .where(isNotNull(businessId));
  const lines = [
    line(t, t.charge_id, t.business_id, t.is_fee),
    line(d, d.charge_id, d.creditor_id, false),
    line(d, d.charge_id, d.debtor_id, false),
    line(lr, lr.charge_id, lr.credit_entity1, true),
    line(lr, lr.charge_id, lr.credit_entity2, true),
    line(lr, lr.charge_id, lr.debit_entity1, true),
    line(lr, lr.charge_id, lr.debit_entity2, true),
    ...(withMiscExpenses
      ? [line(me, me.charge_id, me.creditor_id, true), line(me, me.charge_id, me.debtor_id, true)]
      : []),
  ];
  const b = union(lines[0], lines[1], ...lines.slice(2)).as('b');
  const base = qb
    .select({
      charge_id: b.charge_id,
      business_array: sql<string[]>`array_agg(DISTINCT ${b.business_id})`.as('business_array'),
      filtered_business_array: sql<
        string[]
      >`array_remove(array_agg(DISTINCT CASE WHEN ${b.is_fee} THEN NULL::uuid ELSE ${b.business_id} END), NULL::uuid)`.as(
        'filtered_business_array',
      ),
    })
    .from(b)
    .groupBy(b.charge_id)
    .as('base');

  return qb.$with('businesses_by_charge').as(
    qb
      .select({
        charge_id: base.charge_id,
        business_array: sql<
          string[] | null
        >`array_remove(${base.business_array}, ${fc.owner_id})`.as('business_array'),
        filtered_business_array: sql<
          string[] | null
        >`array_remove(${base.filtered_business_array}, ${fc.owner_id})`.as(
          'filtered_business_array',
        ),
      })
      .from(base)
      .innerJoin(fc, eq(fc.id, base.charge_id)),
  );
}

export function tagsByCharge(fc: ChargeSet) {
  return qb.$with('tags_by_charge').as(
    qb
      .select({
        charge_id: chargeTags.charge_id,
        tags_array: sql<string[] | null>`array_agg(${chargeTags.tag_id})`.as('tags_array'),
      })
      .from(chargeTags)
      .innerJoin(fc, eq(fc.id, chargeTags.charge_id))
      .groupBy(chargeTags.charge_id),
  );
}

export function ledgerByCharge(fc: ChargeSet) {
  const x = qb
    .select({
      charge_id: lr.charge_id,
      id: lr.id,
      value_date: lr.value_date,
      invoice_date: lr.invoice_date,
      financial_entity: sql<
        string | null
      >`unnest(ARRAY[${lr.credit_entity1}, ${lr.credit_entity2}, ${lr.debit_entity1}, ${lr.debit_entity2}])`.as(
        'financial_entity',
      ),
    })
    .from(lr)
    .innerJoin(fc, eq(fc.id, lr.charge_id))
    .as('x');
  return qb.$with('ledger_by_charge').as(
    qb
      .select({
        ledger_count: sql<string | null>`count(DISTINCT ${x.id})`.as('ledger_count'),
        ledger_financial_entities: sql<
          string[] | null
        >`array_remove(array_agg(DISTINCT ${x.financial_entity}), NULL::uuid)`.as(
          'ledger_financial_entities',
        ),
        min_value_date: sql<TimelessDateString | null>`min(${x.value_date})`.as('min_value_date'),
        max_value_date: sql<TimelessDateString | null>`max(${x.value_date})`.as('max_value_date'),
        min_invoice_date: sql<TimelessDateString | null>`min(${x.invoice_date})`.as(
          'min_invoice_date',
        ),
        max_invoice_date: sql<TimelessDateString | null>`max(${x.invoice_date})`.as(
          'max_invoice_date',
        ),
        charge_id: x.charge_id,
      })
      .from(x)
      .groupBy(x.charge_id),
  );
}

/**
 * Securities executions a charge books directly (stock distributions) carry its only dates until a
 * ledger is generated for it.
 */
export function securitiesExecutionsByCharge(fc: ChargeSet) {
  const cse = chargesSecuritiesExecutions;
  const pst = poalimSecuritiesTransactions;
  const tradeDate = coalesce(pst.value_date, pst.trade_date);
  return qb.$with('securities_executions_by_charge').as(
    qb
      .select({
        charge_id: cse.charge_id,
        min_date: sql<TimelessDateString | null>`min(${tradeDate})`.as('min_date'),
        max_date: sql<TimelessDateString | null>`max(${tradeDate})`.as('max_date'),
      })
      .from(cse)
      .innerJoin(fc, eq(fc.id, cse.charge_id))
      .innerJoin(pst, eq(pst.id, cse.execution_id))
      .groupBy(cse.charge_id),
  );
}

export function yearsOfRelevance(fc: ChargeSet) {
  return qb.$with('years_of_relevance').as(
    qb
      .select({
        charge_id: chargeSpread.charge_id,
        years_of_relevance: sql<
          TimelessDateString[] | null
        >`array_agg(${chargeSpread.year_of_relevance})`.as('years_of_relevance'),
      })
      .from(chargeSpread)
      .innerJoin(fc, eq(fc.id, chargeSpread.charge_id))
      .groupBy(chargeSpread.charge_id),
  );
}

/** The single main counterparty of a charge, when it has exactly one. */
export function mainBusinessOf(bbc: ReturnType<typeof businessesByCharge>, name = 'b') {
  const b = alias(businesses, name);
  return {
    table: b,
    on: and(
      eq(b.id, sql`${bbc.filtered_business_array}[1]`),
      sql`array_length(${bbc.filtered_business_array}, 1) = 1`,
    ),
  };
}
