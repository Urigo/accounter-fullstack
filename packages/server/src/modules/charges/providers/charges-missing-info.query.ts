/**
 * What validateCharge (helpers/validate.helper.ts) reports a charge as missing, worked out in SQL so
 * the charges list can filter by it. Same reasons, same order, and each step names the TypeScript it
 * mirrors. Two deliberate differences: it uses the admin context of the owner of each charge (the
 * TypeScript uses that of the request), and an invoice whose exchange rate is missing counts as
 * missing its allocation number (the TypeScript throws).
 *
 * `missingInfoOf` returns the CTEs to add, the joins that compute `missing_info` per enriched
 * charge, and the column itself. It is only built when the missing-info filter is set.
 */
import { and, desc, eq, isNotNull, lte, ne, not, sql, type SQL } from 'drizzle-orm';
import { alias, type PgSelect } from 'drizzle-orm/pg-core';
import { qb } from '../../../shared/drizzle/run-query.js';
import {
  businesses,
  businessesSecurities,
  chargesSecuritiesExecutions,
  documents,
  exchangeRates,
  poalimSecuritiesTransactions,
  securityIdentifiers,
  transactions,
  userContext,
} from '../../../shared/drizzle/schema.js';
import { named, step } from '../../../shared/drizzle/sql-helpers.js';
import { MissingChargeInfo } from '../../../shared/enums.js';
import type { ChargeSet } from './charge-aggregates.query.js';
import type { EnrichedCharges } from './charges-by-filters.query.js';

const EMPTY_UUIDS = sql`'{}'::UUID[]`;
/** The main counterparty the missing-info steps settle on. */
const mainBusiness = alias(businesses, 'b');

/** getAllSecurityBusinessIds */
const securityBusinesses = () =>
  qb
    .$with('mi_security_businesses')
    .as(qb.select({ id: businessesSecurities.id }).from(businessesSecurities));

/**
 * linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
 * securities of those it does when it is a securities charge (by Poalim key, else by ISIN).
 */
function executions(fc: ChargeSet) {
  const cse = chargesSecuritiesExecutions;
  const pst = poalimSecuritiesTransactions;
  const byKey = alias(securityIdentifiers, 'by_key');
  const byIsin = alias(securityIdentifiers, 'by_isin');
  return qb.$with('mi_executions').as(
    qb
      .select({
        charge_id: cse.charge_id,
        linked_business_ids: sql<
          string[]
        >`array_remove(array_agg(DISTINCT COALESCE(${byKey.business_id}, ${byIsin.business_id})), NULL)`.as(
          'linked_business_ids',
        ),
      })
      .from(cse)
      .innerJoin(fc, eq(fc.id, cse.charge_id))
      .leftJoin(
        pst,
        and(
          eq(pst.id, cse.execution_id),
          eq(pst.owner_id, fc.owner_id),
          sql`${fc.type} = 'FOREIGN_SECURITIES'`,
        ),
      )
      .leftJoin(
        byKey,
        and(
          eq(byKey.owner_id, fc.owner_id),
          sql`${byKey.identifier_type} = 'POALIM_SECURITY_KEY'`,
          eq(byKey.identifier_value, pst.security),
        ),
      )
      .leftJoin(
        byIsin,
        and(
          sql`${byKey.business_id} IS NULL`,
          eq(byIsin.owner_id, fc.owner_id),
          sql`${byIsin.identifier_type} = 'ISIN'`,
          eq(byIsin.identifier_value, sql`NULLIF(${pst.isin}, '')`),
        ),
      )
      .groupBy(cse.charge_id),
  );
}

/**
 * pruneOffsettingSecurityCandidates: the securities whose trades in a charge net to zero in every
 * currency.
 */
