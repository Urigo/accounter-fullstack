import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql, type IDatabaseConnection } from '@pgtyped/runtime';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  accountant_status,
  charge_type,
  IBatchUpdateAccountantApprovalQuery,
  IBatchUpdateChargesParams,
  IBatchUpdateChargesQuery,
  IDeleteChargesByIdsParams,
  IDeleteChargesByIdsQuery,
  IGenerateChargeParams,
  IGenerateChargeQuery,
  IGetChargesByFiltersParams,
  IGetChargesByFiltersQuery,
  IGetChargesByFiltersResult,
  IGetChargesByIdsQuery,
  IGetChargesByMissingRequiredInfoQuery,
  IGetChargesByTransactionIdsQuery,
  IGetSimilarChargesParams,
  IGetSimilarChargesQuery,
  IUpdateAccountantApprovalParams,
  IUpdateAccountantApprovalQuery,
  IUpdateChargeParams,
  IUpdateChargeQuery,
  IUpdateChargesDescriptionAndTypeParams,
  IUpdateChargesDescriptionAndTypeQuery,
} from '../types.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';

export type ChargeRequiredWrapper<
  T extends {
    id: unknown;
    owner_id: unknown;
    is_property: unknown;
    accountant_status: unknown;
    updated_at: unknown;
    created_at: unknown;
    documents_optional_flag: unknown;
    optional_vat: unknown;
  },
> = Omit<
  T,
  | 'id'
  | 'owner_id'
  | 'is_property'
  | 'accountant_status'
  | 'updated_at'
  | 'created_at'
  | 'documents_optional_flag'
  | 'optional_vat'
> & {
  id: NonNullable<T['id']>;
  owner_id: NonNullable<T['owner_id']>;
  is_property: NonNullable<T['is_property']>;
  accountant_status: NonNullable<T['accountant_status']>;
  updated_at: NonNullable<T['updated_at']>;
  created_at: NonNullable<T['created_at']>;
  documents_optional_flag: NonNullable<T['documents_optional_flag']>;
  optional_vat: NonNullable<T['optional_vat']>;
};

const getChargesByIds = sql<IGetChargesByIdsQuery>`
    SELECT *
    FROM accounter_schema.charges
    WHERE id IN $$chargeIds;`;

const getChargesByTransactionIds = sql<IGetChargesByTransactionIdsQuery>`
    SELECT t.id AS transaction_id, c.* FROM accounter_schema.transactions t
    LEFT JOIN accounter_schema.charges c
      ON t.charge_id = c.id
    WHERE t.id IN $$transactionIds;`;

const getChargesByMissingRequiredInfo = sql<IGetChargesByMissingRequiredInfoQuery>`
    SELECT c.*
    FROM accounter_schema.charges c
    LEFT JOIN accounter_schema.charge_tags t
      ON t.charge_id = c.id
    WHERE c.user_description IS NULL
    OR t.tag_id IS NULL;`;

const updateCharge = sql<IUpdateChargeQuery>`
  UPDATE accounter_schema.charges
  SET
  user_description = COALESCE(
    $userDescription,
    user_description
  ),
  type = COALESCE(
    $type,
    type
  ),
  invoice_payment_currency_diff = COALESCE(
    $isInvoicePaymentDifferentCurrency,
    invoice_payment_currency_diff
  ),
  accountant_status = COALESCE(
    $accountantStatus,
    accountant_status
  ),
  tax_category_id = COALESCE(
    $taxCategoryId,
    tax_category_id
  ),
  optional_vat = COALESCE(
    $optionalVAT,
    optional_vat
  ),
  documents_optional_flag = COALESCE(
    $optionalDocuments,
    documents_optional_flag
  ),
  is_property = COALESCE(
    $isProperty,
    is_property
  )
  WHERE
    id = $chargeId
  RETURNING *;
`;

const batchUpdateCharges = sql<IBatchUpdateChargesQuery>`
  UPDATE accounter_schema.charges
  SET
  user_description = COALESCE(
    $userDescription,
    user_description
  ),
  type = COALESCE(
    $type,
    type
  ),
  invoice_payment_currency_diff = COALESCE(
    $isInvoicePaymentDifferentCurrency,
    invoice_payment_currency_diff
  ),
  accountant_status = COALESCE(
    $accountantStatus,
    accountant_status
  ),
  tax_category_id = COALESCE(
    $taxCategoryId,
    tax_category_id
  ),
  optional_vat = COALESCE(
    $optionalVAT,
    optional_vat
  ),
  documents_optional_flag = COALESCE(
    $optionalDocuments,
    documents_optional_flag
  ),
  is_property = COALESCE(
    $isProperty,
    is_property
  )
  WHERE
    id in $$chargeIds
  RETURNING *;
`;

/**
 * Per-charge description and type, one statement for the whole list. The three arrays are read
 * position by position; a NULL entry keeps that charge's stored value.
 */
const updateChargesDescriptionAndType = sql<IUpdateChargesDescriptionAndTypeQuery>`
  UPDATE accounter_schema.charges c
  SET
    user_description = COALESCE(u.user_description, c.user_description),
    type = COALESCE(u.type, c.type)
  FROM unnest(
    $chargeIds::uuid[],
    $userDescriptions::text[],
    $types::accounter_schema.charge_type[]
  ) AS u(id, user_description, type)
  WHERE c.id = u.id
  RETURNING c.*;
`;

const updateAccountantApproval = sql<IUpdateAccountantApprovalQuery>`
  UPDATE accounter_schema.charges
  SET
    accountant_status = $accountantStatus
  WHERE
    id = $chargeId
  RETURNING *;
`;

const batchUpdateAccountantApproval = sql<IBatchUpdateAccountantApprovalQuery>`
  UPDATE accounter_schema.charges
  SET
    accountant_status = $accountantStatus
  WHERE
    id = ANY($chargeIds::uuid[])
  RETURNING *;
`;

const generateCharge = sql<IGenerateChargeQuery>`
  INSERT INTO accounter_schema.charges (owner_id, type, accountant_status, user_description, tax_category_id, optional_vat, documents_optional_flag, is_property)
  VALUES ($ownerId, $type, $accountantStatus, $userDescription, $taxCategoryId, $optionalVAT, $optionalDocuments, $isProperty)
  RETURNING *;
`;

/**
 * Collapses a search string that is empty once trimmed to `null`.
 *
 * An empty string is not `NULL` in SQL, so it survives the `IS NOT NULL` guards and
 * degrades to `ILIKE '%%'`, which matches every non-null column. On the exclusion side
 * that drops nearly every charge; on the positive side it drops the opposite set --
 * charges whose description is `NULL` -- because they fail the `ILIKE` the others pass.
 * Either way the caller meant "no text predicate", so normalize it away.
 */
export function normalizeSearchText(text?: string | null | void): string | null {
  const trimmed = text?.trim().toLowerCase();
  return trimmed || null;
}

/**
 * The amount-matching branches compare against `amount::TEXT`, so a search term with
 * no digit in it cannot match one and only costs a scan. Thousands separators are
 * stripped so both "1,234.56" and "1234.56" match the plain stored value.
 */
export function toNumericSearchText(text: string | null): string | null {
  return text && /\d/.test(text) ? text.replaceAll(',', '') : null;
}

/**
 * The search terms go into `ILIKE '%' || term || '%'`, so a `%` or `_` the user typed would act
 * as a wildcard. Backslash is the default LIKE escape character, so escaping it and both
 * wildcards makes the term match literally.
 */
export function escapeLikePattern(text: string | null): string | null {
  return text === null ? null : text.replaceAll(/[\\%_]/g, '\\$&');
}

