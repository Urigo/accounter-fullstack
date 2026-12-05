import type { MissingChargeInfo } from '../../shared/enums.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { ChargesByFiltersRow } from './providers/charges-by-filters.query.js';
import type { accountant_status, charge_type, ChargeRow } from './providers/charges.entities.js';
import { ChargeRequiredWrapper } from './providers/charges.provider.js';

export type * from './__generated__/types.js';
export type * from './__generated__/charge-spread.types.js';
export type { accountant_status, charge_type, currency } from './providers/charges.entities.js';

export type stringArray = string[];
export type accountant_statusArray = accountant_status[];
export type charge_typeArray = charge_type[];
export type TimelessDateStringArray = TimelessDateString[];

/*
 * Rows, inferred from the queries in `providers/` (their tables are MikroORM entities in
 * `charges.entities.ts`). Every statement that returns charge rows returns them whole.
 */
export type IGetChargesByIdsResult = ChargeRow;
export type IGetChargesByMissingRequiredInfoResult = ChargeRow;
export type IUpdateChargeResult = ChargeRow;
export type IBatchUpdateChargesResult = ChargeRow;
export type IUpdateChargesDescriptionAndTypeResult = ChargeRow;
export type IUpdateAccountantApprovalResult = ChargeRow;
export type IGenerateChargeResult = ChargeRow;
export type IGetSimilarChargesResult = ChargeRow;
export type IGetChargesByTransactionIdsResult = ChargeRow & { transaction_id: string };
export type IDeleteChargesByIdsResult = void;
export type IGetChargesByFiltersResult = ChargeRequiredWrapper<ChargesByFiltersRow>;

/* Parameters: the public inputs of `ChargesProvider`, unchanged from the pgtyped ones. */

export interface IGetChargesByIdsParams {
  chargeIds: readonly (string | null | void)[];
}

export interface IGetChargesByTransactionIdsParams {
  transactionIds: readonly (string | null | void)[];
}

export type IGetChargesByMissingRequiredInfoParams = void;

export interface IUpdateChargeParams {
  accountantStatus?: accountant_status | null | void;
  chargeId?: string | null | void;
  isInvoicePaymentDifferentCurrency?: boolean | null | void;
  isProperty?: boolean | null | void;
  optionalDocuments?: boolean | null | void;
  optionalVAT?: boolean | null | void;
  taxCategoryId?: string | null | void;
  type?: charge_type | null | void;
  userDescription?: string | null | void;
}

export interface IBatchUpdateChargesParams extends Omit<IUpdateChargeParams, 'chargeId'> {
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

/**
 * The charges list filters. Every one is optional, and an unset, `null`, `false` or empty one
 * filters nothing.
 */
export interface IGetChargesByFiltersParams {
  ownerIds?: readonly (string | null | void)[] | null;
  IDs?: readonly (string | null | void)[] | null;
  freeText?: string | null | void;
  excludedFreeText?: string | null | void;
  businessIds?: readonly string[] | null;
  excludedBusinessIds?: readonly string[] | null;
  /** Charges whose first document or transaction date is on or after it. */
  fromDate?: TimelessDateString | null;
  /** Charges whose last document or transaction date is on or before it. */
  toDate?: TimelessDateString | null;
  /** Charges with any date on or after it, debit and ledger dates included. */
  fromAnyDate?: string | null | void;
  /** Charges with any date on or before it, debit and ledger dates included. */
  toAnyDate?: string | null | void;
  /** `ALL` (the default), `INCOME` or `EXPENSE`, by the transactions total. */
  chargeType?: string | null | void;
  type?: charge_type | null | void;
  accountantStatuses?: accountant_statusArray | null | void;
  tags?: readonly string[] | null;
  excludedTags?: readonly string[] | null;
  businessTripIds?: readonly string[] | null;
  accountIds?: readonly string[] | null;
  excludedAccountIds?: readonly string[] | null;
  withMissingCounterparty?: boolean | null | void;
  withOpenDocuments?: boolean | null | void;
  withoutDocuments?: boolean | null | void;
  withoutInvoice?: boolean | null | void;
  withoutLedger?: boolean | null | void;
  withoutReceipt?: boolean | null | void;
  withoutTags?: boolean | null | void;
  withoutTransactions?: boolean | null | void;
  /** Charges missing any of these, as validateCharge reports them. */
  missingInfo?: readonly MissingChargeInfo[] | null;
  /** Newest first by default. */
  asc?: boolean | null | void;
  /** `event_date` (the default), `event_amount` or `abs_event_amount`. */
  sortColumn?: string | null | void;
  /** Page size and start; unset means every matching charge. */
  limit?: number | string | null | void;
  offset?: number | string | null | void;
}
