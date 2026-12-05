/**
 * `getChargesByFilters`: the charges matching a set of filters, each enriched with what its
 * transactions, documents, ledger and counterparties add up to, sorted and paged.
 *
 * The shape: `filtered_charges` (the charges the id, owner and text filters let through) feeds the
 * per-charge aggregate CTEs, `enriched_charges` joins them into one row per charge, and the final
 * select filters, sorts and pages those rows. Every filter adds its predicate only when it is set,
 * and the missing-info computation (`charges-missing-info.query.ts`) joins in only when asked for.
 */
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  getColumns,
  ilike,
  inArray,
  notExists,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import { union } from 'drizzle-orm/pg-core';
import { qb } from '../../../shared/drizzle/run-query.js';
import {
  businessTaxCategoryMatch,
  businessTripCharges,
  charges,
  documents,
  financialEntities,
  transactions,
} from '../../../shared/drizzle/schema.js';
import { coalesce, named } from '../../../shared/drizzle/sql-helpers.js';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  accountant_status,
  charge_type,
  currency,
  IGetSimilarChargesParams,
} from '../types.js';
import {
  businessesByCharge,
  chargeSet,
  documentsByCharge,
  ledgerByCharge,
  mainBusinessOf,
  securitiesExecutionsByCharge,
  selectChargeRows,
  tagsByCharge,
  transactionsByCharge,
  yearsOfRelevance,
  type ChargeSet,
} from './charge-aggregates.query.js';
import { missingInfoOf } from './charges-missing-info.query.js';

/** The filters, normalized: a list is set when it has entries, anything else when not null. */
export type ChargesFilters = {
  IDs: readonly string[] | null;
  ownerIds: readonly string[] | null;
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
  tags: readonly string[] | null;
  excludedTags: readonly string[] | null;
  businessTripIds: readonly string[] | null;
  accountIds: readonly string[] | null;
  excludedAccountIds: readonly string[] | null;
  missingInfo: readonly MissingChargeInfo[] | null;
  asc: boolean | null;
  sortColumn: string | null;
  limit: number | string | null;
  offset: number | string | null;
};

/**
 * The charges whose own description, transactions, documents or counterparties mention `text`, and,
 * when `amount` is set, whose transaction or document amounts do.
 */
function chargesMentioning(text: string, amount: string | null) {
  const t = transactions;
  const d = documents;
  const fe = financialEntities;
  const pattern = `%${text}%`;
  /** The charge id a branch contributes; the union reads it as `id`. */
  const chargeId = (column: SQLWrapper) => sql<string | null>`${column}`.as('id');
  const amountPattern = `%${amount}%`;
  const matches = (column: SQLWrapper) => ilike(column, pattern);
  const amountMatches = (column: SQLWrapper) =>
    or(ilike(sql`${column}::TEXT`, amountPattern), ilike(sql`ABS(${column})::TEXT`, amountPattern));

  const byDescription = qb
    .select({ id: chargeId(charges.id) })
    .from(charges)
    .where(matches(charges.user_description));
  const byTransactionText = qb
    .select({ id: chargeId(t.charge_id) })
    .from(t)
    .where(or(matches(t.source_description), matches(t.source_reference)));
  const byDocumentText = qb
    .select({ id: chargeId(d.charge_id) })
    .from(d)
    .where(or(matches(d.description), matches(d.remarks), matches(d.serial_number)));
  // Thousands separators are stripped from `amount`, so "1,234.56" matches the stored 1234.56.
  const byAmount = amount
    ? [
        qb
          .select({ id: chargeId(t.charge_id) })
          .from(t)
          .where(amountMatches(t.amount)),
        qb
          .select({ id: chargeId(d.charge_id) })
          .from(d)
          .where(or(amountMatches(d.total_amount), amountMatches(d.vat_amount))),
      ]
    : [];
  const byCounterpartyName = [
    qb
      .select({ id: chargeId(t.charge_id) })
      .from(t)
      .innerJoin(fe, eq(fe.id, t.business_id))
      .where(matches(fe.name)),
    qb
      .select({ id: chargeId(d.charge_id) })
      .from(d)
      .innerJoin(fe, eq(fe.id, d.creditor_id))
      .where(matches(fe.name)),
    qb
      .select({ id: chargeId(d.charge_id) })
      .from(d)
      .innerJoin(fe, eq(fe.id, d.debtor_id))
      .where(matches(fe.name)),
  ];
  // Passed one by one: Drizzle types an array of branches from different tables as the first one.
  return union(
    byDescription,
    byTransactionText,
    byDocumentText,
    ...byAmount,
    ...byCounterpartyName,
  );
}