function offsettingSecurities(fc: ChargeSet, securities: ReturnType<typeof securityBusinesses>) {
  const t = transactions;
  const nets = qb
    .select({
      charge_id: t.charge_id,
      business_id: t.business_id,
      net: sql<string>`round(sum(${t.amount})::NUMERIC, 2)`.as('net'),
    })
    .from(t)
    .innerJoin(fc, eq(fc.id, t.charge_id))
    .innerJoin(securities, eq(securities.id, t.business_id))
    .where(sql`${t.is_fee} IS NOT TRUE`)
    .groupBy(t.charge_id, t.business_id, t.currency)
    .as('nets');
  const offsetting = qb
    .select({ charge_id: nets.charge_id, business_id: nets.business_id })
    .from(nets)
    .groupBy(nets.charge_id, nets.business_id)
    .having(sql`bool_and(${nets.net} = 0)`)
    .as('offsetting');
  return qb.$with('mi_offsetting').as(
    qb
      .select({
        charge_id: offsetting.charge_id,
        business_ids: sql<string[]>`array_agg(${offsetting.business_id})`.as('business_ids'),
      })
      .from(offsetting)
      .groupBy(offsetting.charge_id),
  );
}

/** The bar an invoice's amount before VAT must reach to need an allocation number, by date. */
const allocationNumberBar = (date: SQL | typeof documents.date) => sql`CASE
  WHEN EXTRACT(YEAR FROM ${date}) = 2025 THEN 20000
  WHEN EXTRACT(YEAR FROM ${date}) = 2026 AND EXTRACT(MONTH FROM ${date}) < 6 THEN 10000
  ELSE 5000
END`;
const RATE_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'JPY', 'AUD', 'SEK'] as const;

/**
 * basicDocumentValidation, and validateDocumentAllocation for the invoices it asks an allocation
 * number of.
 */
function documentIssues(fc: ChargeSet) {
  const d = documents;
  const uc = userContext;
  const er = qb
    .select()
    .from(exchangeRates)
    .where(lte(exchangeRates.exchange_date, d.date))
    .orderBy(desc(exchangeRates.exchange_date))
    .limit(1)
    .as('er');
  const rate = sql`CASE ${d.currency_code} ${sql.join(
    RATE_CURRENCIES.map(
      code =>
        sql`WHEN ${sql.raw(`'${code}'`)} THEN ${er[code.toLowerCase() as Lowercase<typeof code>]}`,
    ),
    sql` `,
  )} END::DOUBLE PRECISION`;
  // The amount before VAT in the local currency of the owner, at the latest rate on or before the
  // date of the document, against the bar for its year.
  const belowAllocationBar = qb
    .select({
      below: sql<boolean>`(abs(${d.total_amount}) - abs(${d.vat_amount})) * CASE
        WHEN ${d.currency_code} = ${uc.default_local_currency} THEN 1
        ELSE ${rate}
      END < ${allocationNumberBar(d.date)}`,
    })
    .from(sql`(SELECT 1) one`)
    .leftJoinLateral(er, ne(d.currency_code, uc.default_local_currency));
  const isValid = sql`CASE
    WHEN ${d.type} = 'UNPROCESSED' THEN FALSE
    WHEN ${d.type} = 'OTHER' THEN TRUE
    ELSE ${d.debtor_id} IS NOT NULL
      AND ${d.creditor_id} IS NOT NULL
      AND ${d.date} IS NOT NULL
      AND ${d.total_amount} IS NOT NULL
      AND ${d.currency_code} IS NOT NULL
      AND COALESCE(${d.serial_number}, '') <> ''
      AND ${d.charge_id} IS NOT NULL
      AND (${d.type} NOT IN ('INVOICE', 'CREDIT_INVOICE', 'INVOICE_RECEIPT') OR ${d.vat_amount} IS NOT NULL)
  END`;
  const missesAllocationNumber = sql`${d.type} IN ('INVOICE', 'INVOICE_RECEIPT')
    AND COALESCE(${d.vat_amount}, 0) <> 0
    AND (
      ${d.date} IS NULL
      OR COALESCE(${d.total_amount}, 0) = 0
      OR ${d.currency_code} IS NULL
      OR (
        COALESCE(${d.allocation_number}, '') = ''
        AND ${d.date} >= '2025-01-01'
        AND NOT COALESCE((${belowAllocationBar}), FALSE)
      )
    )`;
  return qb.$with('mi_documents').as(
    qb
      .select({
        charge_id: d.charge_id,
        has_invalid: sql<boolean | null>`bool_or(NOT ${isValid})`.as('has_invalid'),
        missing_allocation_number: sql<boolean | null>`bool_or(${missesAllocationNumber})`.as(
          'missing_allocation_number',
        ),
      })
      .from(d)
      .innerJoin(fc, eq(fc.id, d.charge_id))
      .innerJoin(uc, eq(uc.owner_id, fc.owner_id))
      .groupBy(d.charge_id),
  );
}

