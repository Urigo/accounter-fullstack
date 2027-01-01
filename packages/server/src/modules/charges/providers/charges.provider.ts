import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql, type IDatabaseConnection } from '@pgtyped/runtime';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  accountant_status,
  charge_type,
  IBatchUpdateAccountantApprovalQuery,
  IBatchUpdateChargesParams,
  IBatchUpdateChargesQuery,
  IClassifyChargeLikeQuery,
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
  IGetChargesMissingInfoQuery,
  IGetFinancialChargesByTaxCategoriesQuery,
  IGetSimilarChargesParams,
  IGetSimilarChargesQuery,
  IGetYearEndFinancialChargesByChargeIdsQuery,
  IGetYearEndFinancialChargesQuery,
  IInsertYearEndFinancialChargeQuery,
  ILockFinancialChargeGenerationQuery,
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

/**
 * What each charge is missing, from `accounter_schema.charges_missing_info`: the one definition of
 * the rule, which the missing-info filter of the charges list reads too.
 */
const getChargesMissingInfo = sql<IGetChargesMissingInfoQuery>`
    SELECT charge_id, missing_info
    FROM accounter_schema.charges_missing_info(
      $chargeIds!::UUID[],
      $dividendPaymentBusinessIds!::UUID[]
    );`;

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

const classifyChargeLike = sql<IClassifyChargeLikeQuery>`
  UPDATE accounter_schema.charges c
  SET tax_category_id = example.tax_category_id,
    type = example.type,
    optional_vat = example.optional_vat
  FROM accounter_schema.charges example
  WHERE c.id = $chargeId!
    AND example.id = $exampleChargeId!
    AND c.tax_category_id IS NULL
    AND c.type IS NULL
  RETURNING c.*;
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
  VALUES ($ownerId!, $type, $accountantStatus, $userDescription, $taxCategoryId, $optionalVAT, $optionalDocuments, $isProperty)
  RETURNING *;
`;

/**
 * Serializes the generation of one kind of year-end financial charge, for one owner and one period,
 * until the transaction ends. Two requests that both found no such charge would otherwise both
 * create one. The lock is an advisory one, so it blocks nothing else.
 */
const lockFinancialChargeGeneration = sql<ILockFinancialChargeGenerationQuery>`
  SELECT pg_advisory_xact_lock(hashtextextended(format('financial-charge:%s:%s:%s', $ownerId::uuid, $kind::text, $period::text), 0)) AS locked;`;

/**
 * The FINANCIAL charges of a business created with one of the given tax categories, as stored on
 * the charge itself (not the default category of a counterparty). The year-end financial charges
 * are recognized by it, and by the period in their description.
 */
const getFinancialChargesByTaxCategories = sql<IGetFinancialChargesByTaxCategoriesQuery>`
  SELECT id, tax_category_id, user_description
  FROM accounter_schema.charges
  WHERE owner_id = $ownerId
    AND type = 'FINANCIAL'
    AND tax_category_id = ANY ($taxCategoryIds::UUID[]);`;

/**
 * The year-end financial charges a business registered for the given periods: which charge fills
 * which slot (kind) of which period.
 */
const getYearEndFinancialCharges = sql<IGetYearEndFinancialChargesQuery>`
  SELECT charge_id, kind, period
  FROM accounter_schema.year_end_financial_charges
  WHERE owner_id = $ownerId
    AND period = ANY ($periods::DATE[]);`;

/** Which of the given charges fill a year-end slot, of any kind or period */
const getYearEndFinancialChargesByChargeIds = sql<IGetYearEndFinancialChargesByChargeIdsQuery>`
  SELECT charge_id, kind, period
  FROM accounter_schema.year_end_financial_charges
  WHERE charge_id = ANY ($chargeIds::UUID[]);`;

/**
 * Registers a charge as the year-end financial charge of a slot. Returns no row when the slot is
 * taken or the charge already fills one.
 */