/**
 * `filtered_charges`: the charges the id, owner and free-text filters let through. A charge whose
 * text is all NULL never enters `excluded_matches`, so "does not mention X" keeps it.
 */
function filteredCharges(filters: ChargesFilters) {
  const { IDs, ownerIds, freeText, freeTextNumeric, excludedFreeText, excludedFreeTextNumeric } =
    filters;
  const searchMatches = freeText
    ? qb.$with('search_matches').as(chargesMentioning(freeText, freeTextNumeric))
    : null;
  const excludedMatches = excludedFreeText
    ? qb.$with('excluded_matches').as(chargesMentioning(excludedFreeText, excludedFreeTextNumeric))
    : null;

  let rows = selectChargeRows();
  if (searchMatches) {
    rows = rows.innerJoin(searchMatches, eq(charges.id, searchMatches.id));
  }
  rows = rows.where(
    and(
      IDs ? inArray(charges.id, [...IDs]) : undefined,
      ownerIds ? inArray(charges.owner_id, [...ownerIds]) : undefined,
      excludedMatches
        ? notExists(
            qb
              .select({ one: sql`1` })
              .from(excludedMatches)
              .where(eq(excludedMatches.id, charges.id)),
          )
        : undefined,
    ),
  );
  // Referenced by every aggregate CTE, so Postgres materializes it once (as the old explicit
  // `AS MATERIALIZED` did; Drizzle has no syntax for the keyword).
  const fc = chargeSet('filtered_charges', rows);
  return { fc, ctes: [searchMatches, excludedMatches].filter(cte => cte !== null) };
}

