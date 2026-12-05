/*
 * Row and parameter types of `ChargesProvider`, under the names pgtyped used to generate for it
 * (`__generated__/charges.types.ts`), which the rest of the server imports through `./types.ts`.
 *
 * Plain charge rows derive from the TypeORM entity. TypeORM does not type raw query results, so the
 * enriched row of `getChargesByFilters` and the method parameters are declared here, with the
 * shapes pgtyped inferred for them.
 */
import type { TimelessDateString } from '../../shared/types/index.js';
import type {
  accountant_status,
  charge_type,
  ChargeRow,
  currency,
} from './providers/charge.entity.js';

export type { accountant_status, charge_type, currency } from './providers/charge.entity.js';

export type NumberOrString = number | string;
export type stringArray = string[];
export type accountant_statusArray = accountant_status[];
export type charge_typeArray = charge_type[];
export type TimelessDateStringArray = TimelessDateString[];

/* Every statement that returns charge rows returns the full row. */
export type IGetChargesByIdsResult = ChargeRow;
export type IGetChargesByMissingRequiredInfoResult = ChargeRow;
export type IUpdateChargeResult = ChargeRow;
export type IBatchUpdateChargesResult = ChargeRow;
export type IUpdateChargesDescriptionAndTypeResult = ChargeRow;
export type IUpdateAccountantApprovalResult = ChargeRow;
export type IGenerateChargeResult = ChargeRow;
export type IGetSimilarChargesResult = ChargeRow;
export type IGetChargesByTransactionIdsResult = ChargeRow & { transaction_id: string };

/** The columns charge updates set; `null` or absent keeps the stored value. */
type ChargeFieldsUpdate = {
  accountantStatus?: accountant_status | null | void;
  isInvoicePaymentDifferentCurrency?: boolean | null | void;
  isProperty?: boolean | null | void;
  optionalDocuments?: boolean | null | void;
  optionalVAT?: boolean | null | void;
  taxCategoryId?: string | null | void;
  type?: charge_type | null | void;
  userDescription?: string | null | void;
};

export type IGetChargesByIdsParams = { chargeIds: readonly (string | null | void)[] };
export type IGetChargesByTransactionIdsParams = {
  transactionIds: readonly (string | null | void)[];
};
export type IUpdateChargeParams = ChargeFieldsUpdate & { chargeId?: string | null | void };
export type IBatchUpdateChargesParams = ChargeFieldsUpdate & {
  chargeIds: readonly (string | null | void)[];
};
export type IUpdateChargesDescriptionAndTypeParams = {
  chargeIds?: stringArray | null | void;
  types?: charge_typeArray | null | void;
  userDescriptions?: stringArray | null | void;
};
export type IUpdateAccountantApprovalParams = {
  accountantStatus?: accountant_status | null | void;
  chargeId?: string | null | void;
};
export type IGenerateChargeParams = Omit<
  ChargeFieldsUpdate,
  'isInvoicePaymentDifferentCurrency'
> & { ownerId?: string | null | void };
export type IGetSimilarChargesParams = {
  businessArray?: stringArray | null | void;
  businessId?: string | null | void;
  descriptionDifferentThan?: string | null | void;
  ownerId?: string | null | void;
  tagsDifferentThan?: stringArray | null | void;
  withMissingDescription?: boolean | null | void;
  withMissingTags?: boolean | null | void;
};
export type IDeleteChargesByIdsParams = { chargeIds: readonly (string | null | void)[] };

/** The filters `getChargesByFilters` reads, as they reach the query (see the provider). */
export type IGetChargesByFiltersParams = {
  accountantStatuses?: accountant_statusArray | null | void;
  accountIds?: stringArray | null | void;
  asc?: boolean | null | void;
  businessIds?: stringArray | null | void;
  businessTripIds?: stringArray | null | void;
  chargeType?: string | null | void;
  excludedAccountIds?: stringArray | null | void;
  excludedBusinessIds?: stringArray | null | void;
  excludedFreeText?: string | null | void;
  excludedTags?: stringArray | null | void;
  freeText?: string | null | void;
  fromAnyDate?: string | null | void;
  fromDate?: string | null | void;
  IDs: readonly (string | null | void)[];
  /** Ignored: kept so the parameter type stays what it was. The statuses alone decide. */
  isAccountantStatuses?: number | null | void;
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
};

/** A charge row with everything `getChargesByFilters` aggregates for it. */
export type IGetChargesByFiltersResult = ChargeRow & {
  abs_event_amount: string | null;
  account_array: stringArray | null;
  business_array: stringArray | null;
  business_id: string;
  business_trip_id: string | null;
  can_settle_with_receipt: boolean | null;
  documents_accountancy_currencies: stringArray | null;
  documents_count: string | null;
  documents_currency: currency | null;
  documents_event_amount: number | null;
  documents_invoice_amount: number | null;
  documents_invoice_vat_amount: number | null;
  documents_max_date: TimelessDateString | null;
  documents_min_date: TimelessDateString | null;
  documents_proforma_amount: number | null;
  documents_proforma_currencies: stringArray | null;
  documents_receipt_amount: number | null;
  documents_receipt_vat_amount: number | null;
  documents_vat_amount: number | null;
  event_amount: string | null;
  invalid_documents: boolean | null;
  invalid_transactions: boolean | null;
  invoices_count: string | null;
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
  receipts_count: string | null;
  securities_executions_max_date: TimelessDateString | null;
  securities_executions_min_date: TimelessDateString | null;
  tags: stringArray | null;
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
  years_of_relevance: TimelessDateStringArray | null;
};
