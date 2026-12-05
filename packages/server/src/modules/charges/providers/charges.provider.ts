import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql, type IDatabaseConnection } from '@pgtyped/runtime';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type { Optional, TimelessDateString } from '../../../shared/types/index.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  accountant_status,
  charge_type,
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
 * Note for editors: pgTyped silently truncates the generated parameter list at the
 * first `--` comment inside the closing WHERE clause, dropping every parameter after
 * it. Keep explanatory comments in TypeScript rather than in that clause.
 *
 * The `excluded*` filters are array NON-overlap against the per-charge aggregates
 * (`business_array`, `tags`, `account_array`), so a charge is dropped when *any* of
 * its businesses / tags / accounts appears in the exclusion list. Each is wrapped in
 * COALESCE because those arrays come from LEFT JOINs and `NULL && array` is NULL,
 * which would otherwise drop the charges that have none of the excluded thing.
 * `excludedFreeText` works the other way round, as an `excluded_matches` CTE the
 * charge must not appear in.
 *
 * Paging: `$limit` / `$offset` page the sorted result, and NULL for either means every row
 * (Postgres reads `LIMIT NULL` as no limit and `OFFSET NULL` as 0), so callers that need the
 * whole set pass neither. `total_count` is `COUNT(*) OVER ()`, taken before LIMIT/OFFSET: the
 * number of matching charges, identical on every row of the page.
 */
