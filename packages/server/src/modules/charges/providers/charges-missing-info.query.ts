import type { Knex } from 'knex';
import { qb } from './charges.knex.js';

/**
 * What `validateCharge` (helpers/validate.helper.ts) reports a charge as missing, worked out in SQL
 * so the charges list can filter by it. Same reasons, same order, and each step names the
 * TypeScript it mirrors. Two deliberate differences: it uses the admin context of the owner of each
 * charge (the TypeScript uses that of the request), and an invoice whose exchange rate is missing
 * counts as missing its allocation number (the TypeScript throws).
 *
 * `getChargesByFilters` adds all of this only when the missing-info filter is set: the `mi_*` CTEs
 * below, then `joinMissingInfo` on the enriched charges (`ec`). The lateral steps are raw SQL: Knex
 * has no LATERAL join. Each step ends in OFFSET 0 so Postgres computes it once; without it the
 * planner copies a step into every expression that reads it.
 */

const raw = (sql: string) => qb.raw(sql);

/** getAllSecurityBusinessIds */
const securityBusinesses = () =>
  qb.select('bs.id').from('accounter_schema.businesses_securities as bs');

/**
 * linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
 * securities of those it does when it is a securities charge (by Poalim key, else by ISIN).
 */
const executions = () =>
  qb
    .select(
      'cse.charge_id',
      raw(
        `array_remove(array_agg(DISTINCT COALESCE(by_key.business_id, by_isin.business_id)), NULL)
          AS linked_business_ids`,
      ),
    )
    .from('accounter_schema.charges_securities_executions as cse')
    .join('filtered_charges as fc', 'fc.id', 'cse.charge_id')
    .leftJoin('accounter_schema.poalim_securities_transactions as pst', join =>
      join
        .on('pst.id', 'cse.execution_id')
        .andOn('pst.owner_id', 'fc.owner_id')
        .andOn('fc.type', raw(`'FOREIGN_SECURITIES'`)),
    )
    .leftJoin('accounter_schema.security_identifiers as by_key', join =>
      join
        .on('by_key.owner_id', 'fc.owner_id')
        .andOn('by_key.identifier_type', raw(`'POALIM_SECURITY_KEY'`))
        .andOn('by_key.identifier_value', 'pst.security'),
    )
    .leftJoin('accounter_schema.security_identifiers as by_isin', join =>
      join
        .onNull('by_key.business_id')
        .andOn('by_isin.owner_id', 'fc.owner_id')
        .andOn('by_isin.identifier_type', raw(`'ISIN'`))
        .andOn('by_isin.identifier_value', raw(`NULLIF(pst.isin, '')`)),
    )
    .groupBy('cse.charge_id');

/**
 * pruneOffsettingSecurityCandidates: the securities whose trades in a charge net to zero in every
 * currency.
 */
const offsettingSecurities = () => {
  const netPerCurrency = qb
    .select('t.charge_id', 't.business_id', raw('round(sum(t.amount)::NUMERIC, 2) AS net'))
    .from('accounter_schema.transactions as t')
    .join('filtered_charges as fc', 'fc.id', 't.charge_id')
    .join('mi_security_businesses as sb', 'sb.id', 't.business_id')
    .whereRaw('t.is_fee IS NOT TRUE')
    .groupBy('t.charge_id', 't.business_id', 't.currency');
  const offsetting = qb
    .select('nets.charge_id', 'nets.business_id')
    .from(netPerCurrency.as('nets'))
    .groupBy('nets.charge_id', 'nets.business_id')
    .havingRaw('bool_and(nets.net = 0)');
  return qb
    .select('offsetting.charge_id', raw('array_agg(offsetting.business_id) AS business_ids'))
    .from(offsetting.as('offsetting'))
    .groupBy('offsetting.charge_id');
};

/** basicDocumentValidation */
const HAS_INVALID_DOCUMENT = `bool_or(NOT CASE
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
END) AS has_invalid`;

/**
 * validateDocumentAllocation, for the invoices it asks an allocation number of: the amount before
 * VAT in the local currency of the owner, at the latest rate on or before the date of the
 * document, against the bar for its year.
 */
const IS_UNDER_ALLOCATION_BAR = `COALESCE((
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
), FALSE)`;

const MISSING_ALLOCATION_NUMBER = `bool_or(
  d.type IN ('INVOICE', 'INVOICE_RECEIPT')
  AND COALESCE(d.vat_amount, 0) <> 0
  AND (
    d.date IS NULL
    OR COALESCE(d.total_amount, 0) = 0
    OR d.currency_code IS NULL
    OR (
      COALESCE(d.allocation_number, '') = ''
      AND d.date >= '2025-01-01'
      AND NOT ${IS_UNDER_ALLOCATION_BAR}
    )
  )
) AS missing_allocation_number`;

const documentProblems = () =>
  qb
    .select('d.charge_id', raw(HAS_INVALID_DOCUMENT), raw(MISSING_ALLOCATION_NUMBER))
    .from('accounter_schema.documents as d')
    .join('filtered_charges as fc', 'fc.id', 'd.charge_id')
    .join('accounter_schema.user_context as uc', 'uc.owner_id', 'fc.owner_id')
    .groupBy('d.charge_id');

/** One row per charge, so the steps below join the lot once. */
const facts = () =>
  qb
    .select(
      { charge_id: 'fc.id' },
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
      raw('mx.charge_id IS NOT NULL AS has_executions'),
      raw(`COALESCE(mx.linked_business_ids, '{}'::UUID[]) AS linked_business_ids`),
      raw(`COALESCE(mo.business_ids, '{}'::UUID[]) AS offsetting_business_ids`),
      { has_invalid_documents: 'md.has_invalid' },
      'md.missing_allocation_number',
    )
    .from('filtered_charges as fc')
    .join('accounter_schema.user_context as uc', 'uc.owner_id', 'fc.owner_id')
    .leftJoin('mi_executions as mx', 'mx.charge_id', 'fc.id')
    .leftJoin('mi_offsetting as mo', 'mo.charge_id', 'fc.id')
    .leftJoin('mi_documents as md', 'md.charge_id', 'fc.id');