/**
 * The charges list (All Charges, reports, exports): every charge that passes the filters that are
 * set, one row each with the aggregates the list shows, sorted and optionally paged.
 *
 * Every filter reads `$param IS NULL OR …` (or `$flag IS NOT TRUE OR …`). Postgres plans each call
 * with its actual parameter values, so a filter that is not set folds away before planning and
 * costs nothing; the same goes for a search term that is not set, and for the missing-info steps.
 *
 * It works in four steps, each a group of CTEs:
 *
 * 1. `candidate_charges`: the filters that the charge row decides, or that ask whether a charge has
 *    a transaction, document, ledger record, tag or text match of some kind. They run before
 *    anything is aggregated, so a narrow filter keeps the aggregates small.
 * 2. `*_by_charge`: the aggregates, for the candidates only.
 * 3. `listed_charges`: one row per charge (`enriched_charges`), filtered by what needs the
 *    aggregates: counterparties, dates, income or expense, and whether its counterparty requires
 *    documents.
 * 4. `missing_info`: what `validateCharge` (helpers/validate.helper.ts) reports a charge as
 *    missing, worked out in SQL so the list can filter by it. Computed only when the `missingInfo`
 *    filter is set, and only for the listed charges.
 *
 * The `excluded*` filters drop a charge when any of its businesses, tags, accounts or texts match.
 * `excludedBusinessIds` is wrapped in COALESCE because `NULL && array` is NULL, which would also
 * drop the charges that have no businesses at all.
 *
 * Paging: `$limit` / `$offset` page the sorted result, and NULL for either means every row
 * (Postgres reads `LIMIT NULL` as no limit and `OFFSET NULL` as 0). `total_count` is
 * `COUNT(*) OVER ()`, taken before LIMIT/OFFSET: the number of matching charges.
 *
 * Note for editors: pgTyped silently truncates the generated parameter list at the first `--`
 * comment inside the closing WHERE clause. Keep comments out of the final SELECT.
 */
