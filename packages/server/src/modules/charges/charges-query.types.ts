/**
 * Row and parameter types of the charges provider's queries.
 *
 * pgtyped used to generate these from the SQL in `providers/charges.provider.ts`. The provider is
 * built with Knex now, which does not read the database schema, so the table row below is written
 * by hand and registered with Knex (`knex/types/tables`), and Knex infers the result of every query
 * that selects whole charge rows from it. `getChargesByFilters` computes its columns in SQL, which
 * Knex cannot type, so its row is declared here too. The names and shapes are the ones pgtyped
 * generated, so the ~40 files that import them did not change.
 */
import type { Knex } from 'knex';
import type { TimelessDateString } from '../../shared/types/index.js';

export type accountant_status = 'APPROVED' | 'PENDING' | 'UNAPPROVED';

export type charge_type =
  | 'BANK_DEPOSIT'
  | 'BUSINESS_TRIP'
  | 'COMMON'
  | 'CONVERSION'
  | 'CREDITCARD_BANK'
  | 'DIVIDEND'
  | 'FINANCIAL'
  | 'FOREIGN_SECURITIES'
  | 'INTERNAL'
  | 'PAYROLL'
  | 'VAT';

export type currency =
  'AUD' | 'CAD' | 'ETH' | 'EUR' | 'GBP' | 'GRT' | 'ILS' | 'JPY' | 'SEK' | 'USD' | 'USDC';

export type NumberOrString = number | string;
export type TimelessDateStringArray = TimelessDateString[];
export type accountant_statusArray = accountant_status[];
export type charge_typeArray = charge_type[];
export type stringArray = string[];

/** A row of `accounter_schema.charges`. */
export interface ChargeRow {
  accountant_status: accountant_status;
  created_at: Date;
  documents_optional_flag: boolean;
  id: string;
  invoice_payment_currency_diff: boolean | null;
  is_property: boolean;
  optional_vat: boolean;
  owner_id: string;
  tax_category_id: string | null;
  type: charge_type | null;
  updated_at: Date;
  user_description: string | null;
}

/**
 * What an insert or update may write: a value or an SQL expression. Every field may be NULL, as
 * every pgtyped parameter could be: Postgres, not the type, rejects NULL in a NOT NULL column.
 */
type ChargeWrite = { [K in keyof ChargeRow]?: ChargeRow[K] | null | Knex.Raw };

declare module 'knex/types/tables' {
  interface Tables {
    'accounter_schema.charges': Knex.CompositeTableType<ChargeRow, ChargeWrite, ChargeWrite>;
  }
}

// Results: whole charge rows, as Knex infers them from the table type.
export type IGetChargesByIdsResult = ChargeRow;
export type IGetChargesByMissingRequiredInfoResult = ChargeRow;
export type IUpdateChargeResult = ChargeRow;
export type IBatchUpdateChargesResult = ChargeRow;
export type IUpdateChargesDescriptionAndTypeResult = ChargeRow;
export type IUpdateAccountantApprovalResult = ChargeRow;
export type IGenerateChargeResult = ChargeRow;
export type IGetSimilarChargesResult = ChargeRow;
export type IDeleteChargesByIdsResult = void;

export interface IGetChargesByTransactionIdsResult extends ChargeRow {
  transaction_id: string;
}