/** One row per charge of everything above and its owner's admin context, to join once. */
function chargeFacts(
  fc: ChargeSet,
  mx: ReturnType<typeof executions>,
  mo: ReturnType<typeof offsettingSecurities>,
  md: ReturnType<typeof documentIssues>,
) {
  const uc = userContext;
  return qb.$with('mi_facts').as(
    qb
      .select(
        named({
          charge_id: fc.id,
          bank_deposit_business_id: uc.bank_deposit_business_id,
          securities_context: uc.securities_context,
          dividend_withholding_tax_business_id: uc.dividend_withholding_tax_business_id,
          vat_business_id: uc.vat_business_id,
          isracard_business_id: uc.isracard_business_id,
          amex_business_id: uc.amex_business_id,
          cal_business_id: uc.cal_business_id,
          otsar_hahayal_credit_card_business_id: uc.otsar_hahayal_credit_card_business_id,
          general_fee_tax_category_id: uc.general_fee_tax_category_id,
          locality: uc.locality,
          has_executions: sql<boolean>`${mx.charge_id} IS NOT NULL`,
          linked_business_ids: sql<string[]>`COALESCE(${mx.linked_business_ids}, ${EMPTY_UUIDS})`,
          offsetting_business_ids: sql<string[]>`COALESCE(${mo.business_ids}, ${EMPTY_UUIDS})`,
          has_invalid_documents: md.has_invalid,
          missing_allocation_number: md.missing_allocation_number,
        }),
      )
      .from(fc)
      .innerJoin(uc, eq(uc.owner_id, fc.owner_id))
      .leftJoin(mx, eq(mx.charge_id, fc.id))
      .leftJoin(mo, eq(mo.charge_id, fc.id))
      .leftJoin(md, eq(md.charge_id, fc.id)),
  );
}

/**
 * The main counterparty, the charge type and what the type requires, per enriched charge. Each
 * step is a one-row LATERAL subquery over the ones before it.
 */
