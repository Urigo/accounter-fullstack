/**
 * The types `ChargesProvider` takes and returns, under the names pgtyped used to generate for them.
 *
 * A row of `charges` is Prisma's `charges` model, generated from `prisma/schema.prisma`. The rows of
 * the SQL-only queries (the filtered list with its aggregates) and every parameter object are
 * declared here by hand: Prisma infers no type for SQL it does not build.
 */
import type { charges } from '../../__generated__/prisma/client.js';
import type { accountant_status, charge_type } from '../../__generated__/prisma/enums.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { currency } from '../transactions/types.js';

export type { accountant_status, charge_type, currency };

export type NumberOrString = number | string;
export type stringArray = string[];
export type accountant_statusArray = accountant_status[];
export type charge_typeArray = charge_type[];
export type TimelessDateStringArray = TimelessDateString[];

type IdList = readonly (string | null | void)[];

/** One row of `accounter_schema.charges`, as the Prisma Client returns it. */
export type ChargeRow = charges;

export type IGetChargesByIdsResult = ChargeRow;
export type IGetChargesByMissingRequiredInfoResult = ChargeRow;
export type IUpdateChargeResult = ChargeRow;
export type IBatchUpdateChargesResult = ChargeRow;
export type IUpdateChargesDescriptionAndTypeResult = ChargeRow;
export type IUpdateAccountantApprovalResult = ChargeRow;
export type IGenerateChargeResult = ChargeRow;
export type IGetSimilarChargesResult = ChargeRow;
export type IDeleteChargesByIdsResult = void;

export type IGetChargesByTransactionIdsResult = ChargeRow & { transaction_id: string };

export interface IGetChargesByIdsParams {
  chargeIds: IdList;
}

export interface IGetChargesByTransactionIdsParams {
  transactionIds: IdList;
}

/** The charge fields an update sets; a null or missing one keeps the stored value. */
interface ChargeFieldUpdates {
  accountantStatus?: accountant_status | null | void;
  isInvoicePaymentDifferentCurrency?: boolean | null | void;
  isProperty?: boolean | null | void;
  optionalDocuments?: boolean | null | void;
  optionalVAT?: boolean | null | void;
  taxCategoryId?: string | null | void;
  type?: charge_type | null | void;
  userDescription?: string | null | void;
}

export interface IUpdateChargeParams extends ChargeFieldUpdates {
  chargeId?: string | null | void;
}

export interface IBatchUpdateChargesParams extends ChargeFieldUpdates {
  chargeIds: IdList;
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

export interface IDeleteChargesByIdsParams {
  chargeIds: IdList;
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

/**
 * The flat parameter object of the filtered list. The `is*` flags and the derived values are what
 * the old single statement read; `getChargesByFilters` still accepts the same caller-facing subset
 * (see `IGetAdjustedChargesByFiltersParams` in the provider).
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
  IDs: IdList;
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
  ownerIds: IdList;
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

/**
 * A row of the filtered list: the charge's own columns, then what `enriched_charges` aggregates
 * from its transactions, documents, ledger and the rest. Values are as `pg` parses them: `numeric`
 * and `bigint` as strings, `date` as `TimelessDateString`, `double precision` as numbers.
 */
export type IGetChargesByFiltersResult = Pick<
  ChargeRow,
  | 'id'
  | 'owner_id'
  | 'is_property'
  | 'accountant_status'
  | 'user_description'
  | 'created_at'
  | 'updated_at'
  | 'tax_category_id'
  | 'invoice_payment_currency_diff'
  | 'type'
  | 'optional_vat'
  | 'documents_optional_flag'
> & {
  event_amount: string | null;
  transactions_min_event_date: TimelessDateString | null;
  transactions_max_event_date: TimelessDateString | null;
  transactions_min_debit_date: TimelessDateString | null;
  transactions_max_debit_date: TimelessDateString | null;
  transactions_min_debit_timestamp: Date | null;
  transactions_max_debit_timestamp: Date | null;
  transactions_fee_excluded_amount: string | null;
  account_array: stringArray | null;
  transactions_fee_excluded_currencies: stringArray | null;
  transactions_event_amount: string | null;
  transactions_currency: currency | null;
  transactions_count: string | null;
  invalid_transactions: boolean | null;
  missing_counterparty_transactions: boolean | null;
  missing_counterparty_documents: boolean | null;
  documents_min_date: TimelessDateString | null;
  documents_max_date: TimelessDateString | null;
  documents_event_amount: number | null;
  documents_vat_amount: number | null;
  documents_invoice_amount: number | null;
  documents_receipt_amount: number | null;
  documents_proforma_amount: number | null;
  documents_invoice_vat_amount: number | null;
  documents_receipt_vat_amount: number | null;
  documents_accountancy_currencies: stringArray | null;
  documents_proforma_currencies: stringArray | null;
  documents_currency: currency | null;
  invoices_count: string | null;
  receipts_count: string | null;
  documents_count: string | null;
  invalid_documents: boolean | null;
  open_docs_flag: boolean | null;
  business_array: stringArray | null;
  main_business_array: stringArray | null;
  // pgtyped typed this LEFT JOINed column as non-null; kept so callers type-check unchanged.
  business_id: string;
  can_settle_with_receipt: boolean | null;
  tags: stringArray | null;
  business_trip_id: string | null;
  ledger_count: string | null;
  ledger_financial_entities: stringArray | null;
  ledger_min_value_date: TimelessDateString | null;
  ledger_max_value_date: TimelessDateString | null;
  ledger_min_invoice_date: TimelessDateString | null;
  ledger_max_invoice_date: TimelessDateString | null;
  securities_executions_min_date: TimelessDateString | null;
  securities_executions_max_date: TimelessDateString | null;
  years_of_relevance: TimelessDateStringArray | null;
  no_invoices_required: boolean | null;
  abs_event_amount: string | null;
  total_count: string | null;
  missing_info: stringArray | null;
};