/** A row of `getChargesByFilters`: the charge with everything the list computes for it. */
export interface IGetChargesByFiltersResult {
  abs_event_amount: string | null;
  account_array: stringArray | null;
  accountant_status: accountant_status;
  business_array: stringArray | null;
  business_id: string;
  business_trip_id: string | null;
  can_settle_with_receipt: boolean | null;
  created_at: Date;
  documents_accountancy_currencies: stringArray | null;
  documents_count: string | null;
  documents_currency: currency | null;
  documents_event_amount: number | null;
  documents_invoice_amount: number | null;
  documents_invoice_vat_amount: number | null;
  documents_max_date: TimelessDateString | null;
  documents_min_date: TimelessDateString | null;
  documents_optional_flag: boolean;
  documents_proforma_amount: number | null;
  documents_proforma_currencies: stringArray | null;
  documents_receipt_amount: number | null;
  documents_receipt_vat_amount: number | null;
  documents_vat_amount: number | null;
  event_amount: string | null;
  id: string;
  invalid_documents: boolean | null;
  invalid_transactions: boolean | null;
  invoice_payment_currency_diff: boolean | null;
  invoices_count: string | null;
  is_property: boolean;
  ledger_count: string | null;
  ledger_financial_entities: stringArray | null;
  ledger_max_invoice_date: TimelessDateString | null;
  ledger_max_value_date: TimelessDateString | null;
  ledger_min_invoice_date: TimelessDateString | null;
  ledger_min_value_date: TimelessDateString | null;
  main_business_array: stringArray | null;
  missing_counterparty_documents: boolean | null;
  missing_counterparty_transactions: boolean | null;
  missing_info: stringArray | null;
  no_invoices_required: boolean | null;
  open_docs_flag: boolean | null;
  optional_vat: boolean;
  owner_id: string;
  receipts_count: string | null;
  securities_executions_max_date: TimelessDateString | null;
  securities_executions_min_date: TimelessDateString | null;
  tags: stringArray | null;
  tax_category_id: string | null;
  total_count: string | null;
  transactions_count: string | null;
  transactions_currency: currency | null;
  transactions_event_amount: string | null;
  transactions_fee_excluded_amount: string | null;
  transactions_fee_excluded_currencies: stringArray | null;
  transactions_max_debit_date: TimelessDateString | null;
  transactions_max_debit_timestamp: Date | null;
  transactions_max_event_date: TimelessDateString | null;
  transactions_min_debit_date: TimelessDateString | null;
  transactions_min_debit_timestamp: Date | null;
  transactions_min_event_date: TimelessDateString | null;
  type: charge_type | null;
  updated_at: Date;
  user_description: string | null;
  years_of_relevance: TimelessDateStringArray | null;
}

// Parameters.

/** Fields a charge update sets; an unset field keeps the stored value. */
interface ChargeFieldsUpdate {
  accountantStatus?: accountant_status | null | void;
  isInvoicePaymentDifferentCurrency?: boolean | null | void;
  isProperty?: boolean | null | void;
  optionalDocuments?: boolean | null | void;
  optionalVAT?: boolean | null | void;
  taxCategoryId?: string | null | void;
  type?: charge_type | null | void;
  userDescription?: string | null | void;
}

export interface IGetChargesByIdsParams {
  chargeIds: readonly (string | null | void)[];
}

export interface IGetChargesByTransactionIdsParams {
  transactionIds: readonly (string | null | void)[];
}

export type IGetChargesByMissingRequiredInfoParams = void;

export interface IUpdateChargeParams extends ChargeFieldsUpdate {
  chargeId?: string | null | void;
}

export interface IBatchUpdateChargesParams extends ChargeFieldsUpdate {
  chargeIds: readonly (string | null | void)[];
}

export interface IUpdateChargesDescriptionAndTypeParams {
  chargeIds?: stringArray | null | void;
  types?: charge_typeArray | null | void;
  userDescriptions?: stringArray | null | void;
}

export interface IUpdateAccountantApprovalParams {
  accountantStatus?: accountant_status | null | void;
  chargeId?: string | null | void;
}

export interface IGenerateChargeParams {
  accountantStatus?: accountant_status | null | void;
  isProperty?: boolean | null | void;
  optionalDocuments?: boolean | null | void;
  optionalVAT?: boolean | null | void;
  ownerId?: string | null | void;
  taxCategoryId?: string | null | void;
  type?: charge_type | null | void;
  userDescription?: string | null | void;
}

/**
 * The parameters pgtyped generated for `getChargesByFilters`, including the `is*` flags its SQL
 * used to skip a predicate. The Knex query adds a predicate only when its filter is set, so it
 * reads none of the flags; the type stays because callers derive their filter types from it.
 */