/** `enriched_charges`: one row per filtered charge, with its aggregates. */
function enrichedCharges(fc: ChargeSet) {
  const tbc = transactionsByCharge(fc);
  const dbc = documentsByCharge(fc);
  const bbc = businessesByCharge(fc, { withMiscExpenses: true });
  const tgc = tagsByCharge(fc);
  const lbc = ledgerByCharge(fc);
  const sebc = securitiesExecutionsByCharge(fc);
  const y = yearsOfRelevance(fc);
  const main = mainBusinessOf(bbc);
  const b = main.table;
  const tcm = businessTaxCategoryMatch;
  const btc = businessTripCharges;
  // Enum arrays are cast to TEXT[]: node-postgres has no array parser for the custom currency
  // type, so a currency[] would arrive as the raw literal ('{USD}'). TEXT[] is parsed natively.
  const singleCurrency = (array: SQL.Aliased<currency[] | null>) =>
    sql<currency | null>`CASE WHEN array_length(${array}, 1) = 1 THEN ${array}[1] ELSE NULL::accounter_schema.currency END`;

  const enriched = qb.$with('enriched_charges').as(
    qb
      .select(
        named({
          id: fc.id,
          owner_id: fc.owner_id,
          is_property: fc.is_property,
          accountant_status: fc.accountant_status,
          user_description: fc.user_description,
          created_at: fc.created_at,
          updated_at: fc.updated_at,
          tax_category_id: coalesce<string | null>(fc.tax_category_id, tcm.tax_category_id),
          event_amount: sql<string | null>`COALESCE(
            CASE
              WHEN ${dbc.invoices_count} > 0 THEN ${dbc.js_invoice_event_amount}
              WHEN ${dbc.receipts_count} > 0 THEN ${dbc.js_receipt_event_amount}
              ELSE ${dbc.js_proforma_event_amount}
            END::numeric,
            ${tbc.event_amount}
          )`,
          transactions_min_event_date: tbc.min_event_date,
          transactions_max_event_date: tbc.max_event_date,
          transactions_min_debit_date: tbc.min_debit_date,
          transactions_max_debit_date: tbc.max_debit_date,
          transactions_min_debit_timestamp: tbc.min_debit_timestamp,
          transactions_max_debit_timestamp: tbc.max_debit_timestamp,
          transactions_fee_excluded_amount: tbc.fee_excluded_event_amount,
          account_array: tbc.account_array,
          transactions_fee_excluded_currencies: sql<
            string[] | null
          >`${tbc.fee_excluded_currency_array}::TEXT[]`,
          transactions_event_amount: tbc.event_amount,
          transactions_currency: singleCurrency(tbc.currency_array),
          transactions_count: tbc.transactions_count,
          invalid_transactions: tbc.invalid_transactions,
          missing_counterparty_transactions: tbc.missing_counterparty_transactions,
          missing_counterparty_documents: dbc.missing_counterparty_documents,
          documents_min_date: coalesce<TimelessDateString | null>(
            dbc.min_event_date,
            dbc.min_any_event_date,
          ),
          documents_max_date: coalesce<TimelessDateString | null>(
            dbc.max_event_date,
            dbc.max_any_event_date,
          ),
          documents_event_amount: coalesce<number | null>(
            dbc.invoice_event_amount,
            dbc.receipt_event_amount,
          ),
          documents_vat_amount: coalesce<number | null>(
            dbc.invoice_vat_amount,
            dbc.receipt_vat_amount,
          ),
          documents_invoice_amount: dbc.js_invoice_event_amount,
          documents_receipt_amount: dbc.js_receipt_event_amount,
          documents_proforma_amount: dbc.js_proforma_event_amount,
          documents_invoice_vat_amount: dbc.js_invoice_vat_amount,
          documents_receipt_vat_amount: dbc.js_receipt_vat_amount,
          documents_accountancy_currencies: sql<
            string[] | null
          >`${dbc.js_accountancy_currency_array}::TEXT[]`,
          documents_proforma_currencies: sql<
            string[] | null
          >`${dbc.js_proforma_currency_array}::TEXT[]`,
          documents_currency: singleCurrency(dbc.currency_array),
          invoices_count: dbc.invoices_count,
          receipts_count: dbc.receipts_count,
          documents_count: dbc.documents_count,
          invalid_documents: dbc.invalid_documents,
          open_docs_flag: dbc.open_docs_flag,
          business_array: bbc.business_array,
          main_business_array: bbc.filtered_business_array,
          business_id: b.id,
          can_settle_with_receipt: coalesce<boolean | null>(b.can_settle_with_receipt, sql`false`),
          tags: tgc.tags_array,
          business_trip_id: btc.business_trip_id,
          ledger_count: lbc.ledger_count,
          ledger_financial_entities: lbc.ledger_financial_entities,
          ledger_min_value_date: lbc.min_value_date,
          ledger_max_value_date: lbc.max_value_date,
          ledger_min_invoice_date: lbc.min_invoice_date,
          ledger_max_invoice_date: lbc.max_invoice_date,
          securities_executions_min_date: sebc.min_date,
          securities_executions_max_date: sebc.max_date,
          years_of_relevance: y.years_of_relevance,
          invoice_payment_currency_diff: fc.invoice_payment_currency_diff,
          type: fc.type,
          optional_vat: fc.optional_vat,
          no_invoices_required: coalesce<boolean | null>(b.no_invoices_required, sql`false`),
          documents_optional_flag: fc.documents_optional_flag,
        }),
      )
      .from(fc)
      .leftJoin(tbc, eq(tbc.charge_id, fc.id))
      .leftJoin(dbc, eq(dbc.charge_id, fc.id))
      .leftJoin(bbc, eq(bbc.charge_id, fc.id))
      .leftJoin(b, main.on)
      .leftJoin(tcm, and(eq(tcm.business_id, b.id), eq(tcm.owner_id, fc.owner_id)))
      .leftJoin(tgc, eq(tgc.charge_id, fc.id))
      .leftJoin(btc, eq(btc.charge_id, fc.id))
      .leftJoin(lbc, eq(lbc.charge_id, fc.id))
      .leftJoin(sebc, eq(sebc.charge_id, fc.id))
      .leftJoin(y, eq(y.charge_id, fc.id)),
  );
  return { enriched, ctes: [y, tbc, dbc, bbc, tgc, lbc, sebc, enriched] };
}
export type EnrichedCharges = ReturnType<typeof enrichedCharges>['enriched'];

