/**
 * The charges provider's row and parameter types. Rows are what Drizzle infers for the queries
 * (see `providers/`); parameters are declared here, in the shape callers have always passed.
 */
import type {
  accountantStatusEnum,
  charges,
  chargeTypeEnum,
  currencyEnum,
} from '../../shared/drizzle/schema.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { chargesByFiltersQuery } from './providers/charges-by-filters.query.js';

export type accountant_status = (typeof accountantStatusEnum.enumValues)[number];
export type charge_type = (typeof chargeTypeEnum.enumValues)[number];
export type currency = (typeof currencyEnum.enumValues)[number];

export type stringArray = string[];
export type accountant_statusArray = accountant_status[];
export type charge_typeArray = charge_type[];
export type TimelessDateStringArray = TimelessDateString[];

/** A charge row, as `SELECT * FROM charges` returns it. */
export type IGetChargesByIdsResult = typeof charges.$inferSelect;
export type IGetChargesByMissingRequiredInfoResult = IGetChargesByIdsResult;
export type IUpdateChargeResult = IGetChargesByIdsResult;
export type IBatchUpdateChargesResult = IGetChargesByIdsResult;
export type IUpdateChargesDescriptionAndTypeResult = IGetChargesByIdsResult;
export type IUpdateAccountantApprovalResult = IGetChargesByIdsResult;
export type IGenerateChargeResult = IGetChargesByIdsResult;
export type IGetSimilarChargesResult = IGetChargesByIdsResult;
export type IDeleteChargesByIdsResult = void;
/**
 * The charge of a transaction. The charge side is a LEFT JOIN, so Drizzle infers its columns as
 * nullable; they are declared non-null as they always were (a transaction always has a charge).
 */
export type IGetChargesByTransactionIdsResult = IGetChargesByIdsResult & { transaction_id: string };
/** A charge row with its aggregates, as `getChargesByFilters` returns it. */
export type IGetChargesByFiltersResult = Awaited<ReturnType<typeof chargesByFiltersQuery>>[number];

export interface IGetChargesByIdsParams {
  chargeIds: readonly (string | null | void)[];
}

export interface IGetChargesByTransactionIdsParams {
  transactionIds: readonly (string | null | void)[];
}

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

export interface IGetChargesByFiltersParams {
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
  limit?: number | string | null | void;
  offset?: number | string | null | void;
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