const getChargesByFilters = sql<IGetChargesByFiltersQuery>`
  WITH
  -- Step 1: candidates --------------------------------------------------------------------------

  -- Charges that mention the search text in their own description, in one of their transactions or
  -- documents, or in the name of a counterparty. freeTextNumeric is the term with thousands
  -- separators stripped, set only when it has a digit, and matches amounts.
  text_matches AS (
    SELECT id AS charge_id FROM accounter_schema.charges
    WHERE user_description ILIKE '%' || $freeText || '%'
    UNION
    SELECT charge_id FROM accounter_schema.transactions
    WHERE source_description ILIKE '%' || $freeText || '%'
      OR source_reference ILIKE '%' || $freeText || '%'
    UNION
    SELECT charge_id FROM accounter_schema.documents
    WHERE description ILIKE '%' || $freeText || '%'
      OR remarks ILIKE '%' || $freeText || '%'
      OR serial_number ILIKE '%' || $freeText || '%'
    UNION
    SELECT t.charge_id FROM accounter_schema.transactions t
    JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id
    WHERE fe.name ILIKE '%' || $freeText || '%'
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.creditor_id
    WHERE fe.name ILIKE '%' || $freeText || '%'
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.debtor_id
    WHERE fe.name ILIKE '%' || $freeText || '%'
    UNION
    SELECT charge_id FROM accounter_schema.transactions
    WHERE amount::TEXT ILIKE '%' || $freeTextNumeric || '%'
      OR ABS(amount)::TEXT ILIKE '%' || $freeTextNumeric || '%'
    UNION
    SELECT charge_id FROM accounter_schema.documents
    WHERE total_amount::TEXT ILIKE '%' || $freeTextNumeric || '%'
      OR ABS(total_amount)::TEXT ILIKE '%' || $freeTextNumeric || '%'
      OR vat_amount::TEXT ILIKE '%' || $freeTextNumeric || '%'
      OR ABS(vat_amount)::TEXT ILIKE '%' || $freeTextNumeric || '%'
  ),

  -- The same search for the text the charges must not mention.
  excluded_text_matches AS (
    SELECT id AS charge_id FROM accounter_schema.charges
    WHERE user_description ILIKE '%' || $excludedFreeText || '%'
    UNION
    SELECT charge_id FROM accounter_schema.transactions
    WHERE source_description ILIKE '%' || $excludedFreeText || '%'
      OR source_reference ILIKE '%' || $excludedFreeText || '%'
    UNION
    SELECT charge_id FROM accounter_schema.documents
    WHERE description ILIKE '%' || $excludedFreeText || '%'
      OR remarks ILIKE '%' || $excludedFreeText || '%'
      OR serial_number ILIKE '%' || $excludedFreeText || '%'
    UNION
    SELECT t.charge_id FROM accounter_schema.transactions t
    JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id
    WHERE fe.name ILIKE '%' || $excludedFreeText || '%'
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.creditor_id
    WHERE fe.name ILIKE '%' || $excludedFreeText || '%'
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.debtor_id
    WHERE fe.name ILIKE '%' || $excludedFreeText || '%'
    UNION
    SELECT charge_id FROM accounter_schema.transactions
    WHERE amount::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
      OR ABS(amount)::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
    UNION
    SELECT charge_id FROM accounter_schema.documents
    WHERE total_amount::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
      OR ABS(total_amount)::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
      OR vat_amount::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
      OR ABS(vat_amount)::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
  ),

  -- The existence filters are uncorrelated IN / NOT IN lists, which Postgres builds once as a hash.
  -- (A correlated EXISTS is costed as one probe per charge, and on a table without a charge_id
  -- index that estimate alone is high enough to trigger JIT compilation, which costs more than the
  -- query.) A document can have no charge, so the NOT IN lists over documents leave out NULL
  -- charge ids, as one NULL would make NOT IN drop every charge.
  candidate_charges AS MATERIALIZED (
    SELECT c.*
    FROM accounter_schema.charges c
    WHERE ($IDs::UUID[] IS NULL OR c.id = ANY ($IDs::UUID[]))
      AND ($ownerIds::UUID[] IS NULL OR c.owner_id = ANY ($ownerIds::UUID[]))
      AND ($type::accounter_schema.charge_type IS NULL OR c.type = $type)
      AND (
        $accountantStatuses::accounter_schema.accountant_status[] IS NULL
        OR c.accountant_status = ANY ($accountantStatuses::accounter_schema.accountant_status[])
      )
      AND ($freeText::TEXT IS NULL OR c.id IN (SELECT charge_id FROM text_matches))
      AND ($excludedFreeText::TEXT IS NULL OR c.id NOT IN (
        SELECT charge_id FROM excluded_text_matches WHERE charge_id IS NOT NULL
      ))
      AND ($withoutInvoice::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.documents
        WHERE charge_id IS NOT NULL AND type IN ('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE')
      ))
      AND ($withoutReceipt::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.documents
        WHERE charge_id IS NOT NULL AND type IN ('RECEIPT', 'INVOICE_RECEIPT')
      ))
      AND ($withoutDocuments::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.documents WHERE charge_id IS NOT NULL
      ))
      AND ($withOpenDocuments::BOOLEAN IS NOT TRUE OR c.id IN (
        SELECT d.charge_id FROM accounter_schema.documents d
        JOIN accounter_schema.documents_issued di ON di.id = d.id
        WHERE di.status = 'OPEN'
      ))
      AND ($withoutTransactions::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.transactions
      ))
      AND ($withoutLedger::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.ledger_records
      ))
      AND ($withMissingCounterparty::BOOLEAN IS NOT TRUE OR c.id IN (
        SELECT charge_id FROM accounter_schema.transactions WHERE business_id IS NULL
        UNION
        SELECT charge_id FROM accounter_schema.documents
        WHERE type IN ('INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_INVOICE')
          AND (creditor_id IS NULL OR debtor_id IS NULL)
      ))
      AND ($tags::UUID[] IS NULL OR c.id IN (
        SELECT charge_id FROM accounter_schema.charge_tags WHERE tag_id = ANY ($tags::UUID[])
      ))
      AND ($excludedTags::UUID[] IS NULL OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.charge_tags
        WHERE tag_id = ANY ($excludedTags::UUID[])
      ))
      AND ($withoutTags::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.charge_tags
      ))
      AND ($businessTripIds::UUID[] IS NULL OR c.id IN (
        SELECT charge_id FROM accounter_schema.business_trip_charges
        WHERE business_trip_id = ANY ($businessTripIds::UUID[])
      ))
      AND ($accountIds::UUID[] IS NULL OR c.id IN (
        SELECT charge_id FROM accounter_schema.transactions
        WHERE account_id = ANY ($accountIds::UUID[])
      ))
      AND ($excludedAccountIds::UUID[] IS NULL OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.transactions
        WHERE account_id = ANY ($excludedAccountIds::UUID[])
      ))
      -- A lower date bound, early. The exact date filters run in listed_charges, on the
      -- aggregates. A charge that passes them has at least one date of its own on or after
      -- the later of the two lower bounds, among the dates listed here, so this keeps every
      -- such charge and spares the aggregates the older ones.
      AND (GREATEST($fromAnyDate::TEXT::DATE, $fromDate::TEXT::DATE) IS NULL OR c.id IN (
        SELECT charge_id FROM accounter_schema.transactions
        WHERE event_date >= GREATEST($fromAnyDate::TEXT::DATE, $fromDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.transactions
        WHERE COALESCE(debit_date_override, debit_date)
          >= GREATEST($fromAnyDate::TEXT::DATE, $fromDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.documents
        WHERE date >= GREATEST($fromAnyDate::TEXT::DATE, $fromDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.ledger_records
        WHERE invoice_date >= GREATEST($fromAnyDate::TEXT::DATE, $fromDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.ledger_records
        WHERE value_date >= GREATEST($fromAnyDate::TEXT::DATE, $fromDate::TEXT::DATE)
        UNION ALL
        SELECT cse.charge_id FROM accounter_schema.charges_securities_executions cse
        JOIN accounter_schema.poalim_securities_transactions pst ON pst.id = cse.execution_id
        WHERE COALESCE(pst.value_date, pst.trade_date)
          >= GREATEST($fromAnyDate::TEXT::DATE, $fromDate::TEXT::DATE)
      ))
  ),

  -- Step 2: aggregates per candidate ------------------------------------------------------------

  transactions_by_charge AS (
    SELECT
      t.charge_id,
      min(t.event_date) AS min_event_date,
      max(t.event_date) AS max_event_date,
      min(COALESCE(t.debit_date_override, t.debit_date)) AS min_debit_date,
      max(COALESCE(t.debit_date_override, t.debit_date)) AS max_debit_date,
      min(COALESCE(t.debit_timestamp, t.debit_date)) AS min_debit_timestamp,
      max(COALESCE(t.debit_timestamp, t.debit_date)) AS max_debit_timestamp,
      sum(t.amount) AS event_amount,
      COALESCE(sum(t.amount) FILTER (WHERE t.is_fee IS NOT TRUE), sum(t.amount))
        AS fee_excluded_event_amount,
      COALESCE(
        array_agg(DISTINCT t.currency) FILTER (WHERE t.is_fee IS NOT TRUE),
        array_agg(DISTINCT t.currency)
      ) AS fee_excluded_currency_array,
      array_agg(DISTINCT t.currency) AS currency_array,
      array_agg(DISTINCT t.account_id) AS account_array,
      count(*) AS transactions_count,
      count(*) FILTER (
        WHERE t.business_id IS NULL OR COALESCE(t.debit_date_override, t.debit_date) IS NULL
      ) > 0 AS invalid_transactions,
      count(*) FILTER (WHERE t.business_id IS NULL) > 0 AS missing_counterparty_transactions
    FROM accounter_schema.transactions t
    JOIN candidate_charges cc ON cc.id = t.charge_id
    GROUP BY t.charge_id
  ),

  -- Amounts are signed from the side of the owner. Two conventions survive from the views this replaced.
  -- by_creditor is +1 when the owner issued the document and -1 otherwise, and by_debtor is -1 when the
  -- owner was billed and +1 otherwise. They differ only when the owner is neither side.
  -- Document amounts are DOUBLE PRECISION. They are added up as NUMERIC, so that the sum is
  -- exact and does not depend on the order Postgres reads the rows in.
  documents_by_charge AS (
    SELECT
      d.charge_id,
      min(d.date) FILTER (WHERE k.is_accountancy) AS min_event_date,
      max(d.date) FILTER (WHERE k.is_accountancy) AS max_event_date,
      min(d.date) AS min_any_event_date,
      max(d.date) AS max_any_event_date,
      sum(k.total * k.by_creditor) FILTER (WHERE k.is_invoice)::DOUBLE PRECISION
        AS invoice_event_amount,
      sum(k.vat * k.by_creditor) FILTER (WHERE k.is_invoice)::DOUBLE PRECISION
        AS invoice_vat_amount,
      sum(k.total * k.by_creditor)
        FILTER (WHERE k.is_receipt AND k.settles_with_receipt)::DOUBLE PRECISION
        AS receipt_event_amount,
      sum(k.vat * k.by_creditor)
        FILTER (WHERE k.is_receipt AND k.settles_with_receipt)::DOUBLE PRECISION
        AS receipt_vat_amount,
      sum(k.total * k.by_debtor) FILTER (WHERE k.is_invoice)::DOUBLE PRECISION
        AS js_invoice_event_amount,
      sum(k.vat * k.by_debtor) FILTER (WHERE k.is_invoice)::DOUBLE PRECISION
        AS js_invoice_vat_amount,
      sum(k.total * k.by_debtor) FILTER (WHERE k.is_receipt)::DOUBLE PRECISION
        AS js_receipt_event_amount,
      sum(k.vat * k.by_debtor) FILTER (WHERE k.is_receipt)::DOUBLE PRECISION
        AS js_receipt_vat_amount,
      sum(k.total * k.by_debtor) FILTER (WHERE d.type = 'PROFORMA')::DOUBLE PRECISION
        AS js_proforma_event_amount,
      array_agg(d.currency_code) FILTER (
        WHERE k.is_invoice OR (k.is_receipt AND k.settles_with_receipt)
      ) AS currency_array,
      array_agg(DISTINCT d.currency_code) FILTER (
        WHERE d.currency_code IS NOT NULL AND k.is_accountancy
      ) AS js_accountancy_currency_array,
      array_agg(DISTINCT d.currency_code) FILTER (
        WHERE d.currency_code IS NOT NULL AND d.type = 'PROFORMA'
      ) AS js_proforma_currency_array,
      count(*) AS documents_count,
      count(*) FILTER (WHERE k.is_invoice) AS invoices_count,
      count(*) FILTER (WHERE k.is_receipt) AS receipts_count,
      count(*) FILTER (
        WHERE d.type = 'UNPROCESSED'
          OR (k.is_accountancy AND (
            d.debtor_id IS NULL OR d.creditor_id IS NULL OR d.date IS NULL
            OR d.serial_number IS NULL OR d.vat_amount IS NULL OR d.total_amount IS NULL
            OR d.charge_id IS NULL OR d.currency_code IS NULL
          ))
      ) > 0 AS invalid_documents,
      count(*) FILTER (
        WHERE k.is_accountancy AND (d.creditor_id IS NULL OR d.debtor_id IS NULL)
      ) > 0 AS missing_counterparty_documents,
      COALESCE(bool_or(di.status = 'OPEN'), FALSE) AS open_docs_flag
    FROM accounter_schema.documents d
    JOIN candidate_charges cc ON cc.id = d.charge_id
    -- The counterparty is whichever side of the document is not the owner. An equality (not an
    -- OR of the two cases) lets Postgres hash- or index-join it.
    LEFT JOIN accounter_schema.businesses counterparty ON counterparty.id = CASE
      WHEN d.creditor_id = cc.owner_id THEN d.debtor_id
      WHEN d.debtor_id = cc.owner_id THEN d.creditor_id
    END
    LEFT JOIN accounter_schema.documents_issued di ON di.id = d.id
    CROSS JOIN LATERAL (
      SELECT
        d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE') AS is_invoice,
        d.type IN ('RECEIPT', 'INVOICE_RECEIPT') AS is_receipt,
        d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_INVOICE') AS is_accountancy,
        counterparty.can_settle_with_receipt = TRUE AS settles_with_receipt,
        CASE WHEN d.creditor_id = cc.owner_id THEN 1 ELSE -1 END AS by_creditor,
        CASE WHEN d.debtor_id = cc.owner_id THEN -1 ELSE 1 END AS by_debtor,
        d.total_amount::NUMERIC AS total,
        d.vat_amount::NUMERIC AS vat
    ) k
    GROUP BY d.charge_id
  ),

  -- Every business a charge touches, other than its owner: transaction counterparties, both sides
  -- of its documents, ledger and misc-expense entities. main_business_array leaves out fees, which
  -- the ledger and misc expenses count as.
  businesses_by_charge AS (
    SELECT
      touched.charge_id,
      array_remove(array_agg(DISTINCT touched.business_id), touched.owner_id) AS business_array,
      array_remove(
        COALESCE(
          array_agg(DISTINCT touched.business_id) FILTER (WHERE touched.is_fee IS NOT TRUE),
          '{}'::UUID[]
        ),
        touched.owner_id
      ) AS filtered_business_array
    FROM (
      SELECT t.charge_id, cc.owner_id, t.business_id, t.is_fee
      FROM accounter_schema.transactions t
      JOIN candidate_charges cc ON cc.id = t.charge_id
      UNION
      SELECT d.charge_id, cc.owner_id, unnest(ARRAY[d.creditor_id, d.debtor_id]), FALSE
      FROM accounter_schema.documents d
      JOIN candidate_charges cc ON cc.id = d.charge_id
      UNION
      SELECT
        lr.charge_id,
        cc.owner_id,
        unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2]),
        TRUE
      FROM accounter_schema.ledger_records lr
      JOIN candidate_charges cc ON cc.id = lr.charge_id
      UNION
      SELECT me.charge_id, cc.owner_id, unnest(ARRAY[me.creditor_id, me.debtor_id]), TRUE
      FROM accounter_schema.misc_expenses me
      JOIN candidate_charges cc ON cc.id = me.charge_id
    ) touched (charge_id, owner_id, business_id, is_fee)
    WHERE touched.business_id IS NOT NULL
    GROUP BY touched.charge_id, touched.owner_id
  ),

  ledger_by_charge AS (
    SELECT
      lr.charge_id,
      count(DISTINCT lr.id) AS ledger_count,
      array_remove(array_agg(DISTINCT entity), NULL) AS ledger_financial_entities,
      min(lr.value_date) AS min_value_date,
      max(lr.value_date) AS max_value_date,
      min(lr.invoice_date) AS min_invoice_date,
      max(lr.invoice_date) AS max_invoice_date
    FROM accounter_schema.ledger_records lr
    JOIN candidate_charges cc ON cc.id = lr.charge_id
    CROSS JOIN LATERAL unnest(
      ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2]
    ) entity
    GROUP BY lr.charge_id
  ),

  tags_by_charge AS (
    SELECT ct.charge_id, array_agg(ct.tag_id) AS tags_array
    FROM accounter_schema.charge_tags ct
    JOIN candidate_charges cc ON cc.id = ct.charge_id
    GROUP BY ct.charge_id
  ),

  -- Securities executions a charge books directly (stock distributions) carry its only dates
  -- until a ledger is generated for it.
  securities_executions_by_charge AS (
    SELECT
      cse.charge_id,
      min(COALESCE(pst.value_date, pst.trade_date)) AS min_date,
      max(COALESCE(pst.value_date, pst.trade_date)) AS max_date
    FROM accounter_schema.charges_securities_executions cse
    JOIN candidate_charges cc ON cc.id = cse.charge_id
    JOIN accounter_schema.poalim_securities_transactions pst ON pst.id = cse.execution_id
    GROUP BY cse.charge_id
  ),

  years_of_relevance AS (
    SELECT cs.charge_id, array_agg(cs.year_of_relevance) AS years_of_relevance
    FROM accounter_schema.charge_spread cs
    JOIN candidate_charges cc ON cc.id = cs.charge_id
    GROUP BY cs.charge_id
  ),

  -- Step 3: one row per charge, and the filters that need the aggregates ------------------------

  enriched_charges AS (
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
        END::NUMERIC,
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
      -- Enum arrays go out as TEXT[]: node-postgres has no parser for an array of the custom
      -- accounter_schema.currency type, and would hand JS the raw array literal.
      tbc.fee_excluded_currency_array::TEXT[] AS transactions_fee_excluded_currencies,
      tbc.event_amount AS transactions_event_amount,
      CASE WHEN array_length(tbc.currency_array, 1) = 1 THEN tbc.currency_array[1] END
        AS transactions_currency,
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
      CASE WHEN array_length(dbc.currency_array, 1) = 1 THEN dbc.currency_array[1] END
        AS documents_currency,
      dbc.invoices_count,
      dbc.receipts_count,
      dbc.documents_count,
      dbc.invalid_documents,
      dbc.open_docs_flag,
      bbc.business_array,
      bbc.filtered_business_array AS main_business_array,
      b.id AS business_id,
      COALESCE(b.can_settle_with_receipt, FALSE) AS can_settle_with_receipt,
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
      COALESCE(b.no_invoices_required, FALSE) AS no_invoices_required,
      c.documents_optional_flag
    FROM candidate_charges c
    LEFT JOIN transactions_by_charge tbc ON tbc.charge_id = c.id
    LEFT JOIN documents_by_charge dbc ON dbc.charge_id = c.id
    LEFT JOIN businesses_by_charge bbc ON bbc.charge_id = c.id
    -- the main counterparty, when there is exactly one
    LEFT JOIN accounter_schema.businesses b
      ON array_length(bbc.filtered_business_array, 1) = 1
      AND b.id = bbc.filtered_business_array[1]
    LEFT JOIN accounter_schema.business_tax_category_match tcm
      ON tcm.business_id = b.id AND tcm.owner_id = c.owner_id
    LEFT JOIN tags_by_charge tgc ON tgc.charge_id = c.id
    LEFT JOIN accounter_schema.business_trip_charges btc ON btc.charge_id = c.id
    LEFT JOIN ledger_by_charge lbc ON lbc.charge_id = c.id
    LEFT JOIN securities_executions_by_charge sebc ON sebc.charge_id = c.id
    LEFT JOIN years_of_relevance y ON y.charge_id = c.id
  ),

  listed_charges AS (
    SELECT ec.*
    FROM enriched_charges ec
    WHERE ($businessIds::UUID[] IS NULL OR ec.business_array && $businessIds::UUID[])
      AND (
        $excludedBusinessIds::UUID[] IS NULL
        OR NOT COALESCE(ec.business_array && $excludedBusinessIds::UUID[], FALSE)
      )
      AND ($fromDate::TEXT IS NULL OR COALESCE(
        ec.documents_min_date, ec.transactions_min_event_date, ec.securities_executions_min_date
      ) >= $fromDate::DATE)
      AND ($toDate::TEXT IS NULL OR COALESCE(
        ec.documents_max_date, ec.transactions_max_event_date, ec.securities_executions_max_date
      ) <= $toDate::DATE)
      AND ($fromAnyDate::TEXT IS NULL OR GREATEST(
        ec.documents_max_date, ec.transactions_max_event_date, ec.transactions_max_debit_date,
        ec.ledger_max_invoice_date, ec.ledger_max_value_date, ec.securities_executions_max_date
      ) >= $fromAnyDate::DATE)
      AND ($toAnyDate::TEXT IS NULL OR LEAST(
        ec.documents_min_date, ec.transactions_min_event_date, ec.transactions_min_debit_date,
        ec.ledger_min_invoice_date, ec.ledger_min_value_date, ec.securities_executions_min_date
      ) <= $toAnyDate::DATE)
      AND CASE $chargeType::TEXT
        WHEN 'ALL' THEN TRUE
        WHEN 'INCOME' THEN ec.transactions_event_amount > 0
        WHEN 'EXPENSE' THEN ec.transactions_event_amount <= 0
        ELSE FALSE
      END
      AND ($withoutReceipt::BOOLEAN IS NOT TRUE OR ec.no_invoices_required IS FALSE)
  ),

  -- Step 4: missing info, only when the filter is set -------------------------------------------
  -- Same reasons in the same order as validateCharge, and each CTE names the TypeScript it mirrors.
  -- Two deliberate differences: it uses the admin context of the owner of each charge (the TypeScript
  -- uses that of the request), and an invoice whose exchange rate is missing counts as missing its
  -- allocation number (the TypeScript throws). The OFFSET 0 subqueries make Postgres compute each
  -- step once, as without them the planner copies a step into every expression that reads it.

  -- getAllSecurityBusinessIds
  mi_security_businesses AS (
    SELECT bs.id FROM accounter_schema.businesses_securities bs
    WHERE $missingInfo::TEXT[] IS NOT NULL
  ),

  -- linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
  -- securities of those it does when it is a securities charge (by Poalim key, else by ISIN)
  mi_executions AS (
    SELECT
      cse.charge_id,
      array_remove(
        array_agg(DISTINCT COALESCE(by_key.business_id, by_isin.business_id)),
        NULL
      ) AS linked_business_ids
    FROM accounter_schema.charges_securities_executions cse
    JOIN listed_charges lc ON lc.id = cse.charge_id
    LEFT JOIN accounter_schema.poalim_securities_transactions pst
      ON pst.id = cse.execution_id
      AND pst.owner_id = lc.owner_id
      AND lc.type = 'FOREIGN_SECURITIES'
    LEFT JOIN accounter_schema.security_identifiers by_key
      ON by_key.owner_id = lc.owner_id
      AND by_key.identifier_type = 'POALIM_SECURITY_KEY'
      AND by_key.identifier_value = pst.security
    LEFT JOIN accounter_schema.security_identifiers by_isin
      ON by_key.business_id IS NULL
      AND by_isin.owner_id = lc.owner_id
      AND by_isin.identifier_type = 'ISIN'
      AND by_isin.identifier_value = NULLIF(pst.isin, '')
    WHERE $missingInfo::TEXT[] IS NOT NULL
    GROUP BY cse.charge_id
  ),

  -- pruneOffsettingSecurityCandidates: the securities whose trades in a charge net to zero in
  -- every currency
  mi_offsetting AS (
    SELECT offsetting.charge_id, array_agg(offsetting.business_id) AS business_ids
    FROM (
      SELECT nets.charge_id, nets.business_id
      FROM (
        SELECT t.charge_id, t.business_id, round(sum(t.amount)::NUMERIC, 2) AS net
        FROM accounter_schema.transactions t
        JOIN listed_charges lc ON lc.id = t.charge_id
        JOIN mi_security_businesses sb ON sb.id = t.business_id
        WHERE t.is_fee IS NOT TRUE
        GROUP BY t.charge_id, t.business_id, t.currency
      ) nets
      GROUP BY nets.charge_id, nets.business_id
      HAVING bool_and(nets.net = 0)
    ) offsetting
    GROUP BY offsetting.charge_id
  ),

  -- basicDocumentValidation, and validateDocumentAllocation for the invoices it asks an
  -- allocation number of
  mi_documents AS (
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
            -- the amount before VAT in the local currency of the owner, at the latest rate on or
            -- before the date of the document, against the bar for its year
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
      ) AS missing_allocation_number,
      -- isZeroAmountDocument: a document totalling exactly zero
      bool_and(COALESCE(d.total_amount = 0, FALSE)) AS all_zero_amount
    FROM accounter_schema.documents d
    JOIN listed_charges lc ON lc.id = d.charge_id
    JOIN accounter_schema.user_context uc ON uc.owner_id = lc.owner_id
    WHERE $missingInfo::TEXT[] IS NOT NULL
    GROUP BY d.charge_id
  ),

  -- One row per charge: the admin context of its owner and the facts above
  mi_facts AS (
    SELECT
      lc.id AS charge_id,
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
      md.missing_allocation_number,
      md.all_zero_amount AS has_only_zero_amount_documents
    FROM listed_charges lc
    JOIN accounter_schema.user_context uc ON uc.owner_id = lc.owner_id
    LEFT JOIN mi_executions mx ON mx.charge_id = lc.id
    LEFT JOIN mi_offsetting mo ON mo.charge_id = lc.id
    LEFT JOIN mi_documents md ON md.charge_id = lc.id
    WHERE $missingInfo::TEXT[] IS NOT NULL
  ),

  missing_info AS (
    SELECT
      lc.id AS charge_id,
      array_remove(ARRAY[
        CASE WHEN NOT r.business_is_fine THEN 'COUNTERPARTY' END,
        CASE WHEN NOT r.documents_are_fine THEN 'DOCUMENTS' END,
        CASE WHEN NOT r.transactions_are_fine THEN 'TRANSACTIONS' END,
        CASE WHEN NOT r.description_is_fine THEN 'DESCRIPTION' END,
        CASE WHEN COALESCE(array_length(lc.tags, 1), 0) = 0 THEN 'TAGS' END,
        CASE WHEN NOT r.vat_is_fine THEN 'VAT' END,
        CASE WHEN NOT r.tax_category_is_fine THEN 'TAX_CATEGORY' END
      ]::TEXT[], NULL) AS missing_info
    FROM listed_charges lc
    JOIN mi_facts f ON f.charge_id = lc.id
    -- getChargeBusinesses: the candidates for main counterparty
    CROSS JOIN LATERAL (
      SELECT
        COALESCE(lc.main_business_array, '{}'::UUID[]) AS sql_main,
        COALESCE(lc.main_business_array, '{}'::UUID[]) || ARRAY(
          SELECT unnest(f.linked_business_ids)
          EXCEPT
          SELECT unnest(COALESCE(lc.main_business_array, '{}'::UUID[]))
        ) AS candidates,
        COALESCE(lc.business_array, '{}'::UUID[]) || f.linked_business_ids AS all_business_ids,
        (SELECT COALESCE(array_agg(sb.id), '{}'::UUID[]) FROM mi_security_businesses sb)
          AS security_ids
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
            lc.business_id,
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
      SELECT COALESCE(lc.type, CASE
        WHEN lc.business_trip_id IS NOT NULL THEN 'BUSINESS_TRIP'
        WHEN f.bank_deposit_business_id IS NOT NULL
          AND (biz.main_business_id = f.bank_deposit_business_id
               OR f.bank_deposit_business_id = ANY (cand.all_business_ids)) THEN 'BANK_DEPOSIT'
        WHEN biz.main_business_id = ANY (cand.security_ids)
          OR cand.all_business_ids && cand.security_ids
          OR lower(f.securities_context ->> 'foreignSecuritiesBusinessId')
            = ANY ((cand.all_business_ids || biz.main_business_id)::TEXT[])
          THEN 'FOREIGN_SECURITIES'
        -- account_array is already distinct
        WHEN cardinality(array_remove(lc.account_array, NULL)) > 1 THEN 'INTERNAL'
        WHEN cand.all_business_ids && (
          ARRAY[f.dividend_withholding_tax_business_id] || $dividendPaymentBusinessIds::UUID[]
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
      COALESCE(lc.tax_category_id = f.general_fee_tax_category_id, FALSE) AS is_general_fees
      OFFSET 0
    ) ct
    CROSS JOIN LATERAL (
      SELECT
        ct.charge_type = 'FOREIGN_SECURITIES' AND f.has_executions AS books_security_executions,
        ct.charge_type = 'FOREIGN_SECURITIES' AND biz.spans_several_securities AS is_multi_security,
        ct.charge_type IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ct.is_general_fees
          AS business_not_required
      OFFSET 0
    ) req
    LEFT JOIN accounter_schema.businesses b
      ON NOT req.business_not_required AND b.id = biz.main_business_id
    CROSS JOIN LATERAL (
      SELECT ct.charge_type NOT IN (
          'PAYROLL', 'INTERNAL', 'DIVIDEND', 'CONVERSION', 'VAT', 'CREDITCARD_BANK', 'FINANCIAL',
          'BUSINESS_TRIP', 'BANK_DEPOSIT', 'FOREIGN_SECURITIES'
        )
        AND NOT ct.is_general_fees
        AND b.no_invoices_required IS NOT TRUE
        AND lc.documents_optional_flag IS NOT TRUE AS should_have_documents
      OFFSET 0
    ) sd
    CROSS JOIN LATERAL (
      SELECT
        req.business_not_required
          OR b.id IS NOT NULL
          OR (req.books_security_executions AND biz.main_business_id IS NULL)
          OR req.is_multi_security AS business_is_fine,
        NOT sd.should_have_documents
          OR (
            f.has_invalid_documents IS NOT TRUE
            AND (
              COALESCE(lc.invoices_count, 0) > 0
              OR (b.can_settle_with_receipt IS TRUE AND COALESCE(lc.receipts_count, 0) > 0)
            )
            AND f.missing_allocation_number IS NOT TRUE
          ) AS documents_are_fine,
        ct.charge_type = 'FINANCIAL'
          -- documents that all total zero leave nothing to pay
          OR (COALESCE(lc.transactions_count, 0) = 0 AND f.has_only_zero_amount_documents IS TRUE)
          -- isSettledByMiscExpenses: misc expenses that leave the counterparty at zero in the
          -- stored ledger, in local currency, settle the charge without a transaction
          OR (
            COALESCE(lc.transactions_count, 0) = 0
            AND EXISTS (
              SELECT 1 FROM accounter_schema.misc_expenses me WHERE me.charge_id = lc.id
            )
            AND COALESCE((
              SELECT abs(sum(side.amount)) < 0.005
              FROM accounter_schema.ledger_records lr
              CROSS JOIN LATERAL (VALUES
                (lr.debit_entity1, lr.debit_local_amount1::NUMERIC),
                (lr.debit_entity2, lr.debit_local_amount2::NUMERIC),
                (lr.credit_entity1, -(lr.credit_local_amount1::NUMERIC)),
                (lr.credit_entity2, -(lr.credit_local_amount2::NUMERIC))
              ) side (entity_id, amount)
              WHERE lr.charge_id = lc.id AND side.entity_id = biz.main_business_id
            ), FALSE)
          )
          OR (
            (COALESCE(lc.transactions_count, 0) >= 1 OR req.books_security_executions)
            AND lc.invalid_transactions IS NOT TRUE
          ) AS transactions_are_fine,
        -- String.prototype.trim: whitespace and line terminators
        length(btrim(
          COALESCE(lc.user_description, ''),
          (SELECT string_agg(chr(code), '') FROM unnest(
            ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279]
            || ARRAY(SELECT generate_series(8192, 8202))
          ) code)
        )) > 0 AS description_is_fine,
        NOT sd.should_have_documents
          OR ct.is_general_fees
          OR (
            COALESCE(lc.documents_invoice_vat_amount, lc.documents_receipt_vat_amount) IS NOT NULL
            AND (
              lc.optional_vat IS TRUE
              OR (b.id IS NOT NULL AND (
                b.country IS DISTINCT FROM f.locality
                OR b.exempt_dealer IS TRUE
                OR b.optional_vat IS TRUE
              ))
              OR COALESCE(lc.documents_invoice_vat_amount, lc.documents_receipt_vat_amount) <> 0
            )
          ) AS vat_is_fine,
        ct.charge_type IN ('PAYROLL', 'INTERNAL', 'FOREIGN_SECURITIES')
          OR lc.tax_category_id IS NOT NULL AS tax_category_is_fine
      OFFSET 0
    ) r
    WHERE $missingInfo::TEXT[] IS NOT NULL
  )

  SELECT
    lc.*,
    ABS(lc.event_amount) AS abs_event_amount,
    COUNT(*) OVER () AS total_count,
    mi.missing_info
  FROM listed_charges lc
  LEFT JOIN missing_info mi ON mi.charge_id = lc.id
  WHERE $missingInfo::TEXT[] IS NULL OR mi.missing_info && $missingInfo::TEXT[]
  ORDER BY
    CASE WHEN $sortColumn = 'event_date' AND $asc = TRUE THEN (
      COALESCE(lc.transactions_min_debit_date, lc.transactions_min_event_date, lc.documents_min_date, lc.ledger_min_value_date, lc.ledger_min_invoice_date, lc.securities_executions_min_date),
      COALESCE(lc.documents_min_date, lc.transactions_min_event_date),
      lc.id
    ) END ASC,
    CASE WHEN $sortColumn = 'event_date' AND $asc = FALSE THEN (
      COALESCE(lc.transactions_min_debit_date, lc.transactions_min_event_date, lc.documents_min_date, lc.ledger_min_value_date, lc.ledger_min_invoice_date, lc.securities_executions_min_date),
      COALESCE(lc.documents_min_date, lc.transactions_min_event_date),
      lc.id
    ) END DESC,
    CASE WHEN $sortColumn = 'event_amount' AND $asc = TRUE THEN (lc.event_amount, lc.id) END ASC,
    CASE WHEN $sortColumn = 'event_amount' AND $asc = FALSE THEN (lc.event_amount, lc.id) END DESC,
    CASE WHEN $sortColumn = 'abs_event_amount' AND $asc = TRUE THEN ABS(lc.event_amount::DECIMAL) END ASC,
    CASE WHEN $sortColumn = 'abs_event_amount' AND $asc = FALSE THEN ABS(lc.event_amount::DECIMAL) END DESC,
    lc.id
  LIMIT $limit OFFSET $offset;
`;