/** The filters on enriched rows; each adds its predicate only when it is set. */
function enrichedFilters(ec: EnrichedCharges, f: ChargesFilters): (SQL | undefined)[] {
  const isEmpty = (count: SQLWrapper) => sql`COALESCE(${count}, 0) = 0`;
  const noneOf = (array: SQLWrapper, values: readonly string[]) =>
    sql`NOT COALESCE(${array} && ${sql.param(values)}, FALSE)`;
  const date = (value: string) => sql`${value}::DATE`;
  const { chargeType } = f;

  return [
    f.businessIds ? arrayOverlaps(ec.business_array, [...f.businessIds]) : undefined,
    f.excludedBusinessIds ? noneOf(ec.business_array, f.excludedBusinessIds) : undefined,
    f.fromDate
      ? sql`COALESCE(${ec.documents_min_date}, ${ec.transactions_min_event_date}, ${ec.securities_executions_min_date}) >= ${date(f.fromDate)}`
      : undefined,
    f.fromAnyDate
      ? sql`GREATEST(${ec.documents_max_date}, ${ec.transactions_max_event_date}, ${ec.transactions_max_debit_date}, ${ec.ledger_max_invoice_date}, ${ec.ledger_max_value_date}, ${ec.securities_executions_max_date}) >= ${date(f.fromAnyDate)}`
      : undefined,
    f.toDate
      ? sql`COALESCE(${ec.documents_max_date}, ${ec.transactions_max_event_date}, ${ec.securities_executions_max_date}) <= ${date(f.toDate)}`
      : undefined,
    f.toAnyDate
      ? sql`LEAST(${ec.documents_min_date}, ${ec.transactions_min_event_date}, ${ec.transactions_min_debit_date}, ${ec.ledger_min_invoice_date}, ${ec.ledger_min_value_date}, ${ec.securities_executions_min_date}) <= ${date(f.toAnyDate)}`
      : undefined,
    chargeType === 'ALL'
      ? undefined
      : chargeType === 'INCOME'
        ? sql`${ec.transactions_event_amount} > 0`
        : chargeType === 'EXPENSE'
          ? sql`${ec.transactions_event_amount} <= 0`
          : sql`false`,
    f.type ? eq(ec.type, f.type) : undefined,
    f.withoutInvoice ? isEmpty(ec.invoices_count) : undefined,
    f.withoutReceipt
      ? sql`${isEmpty(ec.receipts_count)} AND (${ec.no_invoices_required} IS FALSE)`
      : undefined,
    f.withoutDocuments ? isEmpty(ec.documents_count) : undefined,
    f.withoutTransactions ? isEmpty(ec.transactions_count) : undefined,
    f.withOpenDocuments ? sql`${ec.open_docs_flag} IS TRUE` : undefined,
    f.withoutLedger ? isEmpty(ec.ledger_count) : undefined,
    f.accountantStatuses ? inArray(ec.accountant_status, [...f.accountantStatuses]) : undefined,
    f.tags ? arrayOverlaps(ec.tags, [...f.tags]) : undefined,
    f.excludedTags ? noneOf(ec.tags, f.excludedTags) : undefined,
    f.withoutTags ? isEmpty(sql`array_length(${ec.tags}, 1)`) : undefined,
    f.businessTripIds ? inArray(ec.business_trip_id, [...f.businessTripIds]) : undefined,
    f.accountIds ? arrayOverlaps(ec.account_array, [...f.accountIds]) : undefined,
    f.excludedAccountIds ? noneOf(ec.account_array, f.excludedAccountIds) : undefined,
    f.withMissingCounterparty
      ? sql`COALESCE(${ec.missing_counterparty_transactions}, false) = true OR COALESCE(${ec.missing_counterparty_documents}, false) = true`
      : undefined,
  ];
}

/** ORDER BY the sort column (none when `asc` or `sortColumn` is null), ties broken by id. */
function sortOrder(ec: EnrichedCharges, { asc: ascending, sortColumn }: ChargesFilters): SQL[] {
  const direction = ascending === true ? asc : ascending === false ? desc : null;
  const byColumn = new Map<string, SQL>(
    Object.entries({
      event_date: sql`(${coalesce(
        ec.transactions_min_debit_date,
        ec.transactions_min_event_date,
        ec.documents_min_date,
        ec.ledger_min_value_date,
        ec.ledger_min_invoice_date,
        ec.securities_executions_min_date,
      )}, ${coalesce(ec.documents_min_date, ec.transactions_min_event_date)}, ${ec.id})`,
      event_amount: sql`(${ec.event_amount}, ${ec.id})`,
      abs_event_amount: sql`ABS(cast(${ec.event_amount} as DECIMAL))`,
    }),
  );
  const key = sortColumn == null ? undefined : byColumn.get(sortColumn);
  return direction && key ? [direction(key), asc(ec.id)] : [asc(ec.id)];
}