const getChargesByFilters = sql<IGetChargesByFiltersQuery>`
  WITH search_matches AS (
    -- Strategy: Identify IDs via Trigram indexes before doing any heavy math
    SELECT id FROM accounter_schema.charges 
    WHERE ($freeText::TEXT IS NULL
           OR user_description ILIKE '%' || $freeText || '%'
    )
    UNION
    SELECT charge_id FROM accounter_schema.transactions
    WHERE ($freeText::TEXT IS NOT NULL
           AND (source_description ILIKE '%' || $freeText || '%'
                OR source_reference ILIKE '%' || $freeText || '%')
    )
    UNION
    SELECT charge_id FROM accounter_schema.documents
    WHERE ($freeText::TEXT IS NOT NULL
           AND (description ILIKE '%' || $freeText || '%'
                OR remarks ILIKE '%' || $freeText || '%'
                OR serial_number ILIKE '%' || $freeText || '%')
    )
    UNION
    -- match transaction amounts. $freeTextNumeric has thousands separators stripped
    -- so both "1,234.56" and "1234.56" match the plain value stored in the DB.
    SELECT charge_id FROM accounter_schema.transactions
    WHERE ($freeTextNumeric::TEXT IS NOT NULL
           AND (amount::TEXT ILIKE '%' || $freeTextNumeric || '%'
                OR ABS(amount)::TEXT ILIKE '%' || $freeTextNumeric || '%')
    )
    UNION
    -- match document amounts (total and vat), separators stripped
    SELECT charge_id FROM accounter_schema.documents
    WHERE ($freeTextNumeric::TEXT IS NOT NULL
           AND (total_amount::TEXT ILIKE '%' || $freeTextNumeric || '%'
                OR ABS(total_amount)::TEXT ILIKE '%' || $freeTextNumeric || '%'
                OR vat_amount::TEXT ILIKE '%' || $freeTextNumeric || '%'
                OR ABS(vat_amount)::TEXT ILIKE '%' || $freeTextNumeric || '%')
    )
    UNION
    -- match counterparty business names referenced by the charges transactions
    SELECT t.charge_id FROM accounter_schema.transactions t
    JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id
    WHERE ($freeText::TEXT IS NOT NULL
           AND fe.name ILIKE '%' || $freeText || '%')
    UNION
    -- match counterparty business names referenced by the charges documents (creditor)
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.creditor_id
    WHERE ($freeText::TEXT IS NOT NULL
           AND fe.name ILIKE '%' || $freeText || '%')
    UNION
    -- match counterparty business names referenced by the charges documents (debtor)
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.debtor_id
    WHERE ($freeText::TEXT IS NOT NULL
           AND fe.name ILIKE '%' || $freeText || '%')
  ),
  excluded_matches AS (
    -- Mirror of search_matches for the negative side. Every branch requires the
    -- param to be NOT NULL, so with no exclusion the set is empty and nothing is
    -- dropped -- the opposite of search_matches, whose first branch passes every
    -- charge through when $freeText is NULL.
    -- A charge whose columns are all NULL simply never enters this set, so
    -- "does not mention X" keeps charges with no text at all.
    SELECT id FROM accounter_schema.charges
    WHERE ($excludedFreeText::TEXT IS NOT NULL
           AND user_description ILIKE '%' || $excludedFreeText || '%'
    )
    UNION
    SELECT charge_id FROM accounter_schema.transactions
    WHERE ($excludedFreeText::TEXT IS NOT NULL
           AND (source_description ILIKE '%' || $excludedFreeText || '%'
                OR source_reference ILIKE '%' || $excludedFreeText || '%')
    )
    UNION
    SELECT charge_id FROM accounter_schema.documents
    WHERE ($excludedFreeText::TEXT IS NOT NULL
           AND (description ILIKE '%' || $excludedFreeText || '%'
                OR remarks ILIKE '%' || $excludedFreeText || '%'
                OR serial_number ILIKE '%' || $excludedFreeText || '%')
    )
    UNION
    SELECT charge_id FROM accounter_schema.transactions
    WHERE ($excludedFreeTextNumeric::TEXT IS NOT NULL
           AND (amount::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
                OR ABS(amount)::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%')
    )
    UNION
    SELECT charge_id FROM accounter_schema.documents
    WHERE ($excludedFreeTextNumeric::TEXT IS NOT NULL
           AND (total_amount::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
                OR ABS(total_amount)::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
                OR vat_amount::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%'
                OR ABS(vat_amount)::TEXT ILIKE '%' || $excludedFreeTextNumeric || '%')
    )
    UNION
    SELECT t.charge_id FROM accounter_schema.transactions t
    JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id
    WHERE ($excludedFreeText::TEXT IS NOT NULL
           AND fe.name ILIKE '%' || $excludedFreeText || '%')
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.creditor_id
    WHERE ($excludedFreeText::TEXT IS NOT NULL
           AND fe.name ILIKE '%' || $excludedFreeText || '%')
    UNION
    SELECT d.charge_id FROM accounter_schema.documents d
    JOIN accounter_schema.financial_entities fe ON fe.id = d.debtor_id
    WHERE ($excludedFreeText::TEXT IS NOT NULL
           AND fe.name ILIKE '%' || $excludedFreeText || '%')
  ),
  filtered_charges AS MATERIALIZED (
    -- This is our "source of truth" for the rest of the query
    SELECT c.*
    FROM accounter_schema.charges c
    INNER JOIN search_matches sm ON c.id = sm.id 
    WHERE ($isIDs = 0 OR c.id IN $$IDs)
      AND ($isOwnerIds = 0 OR c.owner_id IN $$ownerIds)
      AND (
        ($excludedFreeText::TEXT IS NULL AND $excludedFreeTextNumeric::TEXT IS NULL)
        OR NOT EXISTS (SELECT 1 FROM excluded_matches em WHERE em.id = c.id)
      )
  ),
  years_of_relevance AS (
    SELECT cs.charge_id,
           array_agg(cs.year_of_relevance) AS years_of_relevance
    FROM accounter_schema.charge_spread cs
    JOIN filtered_charges fc ON fc.id = cs.charge_id
    GROUP BY cs.charge_id
  ),
  transactions_by_charge AS (
    SELECT t.charge_id,
           min(t.event_date) AS min_event_date,
           max(t.event_date) AS max_event_date,
           min(COALESCE(t.debit_date_override, t.debit_date)) AS min_debit_date,
           max(COALESCE(t.debit_date_override, t.debit_date)) AS max_debit_date,
           min(COALESCE(t.debit_timestamp, t.debit_date)) AS min_debit_timestamp,
           max(COALESCE(t.debit_timestamp, t.debit_date)) AS max_debit_timestamp,
           COALESCE(
             sum(t.amount) FILTER (WHERE t.is_fee IS NOT TRUE),
             sum(t.amount)
           ) AS fee_excluded_event_amount,
           COALESCE(
             array_agg(DISTINCT t.currency) FILTER (WHERE t.is_fee IS NOT TRUE),
             array_agg(DISTINCT t.currency)
           ) AS fee_excluded_currency_array,
           sum(t.amount) AS event_amount,
           count(*) AS transactions_count,
           count(*) FILTER (
             WHERE t.business_id IS NULL
             OR COALESCE(t.debit_date_override, t.debit_date) IS NULL
           ) > 0 AS invalid_transactions,
           count(*) FILTER (
             WHERE t.business_id IS NULL
           ) > 0 AS missing_counterparty_transactions,
           array_agg(DISTINCT t.currency) AS currency_array,
           array_agg(DISTINCT t.account_id) AS account_array,
           string_agg(COALESCE(t.source_description, '') || ' ' || COALESCE(t.source_reference, ''), ' ') AS search_text
    FROM accounter_schema.transactions t
    JOIN filtered_charges fc ON fc.id = t.charge_id
    GROUP BY t.charge_id
  ),
  documents_by_charge AS (
    SELECT d.charge_id,
           min(d.date) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS min_event_date,
           min(d.date) AS min_any_event_date,
           max(d.date) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS max_event_date,
           max(d.date) AS max_any_event_date,
           sum(
             d.total_amount *
             CASE
               WHEN d.creditor_id = fc.owner_id THEN 1
               ELSE '-1'::integer
             END::double precision
           ) FILTER (
             WHERE businesses.can_settle_with_receipt = true
               AND d.type = ANY (
                 ARRAY[
                   'RECEIPT'::accounter_schema.document_type,
                   'INVOICE_RECEIPT'::accounter_schema.document_type
                 ]
               )
           ) AS receipt_event_amount,
           sum(
             d.total_amount *
             CASE
               WHEN d.creditor_id = fc.owner_id THEN 1
               ELSE '-1'::integer
             END::double precision
           ) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS invoice_event_amount,
           sum(
             d.vat_amount *
             CASE
               WHEN d.creditor_id = fc.owner_id THEN 1
               ELSE '-1'::integer
             END::double precision
           ) FILTER (
             WHERE businesses.can_settle_with_receipt = true
               AND d.type = ANY (
                 ARRAY[
                   'RECEIPT'::accounter_schema.document_type,
                   'INVOICE_RECEIPT'::accounter_schema.document_type
                 ]
               )
           ) AS receipt_vat_amount,
           sum(
             d.vat_amount *
             CASE
               WHEN d.creditor_id = fc.owner_id THEN 1
               ELSE '-1'::integer
             END::double precision
           ) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS invoice_vat_amount,
           count(*) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS invoices_count,
           count(*) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'RECEIPT'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type
               ]
             )
           ) AS receipts_count,
           count(*) AS documents_count,
           count(*) FILTER (
             WHERE (
               d.type = ANY (
                 ARRAY[
                   'INVOICE'::accounter_schema.document_type,
                   'INVOICE_RECEIPT'::accounter_schema.document_type,
                   'RECEIPT'::accounter_schema.document_type,
                   'CREDIT_INVOICE'::accounter_schema.document_type
                 ]
               )
             )
             AND (
               d.debtor_id IS NULL
               OR d.creditor_id IS NULL
               OR d.date IS NULL
               OR d.serial_number IS NULL
               OR d.vat_amount IS NULL
               OR d.total_amount IS NULL
               OR d.charge_id IS NULL
               OR d.currency_code IS NULL
             )
             OR d.type = 'UNPROCESSED'::accounter_schema.document_type
           ) > 0 AS invalid_documents,
           count(*) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
             AND (d.creditor_id IS NULL OR d.debtor_id IS NULL)
           ) > 0 AS missing_counterparty_documents,
           array_agg(d.currency_code) FILTER (
             WHERE (
               businesses.can_settle_with_receipt = true
               AND d.type = ANY (
                 ARRAY[
                   'RECEIPT'::accounter_schema.document_type,
                   'INVOICE_RECEIPT'::accounter_schema.document_type
                 ]
               )
             )
             OR d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS currency_array,
           sum(
             d.total_amount *
             CASE
               WHEN d.debtor_id = fc.owner_id THEN '-1'::integer
               ELSE 1
             END::double precision
           ) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS js_invoice_event_amount,
           sum(
             d.total_amount *
             CASE
               WHEN d.debtor_id = fc.owner_id THEN '-1'::integer
               ELSE 1
             END::double precision
           ) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'RECEIPT'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type
               ]
             )
           ) AS js_receipt_event_amount,
           sum(
             d.total_amount *
             CASE
               WHEN d.debtor_id = fc.owner_id THEN '-1'::integer
               ELSE 1
             END::double precision
           ) FILTER (
             WHERE d.type = 'PROFORMA'::accounter_schema.document_type
           ) AS js_proforma_event_amount,
           sum(
             d.vat_amount *
             CASE
               WHEN d.debtor_id = fc.owner_id THEN '-1'::integer
               ELSE 1
             END::double precision
           ) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS js_invoice_vat_amount,
           sum(
             d.vat_amount *
             CASE
               WHEN d.debtor_id = fc.owner_id THEN '-1'::integer
               ELSE 1
             END::double precision
           ) FILTER (
             WHERE d.type = ANY (
               ARRAY[
                 'RECEIPT'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type
               ]
             )
           ) AS js_receipt_vat_amount,
           array_agg(DISTINCT d.currency_code) FILTER (
             WHERE d.currency_code IS NOT NULL
             AND d.type = ANY (
               ARRAY[
                 'INVOICE'::accounter_schema.document_type,
                 'INVOICE_RECEIPT'::accounter_schema.document_type,
                 'RECEIPT'::accounter_schema.document_type,
                 'CREDIT_INVOICE'::accounter_schema.document_type
               ]
             )
           ) AS js_accountancy_currency_array,
           array_agg(DISTINCT d.currency_code) FILTER (
             WHERE d.currency_code IS NOT NULL
             AND d.type = 'PROFORMA'::accounter_schema.document_type
           ) AS js_proforma_currency_array,
           COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false) AS open_docs_flag,
           string_agg(COALESCE(d.description, '') || ' ' || COALESCE(d.remarks, '') || ' ' || COALESCE(d.serial_number, ''), ' ') AS search_text
    FROM accounter_schema.documents d
    JOIN filtered_charges fc ON fc.id = d.charge_id
    -- The counterparty is whichever side of the document is not the owner. Written as an equality
    -- (not "creditor = owner AND debtor = business OR ...") so Postgres can use a hash/index join
    -- instead of a nested loop over every (document, business) pair.
    LEFT JOIN accounter_schema.businesses
      ON businesses.id = CASE
        WHEN d.creditor_id = fc.owner_id THEN d.debtor_id
        WHEN d.debtor_id = fc.owner_id THEN d.creditor_id
      END
    LEFT JOIN accounter_schema.documents_issued doc_issued ON d.id = doc_issued.id
    GROUP BY d.charge_id
  ),
  businesses_by_charge AS (
    SELECT base.charge_id,
           array_remove(base.business_array, fc.owner_id) AS business_array,
           array_remove(base.filtered_business_array, fc.owner_id) AS filtered_business_array
    FROM (
      SELECT b.charge_id,
             array_agg(DISTINCT b.business_id) AS business_array,
             array_remove(
               array_agg(
                 DISTINCT CASE
                   WHEN b.is_fee THEN NULL::uuid
                   ELSE b.business_id
                 END
               ),
               NULL::uuid
             ) AS filtered_business_array
      FROM (
        SELECT t.charge_id, t.business_id, t.is_fee
        FROM accounter_schema.transactions t
        JOIN filtered_charges fc ON fc.id = t.charge_id
        WHERE t.business_id IS NOT NULL

        UNION
        SELECT d.charge_id, d.creditor_id, false AS is_fee
        FROM accounter_schema.documents d
        JOIN filtered_charges fc ON fc.id = d.charge_id
        WHERE d.creditor_id IS NOT NULL

        UNION
        SELECT d.charge_id, d.debtor_id, false AS is_fee
        FROM accounter_schema.documents d
        JOIN filtered_charges fc ON fc.id = d.charge_id
        WHERE d.debtor_id IS NOT NULL

        UNION
        SELECT lr.charge_id, lr.credit_entity1, true AS is_fee
        FROM accounter_schema.ledger_records lr
        JOIN filtered_charges fc ON fc.id = lr.charge_id
        WHERE lr.credit_entity1 IS NOT NULL

        UNION
        SELECT lr.charge_id, lr.credit_entity2, true AS is_fee
        FROM accounter_schema.ledger_records lr
        JOIN filtered_charges fc ON fc.id = lr.charge_id
        WHERE lr.credit_entity2 IS NOT NULL

        UNION
        SELECT lr.charge_id, lr.debit_entity1, true AS is_fee
        FROM accounter_schema.ledger_records lr
        JOIN filtered_charges fc ON fc.id = lr.charge_id
        WHERE lr.debit_entity1 IS NOT NULL

        UNION
        SELECT lr.charge_id, lr.debit_entity2, true AS is_fee
        FROM accounter_schema.ledger_records lr
        JOIN filtered_charges fc ON fc.id = lr.charge_id
        WHERE lr.debit_entity2 IS NOT NULL

        UNION
        SELECT me.charge_id, me.creditor_id, true AS is_fee
        FROM accounter_schema.misc_expenses me
        JOIN filtered_charges fc ON fc.id = me.charge_id
        WHERE me.creditor_id IS NOT NULL

        UNION
        SELECT me.charge_id, me.debtor_id, true AS is_fee
        FROM accounter_schema.misc_expenses me
        JOIN filtered_charges fc ON fc.id = me.charge_id
        WHERE me.debtor_id IS NOT NULL
      ) b
      GROUP BY b.charge_id
    ) base
    JOIN filtered_charges fc ON fc.id = base.charge_id
  ),
  tags_by_charge AS (
    SELECT ct.charge_id,
           array_agg(ct.tag_id) AS tags_array
    FROM accounter_schema.charge_tags ct
    JOIN filtered_charges fc ON fc.id = ct.charge_id
    GROUP BY ct.charge_id
  ),
  ledger_by_charge AS (
    SELECT count(DISTINCT x.id) AS ledger_count,
           array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid) AS ledger_financial_entities,
           min(x.value_date) AS min_value_date,
           max(x.value_date) AS max_value_date,
           min(x.invoice_date) AS min_invoice_date,
           max(x.invoice_date) AS max_invoice_date,
           x.charge_id
    FROM (
      SELECT lr.charge_id,
             lr.id,
             lr.value_date,
             lr.invoice_date,
             unnest(
               ARRAY[
                 lr.credit_entity1,
                 lr.credit_entity2,
                 lr.debit_entity1,
                 lr.debit_entity2
               ]
             ) AS financial_entity
      FROM accounter_schema.ledger_records lr
      JOIN filtered_charges fc ON fc.id = lr.charge_id
    ) x
    GROUP BY x.charge_id
  ),
  -- Securities executions a charge books directly (stock distributions) carry its only dates
  -- until a ledger is generated for it.
  securities_executions_by_charge AS (
    SELECT cse.charge_id,
           min(COALESCE(pst.value_date, pst.trade_date)) AS min_date,
           max(COALESCE(pst.value_date, pst.trade_date)) AS max_date
    FROM accounter_schema.charges_securities_executions cse
    JOIN filtered_charges fc ON fc.id = cse.charge_id
    JOIN accounter_schema.poalim_securities_transactions pst ON pst.id = cse.execution_id
    GROUP BY cse.charge_id
  ),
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
        END::numeric,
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
      -- Cast enum arrays to TEXT[]: node-postgres has no array parser registered for the
      -- custom accounter_schema.currency OID, so a currency[] arrives in JS as the raw
      -- array literal ('{USD}') rather than an array. TEXT[] is parsed natively.
      tbc.fee_excluded_currency_array::TEXT[] AS transactions_fee_excluded_currencies,
      tbc.event_amount AS transactions_event_amount,
      CASE
        WHEN array_length(tbc.currency_array, 1) = 1 THEN tbc.currency_array[1]
        ELSE NULL::accounter_schema.currency
      END AS transactions_currency,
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
      -- See the TEXT[] cast note above.
      dbc.js_accountancy_currency_array::TEXT[] AS documents_accountancy_currencies,
      dbc.js_proforma_currency_array::TEXT[] AS documents_proforma_currencies,
      CASE
        WHEN array_length(dbc.currency_array, 1) = 1 THEN dbc.currency_array[1]
        ELSE NULL::accounter_schema.currency
      END AS documents_currency,
      dbc.invoices_count,
      dbc.receipts_count,
      dbc.documents_count,
      dbc.invalid_documents,
      dbc.open_docs_flag,
      bbc.business_array,
      bbc.filtered_business_array AS main_business_array,
      b.id AS business_id,
      COALESCE(b.can_settle_with_receipt, false) AS can_settle_with_receipt,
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
      COALESCE(b.no_invoices_required, false) AS no_invoices_required,
      c.documents_optional_flag
    FROM filtered_charges c
    LEFT JOIN transactions_by_charge tbc ON tbc.charge_id = c.id
    LEFT JOIN documents_by_charge dbc ON dbc.charge_id = c.id
    LEFT JOIN businesses_by_charge bbc ON bbc.charge_id = c.id
    LEFT JOIN accounter_schema.businesses b
      ON b.id = bbc.filtered_business_array[1]
      AND array_length(bbc.filtered_business_array, 1) = 1
    LEFT JOIN accounter_schema.business_tax_category_match tcm
      ON tcm.business_id = b.id
      AND tcm.owner_id = c.owner_id
    LEFT JOIN tags_by_charge tgc ON tgc.charge_id = c.id
    LEFT JOIN accounter_schema.business_trip_charges btc ON btc.charge_id = c.id
    LEFT JOIN ledger_by_charge lbc ON lbc.charge_id = c.id
    LEFT JOIN securities_executions_by_charge sebc ON sebc.charge_id = c.id
    LEFT JOIN years_of_relevance y ON y.charge_id = c.id
    LEFT JOIN (
      SELECT DISTINCT charge_id
      FROM accounter_schema.depreciation
    ) d ON d.charge_id = c.id
  ),
  -- The mi_* CTEs feed the missing-info filter below and read nothing unless it is on.
  -- getAllSecurityBusinessIds
  mi_security_businesses AS (
    SELECT bs.id FROM accounter_schema.businesses_securities bs WHERE $isMissingInfo = 1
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
    WHERE $isMissingInfo = 1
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
        JOIN filtered_charges fc ON fc.id = t.charge_id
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
      ) AS missing_allocation_number
    FROM accounter_schema.documents d
    JOIN filtered_charges fc ON fc.id = d.charge_id
    JOIN accounter_schema.user_context uc ON uc.owner_id = fc.owner_id
    WHERE $isMissingInfo = 1
    GROUP BY d.charge_id
  ),
  -- One row per charge, so the list below joins the lot once
  mi_facts AS (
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
    LEFT JOIN mi_documents md ON md.charge_id = fc.id
    WHERE $isMissingInfo = 1
  )
  SELECT
    ec.*,
    ABS(ec.event_amount) as abs_event_amount,
    COUNT(*) OVER () AS total_count,
    mi.missing_info
  FROM enriched_charges ec
  -- What validateCharge (helpers/validate.helper.ts) reports a charge as missing, worked out in
  -- SQL so the list can filter by it. Same reasons, same order, and each step names the TypeScript
  -- it mirrors. Two deliberate differences: it uses the admin context of the owner of each charge
  -- (the TypeScript uses that of the request), and an invoice whose exchange rate is missing counts
  -- as missing its allocation number (the TypeScript throws). Computed only when the filter asks
  -- for it. The steps are per-charge expressions over the CTEs above, each ending in OFFSET 0 so
  -- Postgres computes it once: without it the planner copies a step into every expression that
  -- reads it.
  LEFT JOIN mi_facts f ON f.charge_id = ec.id
  LEFT JOIN LATERAL (
    SELECT biz.main_business_id, ct.charge_type, ct.is_general_fees, req.*
    FROM (
      -- getChargeBusinesses: the candidates for main counterparty
      SELECT
        COALESCE(ec.main_business_array, '{}'::UUID[]) AS sql_main,
        COALESCE(ec.main_business_array, '{}'::UUID[]) || ARRAY(
          SELECT unnest(f.linked_business_ids)
          EXCEPT
          SELECT unnest(COALESCE(ec.main_business_array, '{}'::UUID[]))
        ) AS candidates,
        COALESCE(ec.business_array, '{}'::UUID[])
          || f.linked_business_ids AS all_business_ids,
        (SELECT COALESCE(array_agg(sb.id), '{}'::UUID[]) FROM mi_security_businesses sb) AS security_ids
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
    -- getChargeType / deriveChargeType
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
        -- account_array is already distinct
        WHEN cardinality(array_remove(ec.account_array, NULL)) > 1 THEN 'INTERNAL'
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
      COALESCE(ec.tax_category_id = f.general_fee_tax_category_id, FALSE) AS is_general_fees
      OFFSET 0
    ) ct
    CROSS JOIN LATERAL (
      SELECT
        ct.charge_type = 'FOREIGN_SECURITIES' AND f.has_executions AS books_security_executions,
        ct.charge_type = 'FOREIGN_SECURITIES' AND biz.spans_several_securities AS is_multi_security,
        ct.charge_type IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ct.is_general_fees AS business_not_required
      OFFSET 0
    ) req
    WHERE $isMissingInfo = 1
  ) mb ON TRUE
  LEFT JOIN accounter_schema.businesses b
    ON NOT mb.business_not_required AND b.id = mb.main_business_id
  LEFT JOIN LATERAL (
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
        -- String.prototype.trim: whitespace and line terminators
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
    ) r
    WHERE $isMissingInfo = 1 AND f.charge_id IS NOT NULL
  ) mi ON TRUE
  WHERE
  ($isBusinessIds = 0 OR ec.business_array && $businessIds)
  AND ($isExcludedBusinessIds = 0 OR NOT COALESCE(ec.business_array && $excludedBusinessIds, FALSE))
  AND ($fromDate ::TEXT IS NULL OR COALESCE(ec.documents_min_date, ec.transactions_min_event_date, ec.securities_executions_min_date) >= $fromDate ::DATE)
  AND ($fromAnyDate ::TEXT IS NULL OR GREATEST(ec.documents_max_date, ec.transactions_max_event_date, ec.transactions_max_debit_date, ec.ledger_max_invoice_date, ec.ledger_max_value_date, ec.securities_executions_max_date) >= $fromAnyDate ::DATE)
  AND ($toDate ::TEXT IS NULL OR COALESCE(ec.documents_max_date, ec.transactions_max_event_date, ec.securities_executions_max_date) <= $toDate ::DATE)
  AND ($toAnyDate ::TEXT IS NULL OR LEAST(ec.documents_min_date, ec.transactions_min_event_date, ec.transactions_min_debit_date, ec.ledger_min_invoice_date, ec.ledger_min_value_date, ec.securities_executions_min_date) <= $toAnyDate ::DATE)
  AND ($chargeType = 'ALL' OR ($chargeType = 'INCOME' AND ec.transactions_event_amount > 0) OR ($chargeType = 'EXPENSE' AND ec.transactions_event_amount <= 0))
  AND ($type::accounter_schema.charge_type IS NULL OR ec.type = $type)
  AND ($withoutInvoice = FALSE OR COALESCE(ec.invoices_count, 0) = 0)
  AND ($withoutReceipt = FALSE OR (COALESCE(ec.receipts_count, 0) = 0 AND (ec.no_invoices_required IS FALSE)))
  AND ($withoutDocuments = FALSE OR COALESCE(ec.documents_count, 0) = 0)
  AND ($withoutTransactions = FALSE OR COALESCE(ec.transactions_count, 0) = 0)
  AND ($withOpenDocuments = FALSE OR ec.open_docs_flag IS TRUE)
  AND ($withoutLedger = FALSE OR COALESCE(ec.ledger_count, 0) = 0)
  AND ($isAccountantStatuses = 0 OR ec.accountant_status = ANY ($accountantStatuses::accounter_schema.accountant_status[]))
  AND ($isTags = 0 OR ec.tags && $tags)
  AND ($isExcludedTags = 0 OR NOT COALESCE(ec.tags && $excludedTags, FALSE))
  AND ($withoutTags = FALSE OR COALESCE(array_length(ec.tags, 1), 0) = 0)
  AND ($isBusinessTripIds = 0 OR ec.business_trip_id = ANY ($businessTripIds::uuid[]))
  AND ($isAccountIds = 0 OR ec.account_array && $accountIds::uuid[])
  AND ($isExcludedAccountIds = 0 OR NOT COALESCE(ec.account_array && $excludedAccountIds::uuid[], FALSE))
  AND ($withMissingCounterparty = FALSE OR COALESCE(ec.missing_counterparty_transactions, false) = true OR COALESCE(ec.missing_counterparty_documents, false) = true)
  AND ($isMissingInfo = 0 OR mi.missing_info && $missingInfo::TEXT[])
  ORDER BY
  CASE WHEN $asc = true AND $sortColumn = 'event_date' THEN (COALESCE(ec.transactions_min_debit_date, ec.transactions_min_event_date, ec.documents_min_date, ec.ledger_min_value_date, ec.ledger_min_invoice_date, ec.securities_executions_min_date), COALESCE(ec.documents_min_date, ec.transactions_min_event_date), ec.id) END ASC,
  CASE WHEN $asc = false AND $sortColumn = 'event_date' THEN (COALESCE(ec.transactions_min_debit_date, ec.transactions_min_event_date, ec.documents_min_date, ec.ledger_min_value_date, ec.ledger_min_invoice_date, ec.securities_executions_min_date), COALESCE(ec.documents_min_date, ec.transactions_min_event_date), ec.id) END DESC,
  CASE WHEN $asc = true AND $sortColumn = 'event_amount' THEN (ec.event_amount, ec.id) END ASC,
  CASE WHEN $asc = false AND $sortColumn = 'event_amount' THEN (ec.event_amount, ec.id) END DESC,
  CASE WHEN $asc = true AND $sortColumn = 'abs_event_amount' THEN ABS(cast(ec.event_amount as DECIMAL)) END ASC,
  CASE WHEN $asc = false AND $sortColumn = 'abs_event_amount' THEN ABS(cast(ec.event_amount as DECIMAL)) END DESC,
  ec.id
  LIMIT $limit OFFSET $offset;
  `;