/**
 * The owner's charges that have the same main counterparty as the given one ($businessId), or
 * exactly the same set of counterparties ($businessArray), newest first. Optionally only those
 * missing tags or a description, or whose tags or description differ from the given ones.
 *
 * Unlike the charges list, misc expenses do not count as counterparties here, and only what the
 * match and the order read is aggregated.
 */
const getSimilarCharges = sql<IGetSimilarChargesQuery>`
  WITH
  -- Every match touches businessId or one of businessArray, so the charges that
  -- touch none of them are left out before anything is aggregated. The exception is an empty
  -- businessArray, which matches the charges whose only counterparty is the owner.
  touching_charges AS (
    SELECT t.charge_id FROM accounter_schema.transactions t
    WHERE t.business_id = ANY (ARRAY[$businessId::UUID] || $businessArray::UUID[])
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    WHERE d.creditor_id = ANY (ARRAY[$businessId::UUID] || $businessArray::UUID[])
      OR d.debtor_id = ANY (ARRAY[$businessId::UUID] || $businessArray::UUID[])
    UNION
    SELECT lr.charge_id FROM accounter_schema.ledger_records lr
    WHERE lr.credit_entity1 = ANY (ARRAY[$businessId::UUID] || $businessArray::UUID[])
      OR lr.credit_entity2 = ANY (ARRAY[$businessId::UUID] || $businessArray::UUID[])
      OR lr.debit_entity1 = ANY (ARRAY[$businessId::UUID] || $businessArray::UUID[])
      OR lr.debit_entity2 = ANY (ARRAY[$businessId::UUID] || $businessArray::UUID[])
  ),

  owner_charges AS (
    SELECT c.*
    FROM accounter_schema.charges c
    WHERE c.owner_id = $ownerId
      AND (cardinality($businessArray::UUID[]) = 0 OR c.id IN (SELECT charge_id FROM touching_charges))
      AND ($withMissingDescription::BOOLEAN IS NOT TRUE OR c.user_description IS NULL)
      AND (
        $descriptionDifferentThan::TEXT IS NULL
        OR c.user_description IS DISTINCT FROM $descriptionDifferentThan
      )
      AND ($withMissingTags::BOOLEAN IS NOT TRUE OR NOT EXISTS (
        SELECT 1 FROM accounter_schema.charge_tags ct WHERE ct.charge_id = c.id
      ))
  ),

  -- Every business a charge touches other than its owner, and the same without fees (its main
  -- counterparties)
  businesses_by_charge AS (
    SELECT
      touched.charge_id,
      array_remove(array_agg(DISTINCT touched.business_id), touched.owner_id) AS business_array,
      array_remove(
        COALESCE(
          array_agg(DISTINCT touched.business_id) FILTER (WHERE touched.is_fee IS NOT TRUE),
          '{}'::UUID[]
        ),
        touched.owner_id
      ) AS filtered_business_array
    FROM (
      SELECT t.charge_id, oc.owner_id, t.business_id, t.is_fee
      FROM accounter_schema.transactions t
      JOIN owner_charges oc ON oc.id = t.charge_id
      UNION
      SELECT d.charge_id, oc.owner_id, unnest(ARRAY[d.creditor_id, d.debtor_id]), FALSE
      FROM accounter_schema.documents d
      JOIN owner_charges oc ON oc.id = d.charge_id
      UNION
      SELECT
        lr.charge_id,
        oc.owner_id,
        unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2]),
        TRUE
      FROM accounter_schema.ledger_records lr
      JOIN owner_charges oc ON oc.id = lr.charge_id
    ) touched (charge_id, owner_id, business_id, is_fee)
    WHERE touched.business_id IS NOT NULL
    GROUP BY touched.charge_id, touched.owner_id
  ),

  tags_by_charge AS (
    SELECT ct.charge_id, array_agg(ct.tag_id) AS tags_array
    FROM accounter_schema.charge_tags ct
    JOIN owner_charges oc ON oc.id = ct.charge_id
    GROUP BY ct.charge_id
  ),

  -- The earliest dates, which the order reads
  transaction_dates AS (
    SELECT
      t.charge_id,
      min(t.event_date) AS min_event_date,
      min(COALESCE(t.debit_date_override, t.debit_date)) AS min_debit_date
    FROM accounter_schema.transactions t
    JOIN owner_charges oc ON oc.id = t.charge_id
    GROUP BY t.charge_id
  ),
  document_dates AS (
    SELECT
      d.charge_id,
      COALESCE(
        min(d.date) FILTER (
          WHERE d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_INVOICE')
        ),
        min(d.date)
      ) AS min_date
    FROM accounter_schema.documents d
    JOIN owner_charges oc ON oc.id = d.charge_id
    GROUP BY d.charge_id
  ),
  ledger_dates AS (
    SELECT
      lr.charge_id,
      min(lr.value_date) AS min_value_date,
      min(lr.invoice_date) AS min_invoice_date
    FROM accounter_schema.ledger_records lr
    JOIN owner_charges oc ON oc.id = lr.charge_id
    GROUP BY lr.charge_id
  )

  SELECT c.*
  FROM owner_charges c
  LEFT JOIN businesses_by_charge bbc ON bbc.charge_id = c.id
  LEFT JOIN accounter_schema.businesses b
    ON array_length(bbc.filtered_business_array, 1) = 1
    AND b.id = bbc.filtered_business_array[1]
  LEFT JOIN tags_by_charge tgc ON tgc.charge_id = c.id
  LEFT JOIN transaction_dates td ON td.charge_id = c.id
  LEFT JOIN document_dates dd ON dd.charge_id = c.id
  LEFT JOIN ledger_dates ld ON ld.charge_id = c.id
  WHERE (
      b.id = $businessId
      OR (bbc.business_array @> $businessArray::UUID[] AND bbc.business_array <@ $businessArray::UUID[])
    )
    AND (
      $tagsDifferentThan::UUID[] IS NULL
      OR NOT (
        COALESCE(tgc.tags_array, '{}'::UUID[]) @> $tagsDifferentThan::UUID[]
        AND COALESCE(tgc.tags_array, '{}'::UUID[]) <@ $tagsDifferentThan::UUID[]
      )
    )
  ORDER BY (
    COALESCE(dd.min_date, td.min_debit_date, td.min_event_date, ld.min_value_date, ld.min_invoice_date),
    COALESCE(td.min_event_date, dd.min_date),
    c.id
  ) DESC;
`;