const insertYearEndFinancialCharge = sql<IInsertYearEndFinancialChargeQuery>`
  INSERT INTO accounter_schema.year_end_financial_charges (charge_id, owner_id, kind, period)
  VALUES ($chargeId, $ownerId, $kind, $period)
  ON CONFLICT DO NOTHING
  RETURNING charge_id;`;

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
 * 4. `missing_info`: what each listed charge is missing, from `accounter_schema.charges_missing_info`
 *    (the same function `validateCharge` reads). Computed only when the `missingInfo` filter is
 *    set, and only for the listed charges.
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
  -- charge ids, as one NULL would make NOT IN exclude every charge.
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
      -- Income payments no receipt covers yet, per currency: the payments of the charge (its lines
      -- other than fees, money in) add up to more than the receipts its owner issued. A receipt
      -- with no amount, or in a currency none of the payments is in, cannot be compared, and the
      -- charge counts as covered.
      AND ($withPaymentsAwaitingReceipt::BOOLEAN IS NOT TRUE OR c.id IN (
        SELECT paid.charge_id
        FROM (
          SELECT t.charge_id, t.currency::TEXT AS currency, sum(t.amount) AS total
          FROM accounter_schema.transactions t
          WHERE t.is_fee IS NOT TRUE AND t.amount > 0
          GROUP BY t.charge_id, t.currency
        ) paid
        LEFT JOIN (
          SELECT d.charge_id, d.currency_code::TEXT AS currency,
            sum(abs(d.total_amount::NUMERIC)) AS total
          FROM accounter_schema.documents d
          JOIN accounter_schema.charges ch ON ch.id = d.charge_id AND ch.owner_id = d.creditor_id
          WHERE d.type IN ('RECEIPT', 'INVOICE_RECEIPT')
          GROUP BY d.charge_id, d.currency_code
        ) receipted ON receipted.charge_id = paid.charge_id AND receipted.currency = paid.currency
        WHERE paid.total - COALESCE(receipted.total, 0) > 0.005
          AND paid.charge_id NOT IN (
            SELECT d.charge_id
            FROM accounter_schema.documents d
            JOIN accounter_schema.charges ch ON ch.id = d.charge_id AND ch.owner_id = d.creditor_id
            WHERE d.type IN ('RECEIPT', 'INVOICE_RECEIPT')
              AND (
                d.total_amount IS NULL OR d.currency_code IS NULL
                OR NOT EXISTS (
                  SELECT 1 FROM accounter_schema.transactions t
                  WHERE t.charge_id = d.charge_id AND t.is_fee IS NOT TRUE AND t.amount > 0
                    AND t.currency::TEXT = d.currency_code::TEXT
                )
              )
          )
      ))
      AND ($withOpenDocuments::BOOLEAN IS NOT TRUE OR c.id IN (
        SELECT d.charge_id FROM accounter_schema.documents d
        JOIN accounter_schema.documents_issued di ON di.id = d.id
        WHERE di.status = 'OPEN'
      ))
      -- Charges with an open issue on themselves, a document or a transaction, from the three
      -- open-issue partial indexes of the discussions table. A document in no charge adds a NULL,
      -- which IN ignores.
      AND ($withOpenIssues::BOOLEAN IS NOT TRUE OR c.id IN (
        SELECT charge_id FROM accounter_schema.discussions
        WHERE charge_id IS NOT NULL AND kind = 'issue' AND resolved_at IS NULL
        UNION ALL
        SELECT doc.charge_id FROM accounter_schema.discussions d
        JOIN accounter_schema.documents doc ON doc.id = d.document_id
        WHERE d.document_id IS NOT NULL AND d.kind = 'issue' AND d.resolved_at IS NULL
        UNION ALL
        SELECT t.charge_id FROM accounter_schema.discussions d
        JOIN accounter_schema.transactions t ON t.id = d.transaction_id
        WHERE d.transaction_id IS NOT NULL AND d.kind = 'issue' AND d.resolved_at IS NULL
      ))
      -- Charges that touch one of the businesses asked for, by a transaction, a document, a ledger
      -- record or a misc expense. A superset of the business filter of step 3, which still decides
      -- (it leaves out the owner). Without it, a business page aggregates every charge of the owner
      -- and keeps a few of them at the end.
      AND ($businessIds::UUID[] IS NULL OR c.id IN (
        SELECT charge_id FROM accounter_schema.transactions
        WHERE business_id = ANY ($businessIds::UUID[])
        UNION ALL
        SELECT charge_id FROM accounter_schema.documents
        WHERE creditor_id = ANY ($businessIds::UUID[]) OR debtor_id = ANY ($businessIds::UUID[])
        UNION ALL
        SELECT charge_id FROM accounter_schema.ledger_records
        WHERE credit_entity1 = ANY ($businessIds::UUID[])
          OR credit_entity2 = ANY ($businessIds::UUID[])
          OR debit_entity1 = ANY ($businessIds::UUID[])
          OR debit_entity2 = ANY ($businessIds::UUID[])
        UNION ALL
        SELECT charge_id FROM accounter_schema.misc_expenses
        WHERE creditor_id = ANY ($businessIds::UUID[]) OR debtor_id = ANY ($businessIds::UUID[])
      ))
      AND ($withoutTransactions::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.transactions
      ))
      AND ($withoutLedger::BOOLEAN IS NOT TRUE OR c.id NOT IN (
        SELECT charge_id FROM accounter_schema.ledger_records
      ))
      AND ($withInvoicePaymentCurrencyDiff::BOOLEAN IS NOT TRUE OR c.invoice_payment_currency_diff IS TRUE)
      AND ($withIncompleteTransfers::BOOLEAN IS NOT TRUE OR c.id IN (
        SELECT t.charge_id FROM accounter_schema.transactions t
        JOIN accounter_schema.transactions_raw_list rl ON rl.id = t.source_id
        JOIN accounter_schema.poalim_swift_account_transactions s ON s.id = rl.poalim_swift_id
        WHERE t.charge_id IS NOT NULL AND s.swift_status_code IS DISTINCT FROM '0Y'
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
      AND ($tripTravellerIds::UUID[] IS NULL OR c.id IN (
        SELECT trip_charge.charge_id
        FROM accounter_schema.business_trip_charges trip_charge
        JOIN accounter_schema.business_trips_attendees traveller
          ON traveller.business_trip_id = trip_charge.business_trip_id
        WHERE traveller.attendee_business_id = ANY ($tripTravellerIds::UUID[])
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
      -- And an upper one, by the same reasoning: a charge that passes the exact filters has at
      -- least one date of its own on or before the earlier of the two upper bounds. A monthly
      -- report then aggregates the charges of that month, not every charge since it. Near today the
      -- bound leaves out almost nothing and building its set costs more than it saves, so it
      -- applies only to a bound more than six months back. Either way the exact filters decide.
      AND (
        LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE) IS NULL
        OR LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE) > CURRENT_DATE - INTERVAL '6 months'
        OR c.id IN (
        SELECT charge_id FROM accounter_schema.transactions
        WHERE event_date <= LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.transactions
        WHERE COALESCE(debit_date_override, debit_date)
          <= LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.documents
        WHERE date <= LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.ledger_records
        WHERE invoice_date <= LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE)
        UNION ALL
        SELECT charge_id FROM accounter_schema.ledger_records
        WHERE value_date <= LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE)
        UNION ALL
        SELECT cse.charge_id FROM accounter_schema.charges_securities_executions cse
        JOIN accounter_schema.poalim_securities_transactions pst ON pst.id = cse.execution_id
        WHERE COALESCE(pst.value_date, pst.trade_date)
          <= LEAST($toAnyDate::TEXT::DATE, $toDate::TEXT::DATE)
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
      -- The debit date the date sort goes by: that of the main lines, as fee lines (a SWIFT
      -- transfer fee, booked on the day the transfer started) can carry another date. Only a
      -- charge of fee lines alone goes by them.
      CASE
        WHEN bool_or(t.is_fee IS NOT TRUE)
          THEN min(COALESCE(t.debit_date_override, t.debit_date)) FILTER (WHERE t.is_fee IS NOT TRUE)
        ELSE min(COALESCE(t.debit_date_override, t.debit_date))
      END AS min_main_debit_date,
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
      tbc.min_main_debit_date AS transactions_min_main_debit_date,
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
      b.id AS "business_id?",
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
      AND (
        ($withoutReceipt::BOOLEAN IS NOT TRUE AND $withPaymentsAwaitingReceipt::BOOLEAN IS NOT TRUE)
        OR ec.no_invoices_required IS FALSE
      )
  ),

  -- Step 4: missing info, only when the filter is set -------------------------------------------
  -- accounter_schema.charges_missing_info is the one definition of what a charge is missing, which
  -- the charge page reads too. It gets no charges when the filter is not set.
  missing_info AS (
    SELECT mi.charge_id, mi.missing_info
    FROM accounter_schema.charges_missing_info(
      ARRAY(SELECT lc.id FROM listed_charges lc WHERE $missingInfo::TEXT[] IS NOT NULL),
      $dividendPaymentBusinessIds::UUID[]
    ) mi
    WHERE $missingInfo::TEXT[] IS NOT NULL
  )

  SELECT
    lc.*,
    ABS(lc.event_amount) AS abs_event_amount,
    COUNT(*) OVER ()::int AS "total_count!",
    mi.missing_info,
    (
      SELECT count(*) FROM accounter_schema.misc_expenses me WHERE me.charge_id = lc.id
    ) AS "misc_expenses_count!",
    (
      SELECT count(*) FROM accounter_schema.depreciation dr WHERE dr.charge_id = lc.id
    ) AS "depreciation_records_count!"
  FROM listed_charges lc
  LEFT JOIN missing_info mi ON mi.charge_id = lc.id
  WHERE $missingInfo::TEXT[] IS NULL OR mi.missing_info && $missingInfo::TEXT[]
  ORDER BY
    CASE WHEN $sortColumn = 'event_date' AND $asc = TRUE THEN (
      COALESCE(lc.transactions_min_main_debit_date, lc.transactions_min_event_date, lc.documents_min_date, lc.ledger_min_value_date, lc.ledger_min_invoice_date, lc.securities_executions_min_date),
      COALESCE(lc.documents_min_date, lc.transactions_min_event_date),
      lc.id
    ) END ASC,
    CASE WHEN $sortColumn = 'event_date' AND $asc = FALSE THEN (
      COALESCE(lc.transactions_min_main_debit_date, lc.transactions_min_event_date, lc.documents_min_date, lc.ledger_min_value_date, lc.ledger_min_invoice_date, lc.securities_executions_min_date),
      COALESCE(lc.documents_min_date, lc.transactions_min_event_date),
      lc.id
    ) END DESC,
    CASE WHEN $sortColumn = 'event_amount' AND $asc = TRUE THEN (lc.event_amount, lc.id) END ASC,
    CASE WHEN $sortColumn = 'event_amount' AND $asc = FALSE THEN (lc.event_amount, lc.id) END DESC,
    CASE WHEN $sortColumn = 'abs_event_amount' AND $asc = TRUE THEN ABS(lc.event_amount::DECIMAL) END ASC,
    CASE WHEN $sortColumn = 'abs_event_amount' AND $asc = FALSE THEN ABS(lc.event_amount::DECIMAL) END DESC,
    -- By trip and by traveller. The charges of no trip come last either way, and the charges of
    -- one trip stay together, by their date.
    CASE WHEN $sortColumn = 'business_trip' AND $asc = TRUE THEN (
      SELECT trip.name FROM accounter_schema.business_trips trip WHERE trip.id = lc.business_trip_id
    ) END ASC NULLS LAST,
    CASE WHEN $sortColumn = 'business_trip' AND $asc = FALSE THEN (
      SELECT trip.name FROM accounter_schema.business_trips trip WHERE trip.id = lc.business_trip_id
    ) END DESC NULLS LAST,
    CASE WHEN $sortColumn = 'trip_traveller' AND $asc = TRUE THEN (
      SELECT min(person.name) FROM accounter_schema.business_trips_attendees traveller
      JOIN accounter_schema.financial_entities person ON person.id = traveller.attendee_business_id
      WHERE traveller.business_trip_id = lc.business_trip_id
    ) END ASC NULLS LAST,
    CASE WHEN $sortColumn = 'trip_traveller' AND $asc = FALSE THEN (
      SELECT min(person.name) FROM accounter_schema.business_trips_attendees traveller
      JOIN accounter_schema.financial_entities person ON person.id = traveller.attendee_business_id
      WHERE traveller.business_trip_id = lc.business_trip_id
    ) END DESC NULLS LAST,
    CASE WHEN $sortColumn IN ('business_trip', 'trip_traveller') THEN lc.business_trip_id END,
    CASE WHEN $sortColumn IN ('business_trip', 'trip_traveller') THEN COALESCE(
      lc.transactions_min_main_debit_date, lc.transactions_min_event_date, lc.documents_min_date
    ) END,
    lc.id
  LIMIT $limit OFFSET $offset;
`;

/**
 * Candidate charges that touch the given main counterparty ($businessId, directly or through the
 * security business of an execution booked by the charge) or the same businesses ($businessArray),
 * newest first. The returned set is a superset for resolved counterparty matching: callers resolve
 * each candidate with getChargeBusinesses (which applies offsetting-security pruning and directly
 * booked executions) and keep those sharing the source's counterparty. Optionally only charges
 * missing tags or a description, or whose tags or description differ from the given ones.
 *
 * Unlike the charges list, misc expenses do not count as counterparties here, and only what the
 * match and the order read is aggregated.
 */
const getSimilarCharges = sql<IGetSimilarChargesQuery>`
  WITH
  -- Every match touches businessId or one of businessArray (directly, or through a security
  -- business the charge books an execution for), so the charges that touch none of them are left
  -- out before anything is aggregated. The exception is an empty businessArray, which matches the
  -- charges whose only counterparty is the owner.
  source_business_ids AS (
    SELECT unnest(
      ARRAY[$businessId::UUID] || COALESCE($businessArray::UUID[], '{}'::UUID[])
    ) AS id
  ),

  -- The security businesses of executions charges book directly (stock distributions): the
  -- Poalim key of the execution, falling back to its ISIN. Mirrors linkedExecutionBusinessIds in
  -- charges/helpers/common.helper.ts.
  linked_charge_businesses AS (
    SELECT DISTINCT
      l.charge_id,
      l.owner_id,
      COALESCE(key_si.business_id, isin_si.business_id) AS business_id
    FROM accounter_schema.charges_securities_executions l
    JOIN accounter_schema.poalim_securities_transactions t
      ON t.id = l.execution_id AND t.owner_id = l.owner_id
    LEFT JOIN accounter_schema.security_identifiers key_si
      ON key_si.owner_id = l.owner_id
      AND key_si.identifier_type = 'POALIM_SECURITY_KEY'
      AND key_si.identifier_value = t.security
    LEFT JOIN accounter_schema.security_identifiers isin_si
      ON key_si.business_id IS NULL
      AND isin_si.owner_id = l.owner_id
      AND isin_si.identifier_type = 'ISIN'
      AND isin_si.identifier_value = t.isin
    WHERE COALESCE(key_si.business_id, isin_si.business_id) IS NOT NULL
  ),

  touching_charges AS (
    SELECT t.charge_id FROM accounter_schema.transactions t
    WHERE t.business_id IN (SELECT id FROM source_business_ids)
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    WHERE d.creditor_id IN (SELECT id FROM source_business_ids)
      OR d.debtor_id IN (SELECT id FROM source_business_ids)
    UNION
    SELECT lr.charge_id FROM accounter_schema.ledger_records lr
    WHERE lr.credit_entity1 IN (SELECT id FROM source_business_ids)
      OR lr.credit_entity2 IN (SELECT id FROM source_business_ids)
      OR lr.debit_entity1 IN (SELECT id FROM source_business_ids)
      OR lr.debit_entity2 IN (SELECT id FROM source_business_ids)
    UNION
    SELECT lcb.charge_id FROM linked_charge_businesses lcb
    WHERE lcb.business_id IN (SELECT id FROM source_business_ids)
  ),

  owner_charges AS (
    SELECT c.*
    FROM accounter_schema.charges c
    WHERE c.owner_id = $ownerId
      AND (
        COALESCE(cardinality($businessArray::UUID[]), 0) = 0
        OR c.id IN (SELECT charge_id FROM touching_charges)
      )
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
      OR $businessId = ANY (COALESCE(bbc.filtered_business_array, '{}'::UUID[]))
      OR EXISTS (
        SELECT 1 FROM linked_charge_businesses lcb
        WHERE lcb.charge_id = c.id
          AND lcb.owner_id = c.owner_id
          AND lcb.business_id IN (SELECT id FROM source_business_ids)
      )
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

export type ChargesSortColumn =
  'event_date' | 'event_amount' | 'abs_event_amount' | 'business_trip' | 'trip_traveller';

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
  /** Charges of the business trips any of these people travelled on */
  tripTravellerIds?: readonly string[] | null;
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
  /** Income charges with a payment no receipt covers yet (one paid in parts can have a receipt) */
  withPaymentsAwaitingReceipt?: boolean | null;
  withoutDocuments?: boolean | null;
  withOpenDocuments?: boolean | null;
  /** Charges with an open issue (a discussion) on themselves or on any item they hold */
  withOpenIssues?: boolean | null;
  withoutTransactions?: boolean | null;
  withoutLedger?: boolean | null;
  withoutTags?: boolean | null;
  withMissingCounterparty?: boolean | null;
  /** Charges with the "Invoice-Payment currency difference" switch on */
  withInvoicePaymentCurrencyDiff?: boolean | null;
  /** Charges with a SWIFT transfer whose status at the bank is not done (0Y) */
  withIncompleteTransfers?: boolean | null;
  sortColumn?: ChargesSortColumn | null;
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
    return findByKeys(ids, charges, charge => charge.id);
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
    return findByKeys(transactionIds, charges, charge => charge.transaction_id);
  }

  private async batchMissingInfoByChargeIds(chargeIds: readonly string[]) {
    const rows = await getChargesMissingInfo.run(
      {
        chargeIds: [...chargeIds],
        dividendPaymentBusinessIds: [...DIVIDEND_PAYMENT_BUSINESS_IDS],
      },
      this.db,
    );
    const missingInfoByChargeId = new Map(
      rows.map(row => [row.charge_id, (row.missing_info ?? []) as MissingChargeInfo[]]),
    );
    return chargeIds.map(
      chargeId =>
        missingInfoByChargeId.get(chargeId) ?? new Error(`Charge ID="${chargeId}" not found`),
    );
  }

  /**
   * What a charge is missing, in a fixed order (counterparty, documents, transactions,
   * description, tags, VAT, tax category); empty when nothing is. Rejects for a charge the request
   * cannot see.
   */
  public getMissingInfoByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchMissingInfoByChargeIds(chargeIds),
  );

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

  public async updateCharge(params: IUpdateChargeParams, client?: PoolClient) {
    await this.auth.canWriteCharge();

    if (params.chargeId) {
      this.invalidateCharge(params.chargeId);
    }
    return updateCharge.run(params, client ?? this.db).then(([newCharge]) => {
      if (newCharge) {
        this.invalidateCharge(newCharge.id);
        this.getChargeByIdLoader.prime(newCharge.id, newCharge);
      }
      return newCharge;
    });
  }

  /**
   * Gives a charge the tax category, the type and the VAT setting of another one. Returns nothing,
   * and changes nothing, when the charge already has a tax category or a type of its own.
   */
  public async classifyChargeLike(
    params: { chargeId: string; exampleChargeId: string },
    client: PoolClient,
  ) {
    await this.auth.canWriteCharge();

    const [charge] = await classifyChargeLike.run(params, client);
    if (charge) {
      this.invalidateCharge(charge.id);
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charge;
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

  /**
   * Holds the generation lock of one kind of financial charge, for one owner and period, until the
   * transaction of `client` ends. Call it inside a `transaction()` scope, before looking for an
   * existing charge of that kind.
   */
  public async lockFinancialChargeGeneration(
    params: { ownerId: string; kind: string; period: string },
    client: PoolClient,
  ) {
    await lockFinancialChargeGeneration.run(params, client);
  }

  /**
   * The FINANCIAL charges of a business created with one of `taxCategoryIds`: id, stored tax
   * category and description only. Load the charges themselves with `getChargesByFilters({ IDs })`.
   */
  public getFinancialChargesByTaxCategories(params: {
    ownerId: string;
    taxCategoryIds: readonly string[];
  }) {
    return getFinancialChargesByTaxCategories.run(
      { ownerId: params.ownerId, taxCategoryIds: [...params.taxCategoryIds] },
      this.db,
    );
  }

  /** The year-end financial charges a business registered for any of `periods` */
  public getYearEndFinancialCharges(params: {
    ownerId: string;
    periods: readonly TimelessDateString[];
  }) {
    return getYearEndFinancialCharges.run(
      { ownerId: params.ownerId, periods: [...params.periods] },
      this.db,
    );
  }

  /** The year-end slots the given charges fill */
  public getYearEndFinancialChargesByChargeIds(chargeIds: readonly string[]) {
    if (chargeIds.length === 0) {
      return Promise.resolve([]);
    }
    return getYearEndFinancialChargesByChargeIds.run({ chargeIds: [...chargeIds] }, this.db);
  }

  /** The year-end slot a charge fills, if any: one query for the charges of a list */
  public yearEndFinancialChargeByChargeIdLoader = new DataLoader(
    async (chargeIds: readonly string[]) =>
      findByKeys(
        chargeIds,
        await this.getYearEndFinancialChargesByChargeIds(chargeIds),
        row => row.charge_id,
      ),
  );

  /**
   * Registers `chargeId` as the year-end financial charge of a slot, on `client` when given.
   * Returns false, and writes nothing, when the slot is taken or the charge already fills one.
   */
  public async insertYearEndFinancialCharge(
    params: { chargeId: string; ownerId: string; kind: string; period: TimelessDateString },
    client?: PoolClient,
  ): Promise<boolean> {
    const rows = await insertYearEndFinancialCharge.run(params, client ?? this.db);
    this.yearEndFinancialChargeByChargeIdLoader.clear(params.chargeId);
    return rows.length > 0;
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
      tripTravellerIds: idsOrNull(filters.tripTravellerIds),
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
      withPaymentsAwaitingReceipt: filters.withPaymentsAwaitingReceipt ?? false,
      withoutDocuments: filters.withoutDocuments ?? false,
      withOpenDocuments: filters.withOpenDocuments ?? false,
      withOpenIssues: filters.withOpenIssues ?? false,
      withoutTransactions: filters.withoutTransactions ?? false,
      withoutLedger: filters.withoutLedger ?? false,
      withoutTags: filters.withoutTags ?? false,
      withMissingCounterparty: filters.withMissingCounterparty ?? false,
      withInvoicePaymentCurrencyDiff: filters.withInvoicePaymentCurrencyDiff ?? false,
      withIncompleteTransfers: filters.withIncompleteTransfers ?? false,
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
      charges.map(charge => {
        this.getChargeByIdLoader.prime(charge.id, charge);
        // With the missing-info filter set, each row carries what the charge is missing.
        if (charge.missing_info) {
          this.getMissingInfoByChargeIdLoader.prime(
            charge.id,
            charge.missing_info as MissingChargeInfo[],
          );
        }
      });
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

  /**
   * Refuses (with a GraphQL error) unless the caller may delete these charges and can see all of
   * them. `deleteChargesByIds` checks it too; call it first to refuse before any related writes.
   */
  public async assertCanDeleteCharges(chargeIds: readonly string[]) {
    await this.auth.canDeleteChargesByIds(chargeIds);
  }

  public async deleteChargesByIds(params: IDeleteChargesByIdsParams, client?: PoolClient) {
    const chargeIds = params.chargeIds.filter((chargeId): chargeId is string => !!chargeId);

    await this.auth.canDeleteChargesByIds(chargeIds);

    return deleteChargesByIds.run({ chargeIds }, client ?? this.db);
  }

  public async deleteCharge(chargeId: string) {
    return this.deleteChargesByIds({ chargeIds: [chargeId] });
  }

  public invalidateCharge(chargeId: string) {
    this.getChargeByIdLoader.clear(chargeId);
    this.getMissingInfoByChargeIdLoader.clear(chargeId);
  }

  public clearCache() {
    this.getChargeByIdLoader.clearAll();
    this.getMissingInfoByChargeIdLoader.clearAll();
    this.yearEndFinancialChargeByChargeIdLoader.clearAll();
  }
}