const getSimilarCharges = sql<IGetSimilarChargesQuery>`
      WITH owner_charges AS (
        SELECT c.*
        FROM accounter_schema.charges c
        WHERE c.owner_id = $ownerId
      ),
      transactions_by_charge AS (
        SELECT t.charge_id,
               min(t.event_date) AS min_event_date,
               max(t.event_date) AS max_event_date,
               min(COALESCE(t.debit_date_override, t.debit_date)) AS min_debit_date,
               max(COALESCE(t.debit_date_override, t.debit_date)) AS max_debit_date,
               sum(t.amount) AS event_amount,
               count(*) AS transactions_count,
               count(*) FILTER (
                 WHERE t.business_id IS NULL
                 OR COALESCE(t.debit_date_override, t.debit_date) IS NULL
               ) > 0 AS invalid_transactions,
               array_agg(DISTINCT t.currency) AS currency_array
        FROM accounter_schema.transactions t
        JOIN owner_charges oc ON oc.id = t.charge_id
        GROUP BY t.charge_id
      ),
      documents_by_charge AS (
        SELECT d.charge_id,
               min(d.date) FILTER (
                 WHERE d.type = ANY (
                   ARRAY[
                     'INVOICE'::accounter_schema.document_type,
                     'INVOICE_RECEIPT'::accounter_schema.document_type,
                     'RECEIPT'::accounter_schema.document_type,
                     'CREDIT_INVOICE'::accounter_schema.document_type
                   ]
                 )
               ) AS min_event_date,
               min(d.date) AS min_any_event_date,
               max(d.date) FILTER (
                 WHERE d.type = ANY (
                   ARRAY[
                     'INVOICE'::accounter_schema.document_type,
                     'INVOICE_RECEIPT'::accounter_schema.document_type,
                     'RECEIPT'::accounter_schema.document_type,
                     'CREDIT_INVOICE'::accounter_schema.document_type
                   ]
                 )
               ) AS max_event_date,
               max(d.date) AS max_any_event_date,
               sum(
                 d.total_amount *
                 CASE
                   WHEN d.creditor_id = oc.owner_id THEN 1
                   ELSE '-1'::integer
                 END::double precision
               ) FILTER (
                 WHERE businesses.can_settle_with_receipt = true
                 AND (
                   d.type = ANY (
                     ARRAY[
                       'RECEIPT'::accounter_schema.document_type,
                       'INVOICE_RECEIPT'::accounter_schema.document_type
                     ]
                   )
                 )
               ) AS receipt_event_amount,
               sum(
                 d.total_amount *
                 CASE
                   WHEN d.creditor_id = oc.owner_id THEN 1
                   ELSE '-1'::integer
                 END::double precision
               ) FILTER (
                 WHERE d.type = ANY (
                   ARRAY[
                     'INVOICE'::accounter_schema.document_type,
                     'INVOICE_RECEIPT'::accounter_schema.document_type,
                     'CREDIT_INVOICE'::accounter_schema.document_type
                   ]
                 )
               ) AS invoice_event_amount,
               sum(
                 d.vat_amount *
                 CASE
                   WHEN d.creditor_id = oc.owner_id THEN 1
                   ELSE '-1'::integer
                 END::double precision
               ) FILTER (
                 WHERE businesses.can_settle_with_receipt = true
                 AND (
                   d.type = ANY (
                     ARRAY[
                       'RECEIPT'::accounter_schema.document_type,
                       'INVOICE_RECEIPT'::accounter_schema.document_type
                     ]
                   )
                 )
               ) AS receipt_vat_amount,
               sum(
                 d.vat_amount *
                 CASE
                   WHEN d.creditor_id = oc.owner_id THEN 1
                   ELSE '-1'::integer
                 END::double precision
               ) FILTER (
                 WHERE d.type = ANY (
                   ARRAY[
                     'INVOICE'::accounter_schema.document_type,
                     'INVOICE_RECEIPT'::accounter_schema.document_type,
                     'CREDIT_INVOICE'::accounter_schema.document_type
                   ]
                 )
               ) AS invoice_vat_amount,
               count(*) FILTER (
                 WHERE d.type = ANY (
                   ARRAY[
                     'INVOICE'::accounter_schema.document_type,
                     'INVOICE_RECEIPT'::accounter_schema.document_type,
                     'CREDIT_INVOICE'::accounter_schema.document_type
                   ]
                 )
               ) AS invoices_count,
               count(*) FILTER (
                 WHERE d.type = ANY (
                   ARRAY[
                     'RECEIPT'::accounter_schema.document_type,
                     'INVOICE_RECEIPT'::accounter_schema.document_type
                   ]
                 )
               ) AS receipts_count,
               count(*) AS documents_count,
               count(*) FILTER (
                 WHERE (
                   d.type = ANY (
                     ARRAY[
                       'INVOICE'::accounter_schema.document_type,
                       'INVOICE_RECEIPT'::accounter_schema.document_type,
                       'RECEIPT'::accounter_schema.document_type,
                       'CREDIT_INVOICE'::accounter_schema.document_type
                     ]
                   )
                 )
                 AND (
                   d.debtor_id IS NULL
                   OR d.creditor_id IS NULL
                   OR d.date IS NULL
                   OR d.serial_number IS NULL
                   OR d.vat_amount IS NULL
                   OR d.total_amount IS NULL
                   OR d.charge_id IS NULL
                   OR d.currency_code IS NULL
                 )
                 OR d.type = 'UNPROCESSED'::accounter_schema.document_type
               ) > 0 AS invalid_documents,
               array_agg(d.currency_code) FILTER (
                 WHERE (
                   businesses.can_settle_with_receipt = true
                   AND d.type = ANY (
                     ARRAY[
                       'RECEIPT'::accounter_schema.document_type,
                       'INVOICE_RECEIPT'::accounter_schema.document_type
                     ]
                   )
                 )
                 OR d.type = ANY (
                   ARRAY[
                     'INVOICE'::accounter_schema.document_type,
                     'INVOICE_RECEIPT'::accounter_schema.document_type,
                     'CREDIT_INVOICE'::accounter_schema.document_type
                   ]
                 )
               ) AS currency_array,
               COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false) AS open_docs_flag
        FROM accounter_schema.documents d
        JOIN owner_charges oc ON oc.id = d.charge_id
        LEFT JOIN accounter_schema.businesses
          ON (
            d.creditor_id = oc.owner_id
            AND d.debtor_id = businesses.id
          )
          OR (
            d.creditor_id = businesses.id
            AND d.debtor_id = oc.owner_id
          )
        LEFT JOIN accounter_schema.documents_issued doc_issued ON d.id = doc_issued.id
        GROUP BY d.charge_id
      ),
      businesses_by_charge AS (
        SELECT base.charge_id,
               array_remove(base.business_array, oc.owner_id) AS business_array,
               array_remove(base.filtered_business_array, oc.owner_id) AS filtered_business_array
        FROM (
          SELECT b.charge_id,
                 array_agg(DISTINCT b.business_id) AS business_array,
                 array_remove(
                   array_agg(
                     DISTINCT CASE
                       WHEN b.is_fee THEN NULL::uuid
                       ELSE b.business_id
                     END
                   ),
                   NULL::uuid
                 ) AS filtered_business_array
          FROM (
            SELECT t.charge_id, t.business_id, t.is_fee
            FROM accounter_schema.transactions t
            JOIN owner_charges oc ON oc.id = t.charge_id
            WHERE t.business_id IS NOT NULL

            UNION

            SELECT d.charge_id, d.creditor_id, false AS is_fee
            FROM accounter_schema.documents d
            JOIN owner_charges oc ON oc.id = d.charge_id
            WHERE d.creditor_id IS NOT NULL

            UNION

            SELECT d.charge_id, d.debtor_id, false AS is_fee
            FROM accounter_schema.documents d
            JOIN owner_charges oc ON oc.id = d.charge_id
            WHERE d.debtor_id IS NOT NULL

            UNION

            SELECT lr.charge_id, lr.credit_entity1, true AS is_fee
            FROM accounter_schema.ledger_records lr
            JOIN owner_charges oc ON oc.id = lr.charge_id
            WHERE lr.credit_entity1 IS NOT NULL

            UNION

            SELECT lr.charge_id, lr.credit_entity2, true AS is_fee
            FROM accounter_schema.ledger_records lr
            JOIN owner_charges oc ON oc.id = lr.charge_id
            WHERE lr.credit_entity2 IS NOT NULL

            UNION

            SELECT lr.charge_id, lr.debit_entity1, true AS is_fee
            FROM accounter_schema.ledger_records lr
            JOIN owner_charges oc ON oc.id = lr.charge_id
            WHERE lr.debit_entity1 IS NOT NULL

            UNION

            SELECT lr.charge_id, lr.debit_entity2, true AS is_fee
            FROM accounter_schema.ledger_records lr
            JOIN owner_charges oc ON oc.id = lr.charge_id
            WHERE lr.debit_entity2 IS NOT NULL
          ) b
          GROUP BY b.charge_id
        ) base
        JOIN owner_charges oc ON oc.id = base.charge_id
      ),
      tags_by_charge AS (
        SELECT ct.charge_id,
               array_agg(ct.tag_id) AS tags_array
        FROM accounter_schema.charge_tags ct
        JOIN owner_charges oc ON oc.id = ct.charge_id
        GROUP BY ct.charge_id
      ),
      ledger_by_charge AS (
        SELECT count(DISTINCT x.id) AS ledger_count,
               array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid) AS ledger_financial_entities,
               min(x.value_date) AS min_value_date,
               max(x.value_date) AS max_value_date,
               min(x.invoice_date) AS min_invoice_date,
               max(x.invoice_date) AS max_invoice_date,
               x.charge_id
        FROM (
          SELECT lr.charge_id,
                 lr.id,
                 lr.value_date,
                 lr.invoice_date,
                 unnest(
                   ARRAY[
                     lr.credit_entity1,
                     lr.credit_entity2,
                     lr.debit_entity1,
                     lr.debit_entity2
                   ]
                 ) AS financial_entity
          FROM accounter_schema.ledger_records lr
          JOIN owner_charges oc ON oc.id = lr.charge_id
        ) x
        GROUP BY x.charge_id
      )
      SELECT
        c.*
      FROM owner_charges c
      LEFT JOIN transactions_by_charge tbc ON tbc.charge_id = c.id
      LEFT JOIN documents_by_charge dbc ON dbc.charge_id = c.id
      LEFT JOIN businesses_by_charge bbc ON bbc.charge_id = c.id
      LEFT JOIN accounter_schema.businesses b
        ON b.id = bbc.filtered_business_array[1]
        AND array_length(bbc.filtered_business_array, 1) = 1
      LEFT JOIN tags_by_charge tgc ON tgc.charge_id = c.id
      LEFT JOIN ledger_by_charge lbc ON lbc.charge_id = c.id
      WHERE ($withMissingTags IS NOT TRUE OR tgc.tags_array IS NULL)
        AND ($withMissingDescription IS NOT TRUE OR c.user_description IS NULL)
        AND (
          $tagsDifferentThan::UUID[] IS NULL
          OR NOT ((tgc.tags_array @> $tagsDifferentThan) AND (tgc.tags_array <@ $tagsDifferentThan))
        )
        AND (
          $descriptionDifferentThan::TEXT IS NULL
          OR c.user_description IS DISTINCT FROM $descriptionDifferentThan
        )
        AND (
          (b.id IS NOT NULL AND b.id = $businessId)
          OR (
            bbc.business_array IS NOT NULL
            AND bbc.business_array @> $businessArray
            AND bbc.business_array <@ $businessArray
          )
        )
      ORDER BY (
        COALESCE(
          COALESCE(dbc.min_event_date, dbc.min_any_event_date),
          tbc.min_debit_date,
          tbc.min_event_date,
          lbc.min_value_date,
          lbc.min_invoice_date
        ),
        COALESCE(tbc.min_event_date, COALESCE(dbc.min_event_date, dbc.min_any_event_date)),
        c.id
      ) DESC;`;