export interface IGetChargesByFiltersParams {
  accountantStatuses?: accountant_statusArray | null | void;
  accountIds?: stringArray | null | void;
  asc?: boolean | null | void;
  businessIds?: stringArray | null | void;
  businessTripIds?: stringArray | null | void;
  chargeType?: string | null | void;
  dividendPaymentBusinessIds?: stringArray | null | void;
  excludedAccountIds?: stringArray | null | void;
  excludedBusinessIds?: stringArray | null | void;
  excludedFreeText?: string | null | void;
  excludedFreeTextNumeric?: string | null | void;
  excludedTags?: stringArray | null | void;
  freeText?: string | null | void;
  freeTextNumeric?: string | null | void;
  fromAnyDate?: string | null | void;
  fromDate?: string | null | void;
  IDs: readonly (string | null | void)[];
  isAccountantStatuses?: number | null | void;
  isAccountIds?: number | null | void;
  isBusinessIds?: number | null | void;
  isBusinessTripIds?: number | null | void;
  isExcludedAccountIds?: number | null | void;
  isExcludedBusinessIds?: number | null | void;
  isExcludedTags?: number | null | void;
  isIDs?: number | null | void;
  isMissingInfo?: number | null | void;
  isOwnerIds?: number | null | void;
  isTags?: number | null | void;
  limit?: NumberOrString | null | void;
  missingInfo?: stringArray | null | void;
  offset?: NumberOrString | null | void;
  ownerIds: readonly (string | null | void)[];
  sortColumn?: string | null | void;
  tags?: stringArray | null | void;
  toAnyDate?: string | null | void;
  toDate?: string | null | void;
  type?: charge_type | null | void;
  withMissingCounterparty?: boolean | null | void;
  withOpenDocuments?: boolean | null | void;
  withoutDocuments?: boolean | null | void;
  withoutInvoice?: boolean | null | void;
  withoutLedger?: boolean | null | void;
  withoutReceipt?: boolean | null | void;
  withoutTags?: boolean | null | void;
  withoutTransactions?: boolean | null | void;
}

export interface IGetSimilarChargesParams {
  businessArray?: stringArray | null | void;
  businessId?: string | null | void;
  descriptionDifferentThan?: string | null | void;
  ownerId?: string | null | void;
  tagsDifferentThan?: stringArray | null | void;
  withMissingDescription?: boolean | null | void;
  withMissingTags?: boolean | null | void;
}

export interface IDeleteChargesByIdsParams {
  chargeIds: readonly (string | null | void)[];
}

// pgtyped's `{ params, result }` pairs, kept for any code that names a query by them.
type QueryOf<P, R> = { params: P; result: R };
export type IGetChargesByIdsQuery = QueryOf<IGetChargesByIdsParams, IGetChargesByIdsResult>;
export type IGetChargesByTransactionIdsQuery = QueryOf<
  IGetChargesByTransactionIdsParams,
  IGetChargesByTransactionIdsResult
>;
export type IGetChargesByMissingRequiredInfoQuery = QueryOf<
  IGetChargesByMissingRequiredInfoParams,
  IGetChargesByMissingRequiredInfoResult
>;
export type IUpdateChargeQuery = QueryOf<IUpdateChargeParams, IUpdateChargeResult>;
export type IBatchUpdateChargesQuery = QueryOf<
  IBatchUpdateChargesParams,
  IBatchUpdateChargesResult
>;
export type IUpdateChargesDescriptionAndTypeQuery = QueryOf<
  IUpdateChargesDescriptionAndTypeParams,
  IUpdateChargesDescriptionAndTypeResult
>;
export type IUpdateAccountantApprovalQuery = QueryOf<
  IUpdateAccountantApprovalParams,
  IUpdateAccountantApprovalResult
>;
export type IGenerateChargeQuery = QueryOf<IGenerateChargeParams, IGenerateChargeResult>;
export type IGetChargesByFiltersQuery = QueryOf<
  IGetChargesByFiltersParams,
  IGetChargesByFiltersResult
>;
export type IGetSimilarChargesQuery = QueryOf<IGetSimilarChargesParams, IGetSimilarChargesResult>;
export type IDeleteChargesByIdsQuery = QueryOf<
  IDeleteChargesByIdsParams,
  IDeleteChargesByIdsResult
>;