/** The `mi_*` CTEs, after `filtered_charges`. */
export function withMissingInfoFacts(query: Knex.QueryBuilder) {
  return query
    .with('mi_security_businesses', securityBusinesses())
    .with('mi_executions', executions())
    .with('mi_offsetting', offsettingSecurities())
    .with('mi_documents', documentProblems())
    .with('mi_facts', facts());
}

/** getChargeBusinesses: the candidates for main counterparty. */
const CANDIDATES = `(
  SELECT
    COALESCE(ec.main_business_array, '{}'::UUID[]) AS sql_main,
    COALESCE(ec.main_business_array, '{}'::UUID[]) || ARRAY(
      SELECT unnest(f.linked_business_ids)
      EXCEPT
      SELECT unnest(COALESCE(ec.main_business_array, '{}'::UUID[]))
    ) AS candidates,
    COALESCE(ec.business_array, '{}'::UUID[]) || f.linked_business_ids AS all_business_ids,
    (SELECT COALESCE(array_agg(sb.id), '{}'::UUID[]) FROM mi_security_businesses sb) AS security_ids
  OFFSET 0
) cand`;

/**
 * pruneOffsettingSecurityCandidates: when a security carries exposure, the securities that net to
 * zero give way.
 */
const NARROWED = `CROSS JOIN LATERAL (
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
) narrowed`;

const MAIN_BUSINESS = `CROSS JOIN LATERAL (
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
) biz`;

/**
 * getChargeType / deriveChargeType. `account_array` is already distinct. Takes one binding: the
 * dividend payment businesses.
 */
const CHARGE_TYPE = `CROSS JOIN LATERAL (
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
    WHEN cardinality(array_remove(ec.account_array, NULL)) > 1 THEN 'INTERNAL'
    WHEN cand.all_business_ids && (
      ARRAY[f.dividend_withholding_tax_business_id] || ?::UUID[]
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
) ct`;

const REQUIREMENTS = `CROSS JOIN LATERAL (
  SELECT
    ct.charge_type = 'FOREIGN_SECURITIES' AND f.has_executions AS books_security_executions,
    ct.charge_type = 'FOREIGN_SECURITIES' AND biz.spans_several_securities AS is_multi_security,
    ct.charge_type IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ct.is_general_fees AS business_not_required
  OFFSET 0
) req`;

/** The main counterparty, charge type and what they require, per charge (`mb`). */
const CHARGE_PROFILE = `LEFT JOIN LATERAL (
  SELECT biz.main_business_id, ct.charge_type, ct.is_general_fees, req.*
  FROM ${CANDIDATES}
  ${NARROWED}
  ${MAIN_BUSINESS}
  ${CHARGE_TYPE}
  ${REQUIREMENTS}
) mb ON TRUE`;

const SHOULD_HAVE_DOCUMENTS = `(
  SELECT mb.charge_type NOT IN (
      'PAYROLL', 'INTERNAL', 'DIVIDEND', 'CONVERSION', 'VAT', 'CREDITCARD_BANK', 'FINANCIAL',
      'BUSINESS_TRIP', 'BANK_DEPOSIT', 'FOREIGN_SECURITIES'
    )
    AND NOT mb.is_general_fees
    AND b.no_invoices_required IS NOT TRUE
    AND ec.documents_optional_flag IS NOT TRUE AS should_have_documents
  OFFSET 0
) sd`;

/**
 * One check per reason. `description_is_fine` trims what String.prototype.trim does: whitespace
 * and line terminators.
 */
const CHECKS = `CROSS JOIN LATERAL (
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
) r`;

/** The reasons, in the order validateCharge gives them (`mi.missing_info`). */
const MISSING_INFO = `LEFT JOIN LATERAL (
  SELECT array_remove(ARRAY[
    CASE WHEN NOT r.business_is_fine THEN 'COUNTERPARTY' END,
    CASE WHEN NOT r.documents_are_fine THEN 'DOCUMENTS' END,
    CASE WHEN NOT r.transactions_are_fine THEN 'TRANSACTIONS' END,
    CASE WHEN NOT r.description_is_fine THEN 'DESCRIPTION' END,
    CASE WHEN COALESCE(array_length(ec.tags, 1), 0) = 0 THEN 'TAGS' END,
    CASE WHEN NOT r.vat_is_fine THEN 'VAT' END,
    CASE WHEN NOT r.tax_category_is_fine THEN 'TAX_CATEGORY' END
  ]::TEXT[], NULL) AS missing_info
  FROM ${SHOULD_HAVE_DOCUMENTS}
  ${CHECKS}
  WHERE f.charge_id IS NOT NULL
) mi ON TRUE`;

/** Joins `mi.missing_info` onto the enriched charges `ec`. */
export function joinMissingInfo(
  query: Knex.QueryBuilder,
  dividendPaymentBusinessIds: readonly string[],
) {
  return query
    .leftJoin('mi_facts as f', 'f.charge_id', 'ec.id')
    .joinRaw(CHARGE_PROFILE, [[...dividendPaymentBusinessIds]])
    .leftJoin('accounter_schema.businesses as b', join =>
      join.on(raw('NOT mb.business_not_required')).andOn('b.id', 'mb.main_business_id'),
    )
    .joinRaw(MISSING_INFO);
}