type IGetAdjustedChargesByFiltersParams = Optional<
  Omit<
    IGetChargesByFiltersParams,
    | 'isOwnerIds'
    | 'isBusinessIds'
    | 'businessIds'
    | 'isIDs'
    | 'isTags'
    | 'tags'
    | 'isBusinessTripIds'
    | 'businessTripIds'
    | 'isAccountIds'
    | 'accountIds'
    | 'freeTextNumeric'
    | 'isExcludedBusinessIds'
    | 'excludedBusinessIds'
    | 'isExcludedTags'
    | 'excludedTags'
    | 'isExcludedAccountIds'
    | 'excludedAccountIds'
    | 'excludedFreeTextNumeric'
    | 'isMissingInfo'
    | 'missingInfo'
    | 'dividendPaymentBusinessIds'
  >,
  'ownerIds' | 'IDs' | 'asc' | 'sortColumn' | 'toDate' | 'fromDate'
> & {
  /** Charges missing any of these, as validateCharge reports them. */
  missingInfo?: readonly MissingChargeInfo[] | null;
  toDate?: TimelessDateString | null;
  fromDate?: TimelessDateString | null;
  tags?: readonly string[] | null;
  businessIds?: readonly string[] | null;
  businessTripIds?: readonly string[] | null;
  accountIds?: readonly string[] | null;
  excludedBusinessIds?: readonly string[] | null;
  excludedTags?: readonly string[] | null;
  excludedAccountIds?: readonly string[] | null;
};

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

  public getChargesByFilters(params: IGetAdjustedChargesByFiltersParams) {
    const isOwnerIds = !!params?.ownerIds?.filter(Boolean).length;
    const isBusinessIds = !!params?.businessIds?.filter(Boolean).length;
    const isIDs = !!params?.IDs?.length;
    const isTags = !!params?.tags?.length;
    const isAccountantStatuses = !!params?.accountantStatuses?.length;
    const isBusinessTripIds = !!params?.businessTripIds?.filter(Boolean).length;
    const isAccountIds = !!params?.accountIds?.filter(Boolean).length;
    const isExcludedBusinessIds = !!params?.excludedBusinessIds?.filter(Boolean).length;
    const isExcludedTags = !!params?.excludedTags?.length;
    const isExcludedAccountIds = !!params?.excludedAccountIds?.filter(Boolean).length;
    const isMissingInfo = !!params?.missingInfo?.length;
    // A value in both an include and its exclude list is dropped: the predicates are
    // ANDed in SQL, so exclude wins.
    const freeText = normalizeSearchText(params.freeText);
    const excludedFreeText = normalizeSearchText(params.excludedFreeText);

    const defaults = {
      asc: false,
      sortColumn: 'event_date',
    };

    const fullParams: IGetChargesByFiltersParams = {
      ...defaults,
      isOwnerIds: isOwnerIds ? 1 : 0,
      isBusinessIds: isBusinessIds ? 1 : 0,
      isIDs: isIDs ? 1 : 0,
      isTags: isTags ? 1 : 0,
      isAccountantStatuses: isAccountantStatuses ? 1 : 0,
      isBusinessTripIds: isBusinessTripIds ? 1 : 0,
      isAccountIds: isAccountIds ? 1 : 0,
      isExcludedBusinessIds: isExcludedBusinessIds ? 1 : 0,
      isExcludedTags: isExcludedTags ? 1 : 0,
      isExcludedAccountIds: isExcludedAccountIds ? 1 : 0,
      ...params,
      fromDate: params.fromDate ?? null,
      toDate: params.toDate ?? null,
      ownerIds: isOwnerIds ? params.ownerIds! : [null],
      businessIds: isBusinessIds ? (params.businessIds! as string[]) : null,
      IDs: isIDs ? params.IDs! : [null],
      tags: isTags ? (params.tags! as string[]) : null,
      businessTripIds: isBusinessTripIds ? (params.businessTripIds! as string[]) : null,
      accountIds: isAccountIds ? (params.accountIds! as string[]) : null,
      excludedBusinessIds: isExcludedBusinessIds ? (params.excludedBusinessIds! as string[]) : null,
      excludedTags: isExcludedTags ? (params.excludedTags! as string[]) : null,
      excludedAccountIds: isExcludedAccountIds ? (params.excludedAccountIds! as string[]) : null,
      withMissingCounterparty: params.withMissingCounterparty ?? false,
      chargeType: params.chargeType ?? 'ALL',
      withoutInvoice: params.withoutInvoice ?? false,
      withoutReceipt: params.withoutReceipt ?? false,
      withoutDocuments: params.withoutDocuments ?? false,
      withOpenDocuments: params.withOpenDocuments ?? false,
      withoutTransactions: params.withoutTransactions ?? false,
      withoutLedger: params.withoutLedger ?? false,
      withoutTags: params.withoutTags ?? false,
      accountantStatuses: isAccountantStatuses ? params.accountantStatuses! : null,
      // Normalized here rather than at the callers: this is the single chokepoint in
      // front of the SQL, and several resolvers build these params independently.
      freeText,
      freeTextNumeric: toNumericSearchText(freeText),
      excludedFreeText,
      excludedFreeTextNumeric: toNumericSearchText(excludedFreeText),
      // Unset means every matching charge; only the paged lists pass these.
      limit: params.limit ?? null,
      offset: params.offset ?? null,
      isMissingInfo: isMissingInfo ? 1 : 0,
      missingInfo: isMissingInfo ? [...params.missingInfo!] : null,
      dividendPaymentBusinessIds: [...DIVIDEND_PAYMENT_BUSINESS_IDS],
    };
    return getChargesByFilters.run(fullParams, this.db).then(charges => {
      // The enriched rows are supersets of the plain charge rows — prime the
      // by-id loader so field-resolver helpers don't re-fetch the same charges.
      charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
      return charges;
    }) as Promise<IGetChargesByFiltersResult[]>;
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return getSimilarCharges.run(params, this.db) as Promise<IGetChargesByFiltersResult[]>;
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
