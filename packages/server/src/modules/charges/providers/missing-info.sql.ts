import { sql, type Literal } from '@sequelize/core';
import { cte } from './charge-aggregates.sql.js';

/**
 * What `validateCharge` (helpers/validate.helper.ts) reports a charge as missing, worked out in SQL
 * so the charges list can filter by it. Same reasons, same order, and each step names the
 * TypeScript it mirrors. Two deliberate differences: it uses the admin context of the owner of
 * each charge (the TypeScript uses that of the request), and an invoice whose exchange rate is
 * missing counts as missing its allocation number (the TypeScript throws).
 *
 * The query adds these CTEs and joins only when the missing-info filter is set. They are fixed SQL
 * (LATERAL joins, correlated subqueries, array set operations): nothing here maps to Sequelize's
 * model API, so it stays a set of `sql` literals, split into named steps.
 */

/** getAllSecurityBusinessIds */
const securityBusinesses = sql`SELECT bs.id FROM accounter_schema.businesses_securities bs`;

/**
 * linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
 * securities of those it does when it is a securities charge (by Poalim key, else by ISIN).
 */
const executions = sql`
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
const offsetting = sql`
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
 * The amount before VAT of document `d` in the local currency of its owner, at the latest rate on
 * or before its date, is under the allocation-number bar for its year.
 */
const underAllocationBar = sql`
    COALESCE((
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

/** basicDocumentValidation, and validateDocumentAllocation for the invoices it asks an allocation number of */
const documents = sql`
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
            AND NOT ${underAllocationBar}
          )
        )
      ) AS missing_allocation_number
    FROM accounter_schema.documents d
    JOIN filtered_charges fc ON fc.id = d.charge_id
    JOIN accounter_schema.user_context uc ON uc.owner_id = fc.owner_id
    GROUP BY d.charge_id`;

/** One row per charge, so the list joins the lot once */
const facts = sql`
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

/** The CTEs the missing-info joins read; they follow `filtered_charges` and `enriched_charges`. */
export const MISSING_INFO_CTES: Literal[] = [
  cte('mi_security_businesses', securityBusinesses),
  cte('mi_executions', executions),
  cte('mi_offsetting', offsetting),
  cte('mi_documents', documents),
  cte('mi_facts', facts),
];

/**
 * getChargeBusinesses, pruneOffsettingSecurityCandidates, getChargeType: the main counterparty of
 * `ec`, its derived type, and what that type exempts it from. Each step ends in OFFSET 0 so
 * Postgres computes it once: without it the planner copies a step into every expression that reads
 * it.
 */
function mainBusiness(dividendPaymentBusinessIds: readonly string[]): Literal {
  return sql`
    SELECT biz.main_business_id, ct.charge_type, ct.is_general_fees, req.*
    FROM (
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
    ) cand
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

/** String.prototype.trim: whitespace and line terminators */
const JS_TRIMMED_CHARACTERS = sql`
  (SELECT string_agg(chr(code), '') FROM unnest(
    ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279]
    || ARRAY(SELECT generate_series(8192, 8202))
  ) code)`;

/** validateCharge: whether each requirement is met by `ec`, its facts `f`, main business `mb` / `b`. */
const missingInfo = sql`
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
        length(btrim(COALESCE(ec.user_description, ''), ${JS_TRIMMED_CHARACTERS})) > 0 AS description_is_fine,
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

/** The joins that give each enriched charge `ec` its `mi.missing_info`. */
export function missingInfoJoins(dividendPaymentBusinessIds: readonly string[]): Literal {
  return sql`
    LEFT JOIN mi_facts f ON f.charge_id = ec.id
    LEFT JOIN LATERAL (${mainBusiness(dividendPaymentBusinessIds)}) mb ON TRUE
    LEFT JOIN accounter_schema.businesses b
      ON NOT mb.business_not_required AND b.id = mb.main_business_id
    LEFT JOIN LATERAL (${missingInfo}) mi ON TRUE`;
}