/**
 * The charges list's filters. A filter that is unset (undefined, null, or an empty list) is
 * ignored; see `getChargesByFilters` for what each one keeps.
 */
export interface ChargesListFilters {
  IDs?: readonly (string | null | undefined)[] | null;
  ownerIds?: readonly (string | null | undefined)[] | null;
  businessIds?: readonly string[] | null;
  excludedBusinessIds?: readonly string[] | null;
  tags?: readonly string[] | null;
  excludedTags?: readonly string[] | null;
  businessTripIds?: readonly string[] | null;
  accountIds?: readonly string[] | null;
  excludedAccountIds?: readonly string[] | null;
  accountantStatuses?: readonly accountant_status[] | null;
  /** Charges missing any of these, as validateCharge reports them. */
  missingInfo?: readonly MissingChargeInfo[] | null;
  type?: charge_type | null;
  /** 'ALL' (the default), 'INCOME' or 'EXPENSE', by the sum of the charge's transactions */
  chargeType?: string | null;
  fromDate?: TimelessDateString | null;
  toDate?: TimelessDateString | null;
  fromAnyDate?: string | null;
  toAnyDate?: string | null;
  freeText?: string | null;
  excludedFreeText?: string | null;
  withoutInvoice?: boolean | null;
  withoutReceipt?: boolean | null;
  withoutDocuments?: boolean | null;
  withOpenDocuments?: boolean | null;
  withoutTransactions?: boolean | null;
  withoutLedger?: boolean | null;
  withoutTags?: boolean | null;
  withMissingCounterparty?: boolean | null;
  sortColumn?: 'event_date' | 'event_amount' | 'abs_event_amount' | null;
  asc?: boolean | null;
  limit?: number | null;
  offset?: number | null;
}