function mainBusinessAndType(
  ec: EnrichedCharges,
  f: ReturnType<typeof chargeFacts>,
  securities: ReturnType<typeof securityBusinesses>,
  dividendPaymentBusinessIds: readonly string[],
) {
  const mainArray = sql<string[]>`COALESCE(${ec.main_business_array}, ${EMPTY_UUIDS})`;
  // getChargeBusinesses: the candidates for main counterparty
  const cand = step('cand', {
    sql_main: mainArray,
    candidates: sql<string[]>`${mainArray} || ARRAY(
      SELECT unnest(${f.linked_business_ids})
      EXCEPT
      SELECT unnest(${mainArray})
    )`,
    all_business_ids: sql<
      string[]
    >`COALESCE(${ec.business_array}, ${EMPTY_UUIDS}) || ${f.linked_business_ids}`,
    security_ids: sql<
      string[]
    >`(SELECT COALESCE(array_agg(${securities.id}), ${EMPTY_UUIDS}) FROM ${securities})`,
  });
  // pruneOffsettingSecurityCandidates: when a security carries exposure, the securities that net
  // to zero give way
  const kept = step('k', {
    kept: sql<string[]>`ARRAY(
      SELECT u FROM unnest(${cand.candidates}) u
      WHERE NOT u = ANY (${f.offsetting_business_ids})
    )`,
  });
  const narrowed = step(
    'narrowed',
    {
      main_ids: sql<string[]>`CASE
        WHEN cardinality(${cand.candidates}) > 1 AND ${kept.kept} && ${cand.security_ids}
          THEN ${kept.kept} ELSE ${cand.candidates}
      END`,
    },
    kept.source,
  );
  const biz = step('biz', {
    main_business_id: sql<string | null>`CASE
      WHEN cardinality(${cand.candidates}) > cardinality(${cand.sql_main})
        THEN CASE WHEN cardinality(${narrowed.main_ids}) = 1 THEN ${narrowed.main_ids}[1] END
      ELSE COALESCE(
        ${ec.business_id},
        CASE WHEN cardinality(${cand.sql_main}) > 1 AND cardinality(${narrowed.main_ids}) = 1
          THEN ${narrowed.main_ids}[1]
        END
      )
    END`,
    spans_several_securities: sql<boolean>`cardinality(${narrowed.main_ids}) > 1
      AND ${narrowed.main_ids} <@ ${cand.security_ids}`,
  });
  // getChargeType / deriveChargeType (account_array is already distinct)
  const ct = step('ct', {
    charge_type: sql<string>`COALESCE(${ec.type}, CASE
      WHEN ${ec.business_trip_id} IS NOT NULL THEN 'BUSINESS_TRIP'
      WHEN ${f.bank_deposit_business_id} IS NOT NULL
        AND (${biz.main_business_id} = ${f.bank_deposit_business_id}
             OR ${f.bank_deposit_business_id} = ANY (${cand.all_business_ids})) THEN 'BANK_DEPOSIT'
      WHEN ${biz.main_business_id} = ANY (${cand.security_ids})
        OR ${cand.all_business_ids} && ${cand.security_ids}
        OR lower(${f.securities_context} ->> 'foreignSecuritiesBusinessId')
          = ANY ((${cand.all_business_ids} || ${biz.main_business_id})::TEXT[])
        THEN 'FOREIGN_SECURITIES'
      WHEN cardinality(array_remove(${ec.account_array}, NULL)) > 1 THEN 'INTERNAL'
      WHEN ${cand.all_business_ids} && (
        ARRAY[${f.dividend_withholding_tax_business_id}] || ${sql.param([...dividendPaymentBusinessIds])}::UUID[]
      ) THEN 'DIVIDEND'
      WHEN ${biz.main_business_id} = ${f.vat_business_id} THEN 'VAT'
      WHEN ${biz.main_business_id} = ANY (ARRAY[
        ${f.isracard_business_id},
        ${f.amex_business_id},
        ${f.cal_business_id},
        ${f.otsar_hahayal_credit_card_business_id}
      ]) THEN 'CREDITCARD_BANK'
      ELSE 'COMMON'
    END::accounter_schema.charge_type)`,
    is_general_fees: sql<boolean>`COALESCE(${ec.tax_category_id} = ${f.general_fee_tax_category_id}, FALSE)`,
  });
  const req = step('req', {
    books_security_executions: sql<boolean>`${ct.charge_type} = 'FOREIGN_SECURITIES' AND ${f.has_executions}`,
    is_multi_security: sql<boolean>`${ct.charge_type} = 'FOREIGN_SECURITIES' AND ${biz.spans_several_securities}`,
    business_not_required: sql<boolean>`${ct.charge_type} IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ${ct.is_general_fees}`,
  });

  return qb
    .select(
      named({
        main_business_id: biz.main_business_id,
        charge_type: ct.charge_type,
        is_general_fees: ct.is_general_fees,
        books_security_executions: req.books_security_executions,
        is_multi_security: req.is_multi_security,
        business_not_required: req.business_not_required,
      }),
    )
    .from(cand.source)
    .crossJoinLateral(narrowed.source)
    .crossJoinLateral(biz.source)
    .crossJoinLateral(ct.source)
    .crossJoinLateral(req.source)
    .as('mb');
}

/** String.prototype.trim: whitespace and line terminators. */
const JS_WHITESPACE = sql`(SELECT string_agg(chr(code), '') FROM unnest(
  ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279]
  || ARRAY(SELECT generate_series(8192, 8202))
) code)`;