export function chargesByFiltersQuery(
  filters: ChargesFilters,
  dividendPaymentBusinessIds: readonly string[],
) {
  const { fc, ctes: matchCtes } = filteredCharges(filters);
  const { enriched: ec, ctes: enrichedCtes } = enrichedCharges(fc);
  const missingInfo = filters.missingInfo
    ? missingInfoOf(fc, ec, dividendPaymentBusinessIds)
    : null;

  let query = qb
    .with(...matchCtes, fc, ...enrichedCtes, ...(missingInfo?.ctes ?? []))
    .select({
      ...getColumns(ec),
      ...named({
        abs_event_amount: sql<string | null>`ABS(${ec.event_amount})`,
        total_count: sql<string | null>`COUNT(*) OVER ()`,
        missing_info: missingInfo ? missingInfo.missingInfo : sql<string[] | null>`NULL::TEXT[]`,
      }),
    })
    .from(ec)
    .$dynamic();
  if (missingInfo) {
    query = missingInfo.join(query);
  }
  query = query
    .where(
      and(
        ...enrichedFilters(ec, filters),
        missingInfo && filters.missingInfo
          ? arrayOverlaps(missingInfo.missingInfo, [...filters.missingInfo])
          : undefined,
      ),
    )
    .orderBy(...sortOrder(ec, filters));
  // Unset means every matching charge; only the paged lists pass these.
  if (filters.limit != null) {
    query = query.limit(Number(filters.limit));
  }
  if (filters.offset != null) {
    query = query.offset(Number(filters.offset));
  }
  return query;
}

/** The owner's charges that look like one charge: same counterparty, or the same set of them. */
export function similarChargesQuery(params: IGetSimilarChargesParams) {
  const oc = chargeSet(
    'owner_charges',
    selectChargeRows().where(eq(charges.owner_id, sql`${params.ownerId ?? null}`)),
  );
  const tbc = transactionsByCharge(oc);
  const dbc = documentsByCharge(oc);
  const bbc = businessesByCharge(oc, { withMiscExpenses: false });
  const tgc = tagsByCharge(oc);
  const lbc = ledgerByCharge(oc);
  const main = mainBusinessOf(bbc);
  const b = main.table;
  const documentsDate = coalesce(dbc.min_event_date, dbc.min_any_event_date);
  const businessArray = sql.param(params.businessArray ?? null);
  const tagsDifferentThan = sql.param(params.tagsDifferentThan ?? null);

  return qb
    .with(oc, tbc, dbc, bbc, tgc, lbc)
    .select(getColumns(oc))
    .from(oc)
    .leftJoin(tbc, eq(tbc.charge_id, oc.id))
    .leftJoin(dbc, eq(dbc.charge_id, oc.id))
    .leftJoin(bbc, eq(bbc.charge_id, oc.id))
    .leftJoin(b, main.on)
    .leftJoin(tgc, eq(tgc.charge_id, oc.id))
    .leftJoin(lbc, eq(lbc.charge_id, oc.id))
    .where(
      and(
        params.withMissingTags === true ? sql`${tgc.tags_array} IS NULL` : undefined,
        params.withMissingDescription === true ? sql`${oc.user_description} IS NULL` : undefined,
        params.tagsDifferentThan == null
          ? undefined
          : sql`NOT ((${tgc.tags_array} @> ${tagsDifferentThan}) AND (${tgc.tags_array} <@ ${tagsDifferentThan}))`,
        params.descriptionDifferentThan == null
          ? undefined
          : sql`${oc.user_description} IS DISTINCT FROM ${params.descriptionDifferentThan}`,
        sql`(${b.id} IS NOT NULL AND ${b.id} = ${params.businessId ?? null})
          OR (
            ${bbc.business_array} IS NOT NULL
            AND ${bbc.business_array} @> ${businessArray}
            AND ${bbc.business_array} <@ ${businessArray}
          )`,
      ),
    )
    .orderBy(
      desc(
        sql`(${coalesce(documentsDate, tbc.min_debit_date, tbc.min_event_date, lbc.min_value_date, lbc.min_invoice_date)}, ${coalesce(tbc.min_event_date, documentsDate)}, ${oc.id})`,
      ),
    );
}