/** The list as given, or null when it has no entries. */
function listOrNull<T>(list?: readonly T[] | null): T[] | null {
  return list?.length ? [...list] : null;
}

/** The list as given, or null when it has no truthy entry. */
function idsOrNull<T>(list?: readonly T[] | null): T[] | null {
  return list?.some(Boolean) ? [...list] : null;
}

const deleteChargesByIds = sql<IDeleteChargesByIdsQuery>`
    DELETE FROM accounter_schema.charges
    WHERE id IN $$chargeIds;`;
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private auth: ChargesAuthorizationProvider,
  ) {}

  private async batchChargesByIds(ids: readonly string[]) {
    const charges = await getChargesByIds.run(
      {
        chargeIds: ids,
      },
      this.db,
    );
    return ids.map(id => charges.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    const charges = await getChargesByTransactionIds.run(
      {
        transactionIds,
      },
      this.db,
    );
    charges.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => charges.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    return getChargesByMissingRequiredInfo.run(undefined, this.db).then(charges =>
      charges.map(c => {
        this.getChargeByIdLoader.prime(c.id, c);
        return c;
      }),
    );
  }

  public async updateCharge(params: IUpdateChargeParams) {
    await this.auth.canWriteCharge();

    if (params.chargeId) {
      this.invalidateCharge(params.chargeId);
    }
    return updateCharge.run(params, this.db).then(([newCharge]) => {
      if (newCharge) {
        this.invalidateCharge(newCharge.id);
        this.getChargeByIdLoader.prime(newCharge.id, newCharge);
      }
      return newCharge;
    });
  }

  public async batchUpdateCharges(params: IBatchUpdateChargesParams) {
    await this.auth.canWriteCharge();

    params.chargeIds.map(chargeId => {
      if (chargeId) {
        this.invalidateCharge(chargeId);
      }
    });
    const charges = await batchUpdateCharges.run(params, this.db);
    charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
    return charges;
  }

  /**
   * Sets each listed charge's own description and/or type. `chargeIds`, `userDescriptions` and
   * `types` are parallel arrays; a null entry leaves that field as it is. Returns the charges that
   * exist (and that the caller may see); a missing id simply has no row.
   */
  public async updateChargesDescriptionAndType(params: {
    chargeIds: string[];
    userDescriptions: Array<string | null>;
    types: Array<charge_type | null>;
  }) {
    await this.auth.canWriteCharge();

    for (const chargeId of params.chargeIds) {
      this.invalidateCharge(chargeId);
    }
    // pgtyped types array elements as non-null, but `pg` sends a JS null element as SQL NULL,
    // which is exactly the "keep this field" the query's COALESCE reads.
    const charges = await updateChargesDescriptionAndType.run(
      params as IUpdateChargesDescriptionAndTypeParams,
      this.db,
    );
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    const [newCharge] = await updateAccountantApproval.run(params, this.db);
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  /** Sets one accountant status on every given charge, in one statement. */
  public async batchUpdateAccountantApproval(params: {
    chargeIds: string[];
    accountantStatus: accountant_status;
  }) {
    await this.auth.canWriteCharge();

    for (const chargeId of params.chargeIds) {
      this.invalidateCharge(chargeId);
    }
    const charges = await batchUpdateAccountantApproval.run(params, this.db);
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async generateCharge(params: IGenerateChargeParams, dbConnection?: IDatabaseConnection) {
    await this.auth.canWriteCharge();

    const fullParams = {
      isProperty: false,
      userDescription: null,
      optionalVAT: false,
      optionalDocuments: false,
      accountantStatus: 'UNAPPROVED' as accountant_status,
      ...params,
    };
    const [newCharge] = await generateCharge.run(fullParams, dbConnection ?? this.db);
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public getChargesByFilters(filters: ChargesListFilters) {
    // Normalized here rather than at the callers: several resolvers build these filters, and this
    // is the one place in front of the SQL.
    const freeText = normalizeSearchText(filters.freeText);
    const excludedFreeText = normalizeSearchText(filters.excludedFreeText);

    const params: IGetChargesByFiltersParams = {
      // pg sends a missing entry as NULL, which matches no charge, as the old IN list did.
      IDs: listOrNull(filters.IDs) as string[] | null,
      ownerIds: idsOrNull(filters.ownerIds) as string[] | null,
      businessIds: idsOrNull(filters.businessIds),
      excludedBusinessIds: idsOrNull(filters.excludedBusinessIds),
      tags: listOrNull(filters.tags),
      excludedTags: listOrNull(filters.excludedTags),
      businessTripIds: idsOrNull(filters.businessTripIds),
      accountIds: idsOrNull(filters.accountIds),
      excludedAccountIds: idsOrNull(filters.excludedAccountIds),
      accountantStatuses: listOrNull(filters.accountantStatuses),
      missingInfo: listOrNull(filters.missingInfo),
      type: filters.type ?? null,
      chargeType: filters.chargeType ?? 'ALL',
      fromDate: filters.fromDate ?? null,
      toDate: filters.toDate ?? null,
      fromAnyDate: filters.fromAnyDate ?? null,
      toAnyDate: filters.toAnyDate ?? null,
      freeText: escapeLikePattern(freeText),
      freeTextNumeric: escapeLikePattern(toNumericSearchText(freeText)),
      excludedFreeText: escapeLikePattern(excludedFreeText),
      excludedFreeTextNumeric: escapeLikePattern(toNumericSearchText(excludedFreeText)),
      withoutInvoice: filters.withoutInvoice ?? false,
      withoutReceipt: filters.withoutReceipt ?? false,
      withoutDocuments: filters.withoutDocuments ?? false,
      withOpenDocuments: filters.withOpenDocuments ?? false,
      withoutTransactions: filters.withoutTransactions ?? false,
      withoutLedger: filters.withoutLedger ?? false,
      withoutTags: filters.withoutTags ?? false,
      withMissingCounterparty: filters.withMissingCounterparty ?? false,
      dividendPaymentBusinessIds: [...DIVIDEND_PAYMENT_BUSINESS_IDS],
      sortColumn: filters.sortColumn ?? 'event_date',
      asc: filters.asc ?? false,
      // Unset means every matching charge; only the paged lists pass these.
      limit: filters.limit ?? null,
      offset: filters.offset ?? null,
    };
    return getChargesByFilters.run(params, this.db).then(charges => {
      // The enriched rows are supersets of the plain charge rows: prime the by-id loader so
      // field-resolver helpers don't fetch the same charges again.
      charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
      return charges;
    }) as Promise<IGetChargesByFiltersResult[]>;
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return (await getSimilarCharges.run(params, this.db)) as IGetChargesByFiltersResult[];
    } catch (error) {
      const message = 'Failed to fetch similar charges';
      console.error(message, error);
      throw new Error(message, { cause: error });
    }
  }

  public async deleteChargesByIds(params: IDeleteChargesByIdsParams) {
    const chargeIds = params.chargeIds.filter((chargeId): chargeId is string => !!chargeId);

    await this.auth.canDeleteChargesByIds(chargeIds);

    return deleteChargesByIds.run({ chargeIds }, this.db);
  }

  public async deleteCharge(chargeId: string) {
    return this.deleteChargesByIds({ chargeIds: [chargeId] });
  }

  public async invalidateCharge(chargeId: string) {
    this.getChargeByIdLoader.clear(chargeId);
  }

  public clearCache() {
    this.getChargeByIdLoader.clearAll();
  }
}