/** The reasons, in validateCharge's order, each with the condition it is reported on. */
function missingInfoList(
  ec: EnrichedCharges,
  f: ReturnType<typeof chargeFacts>,
  mb: ReturnType<typeof mainBusinessAndType>,
) {
  const b = mainBusiness;
  const docsVat = sql`COALESCE(${ec.documents_invoice_vat_amount}, ${ec.documents_receipt_vat_amount})`;
  const sd = step('sd', {
    should_have_documents: sql<boolean>`${mb.charge_type} NOT IN (
        'PAYROLL', 'INTERNAL', 'DIVIDEND', 'CONVERSION', 'VAT', 'CREDITCARD_BANK', 'FINANCIAL',
        'BUSINESS_TRIP', 'BANK_DEPOSIT', 'FOREIGN_SECURITIES'
      )
      AND NOT ${mb.is_general_fees}
      AND ${b.no_invoices_required} IS NOT TRUE
      AND ${ec.documents_optional_flag} IS NOT TRUE`,
  });
  const r = step('r', {
    business_is_fine: sql<boolean>`${mb.business_not_required}
      OR ${b.id} IS NOT NULL
      OR (${mb.books_security_executions} AND ${mb.main_business_id} IS NULL)
      OR ${mb.is_multi_security}`,
    documents_are_fine: sql<boolean>`NOT ${sd.should_have_documents}
      OR (
        ${f.has_invalid_documents} IS NOT TRUE
        AND (
          COALESCE(${ec.invoices_count}, 0) > 0
          OR (${b.can_settle_with_receipt} IS TRUE AND COALESCE(${ec.receipts_count}, 0) > 0)
        )
        AND ${f.missing_allocation_number} IS NOT TRUE
      )`,
    transactions_are_fine: sql<boolean>`${mb.charge_type} = 'FINANCIAL'
      OR (
        (COALESCE(${ec.transactions_count}, 0) >= 1 OR ${mb.books_security_executions})
        AND ${ec.invalid_transactions} IS NOT TRUE
      )`,
    description_is_fine: sql<boolean>`length(btrim(COALESCE(${ec.user_description}, ''), ${JS_WHITESPACE})) > 0`,
    vat_is_fine: sql<boolean>`NOT ${sd.should_have_documents}
      OR ${mb.is_general_fees}
      OR (
        ${docsVat} IS NOT NULL
        AND (
          ${ec.optional_vat} IS TRUE
          OR (${b.id} IS NOT NULL AND (
            ${b.country} IS DISTINCT FROM ${f.locality}
            OR ${b.exempt_dealer} IS TRUE
            OR ${b.optional_vat} IS TRUE
          ))
          OR ${docsVat} <> 0
        )
      )`,
    tax_category_is_fine: sql<boolean>`${mb.charge_type} IN ('PAYROLL', 'INTERNAL', 'FOREIGN_SECURITIES')
      OR ${ec.tax_category_id} IS NOT NULL`,
  });
  const reasons: [MissingChargeInfo, SQL][] = [
    [MissingChargeInfo.Counterparty, sql`NOT ${r.business_is_fine}`],
    [MissingChargeInfo.Documents, sql`NOT ${r.documents_are_fine}`],
    [MissingChargeInfo.Transactions, sql`NOT ${r.transactions_are_fine}`],
    [MissingChargeInfo.Description, sql`NOT ${r.description_is_fine}`],
    [MissingChargeInfo.Tags, sql`COALESCE(array_length(${ec.tags}, 1), 0) = 0`],
    [MissingChargeInfo.Vat, sql`NOT ${r.vat_is_fine}`],
    [MissingChargeInfo.TaxCategory, sql`NOT ${r.tax_category_is_fine}`],
  ];
  const list = sql.join(
    reasons.map(
      ([reason, missing]) => sql`CASE WHEN ${missing} THEN ${sql.raw(`'${reason}'`)} END`,
    ),
    sql`, `,
  );
  return qb
    .select({
      missing_info: sql<string[] | null>`array_remove(ARRAY[${list}]::TEXT[], NULL)`.as(
        'missing_info',
      ),
    })
    .from(sd.source)
    .crossJoinLateral(r.source)
    .where(isNotNull(f.charge_id))
    .as('mi');
}

export function missingInfoOf(
  fc: ChargeSet,
  ec: EnrichedCharges,
  dividendPaymentBusinessIds: readonly string[],
) {
  const securities = securityBusinesses();
  const mx = executions(fc);
  const mo = offsettingSecurities(fc, securities);
  const md = documentIssues(fc);
  const f = chargeFacts(fc, mx, mo, md);
  const mb = mainBusinessAndType(ec, f, securities, dividendPaymentBusinessIds);
  const b = mainBusiness;
  const mi = missingInfoList(ec, f, mb);

  return {
    ctes: [securities, mx, mo, md, f],
    missingInfo: mi.missing_info,
    join: <Q extends PgSelect>(query: Q) =>
      query
        .leftJoin(f, eq(f.charge_id, ec.id))
        .leftJoinLateral(mb, sql`TRUE`)
        .leftJoin(b, and(not(mb.business_not_required), eq(b.id, mb.main_business_id)))
        // A conditional join changes the query's type but not its selection: cast back.
        .leftJoinLateral(mi, sql`TRUE`) as unknown as Q,
  };
}
