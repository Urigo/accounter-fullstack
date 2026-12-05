import type { Selectable } from 'kysely';
import type {
  AccounterSchemaAccountantStatus,
  AccounterSchemaCharges,
  AccounterSchemaChargeType,
  AccounterSchemaCurrency,
} from '../../shared/kysely/__generated__/database.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { ChargesByFiltersRow } from './providers/charges-by-filters.query.js';
import type { ChargeRequiredWrapper } from './providers/charges.provider.js';

export type * from './__generated__/types.js';
export type * from './__generated__/charge-spread.types.js';

/*
 * The row and parameter types of `ChargesProvider`. The rows come from the Kysely queries (the
 * table types are introspected by kysely-codegen); the parameters are declared here, with the
 * names and shapes the pgtyped-generated types had, so the rest of the server keeps importing
 * them unchanged.
 */

export type accountant_status = AccounterSchemaAccountantStatus;
export type charge_type = AccounterSchemaChargeType;
export type currency = AccounterSchemaCurrency;
export type TimelessDateStringArray = TimelessDateString[];
export type accountant_statusArray = accountant_status[];
export type charge_typeArray = charge_type[];
export type stringArray = string[];

/** A row of accounter_schema.charges, as every charge query returns it. */
export type IGetChargesByIdsResult = Selectable<AccounterSchemaCharges>;
export type IGetChargesByTransactionIdsResult = IGetChargesByIdsResult & { transaction_id: string };
export type IGetChargesByMissingRequiredInfoResult = IGetChargesByIdsResult;
export type IUpdateChargeResult = IGetChargesByIdsResult;
export type IBatchUpdateChargesResult = IGetChargesByIdsResult;
export type IUpdateChargesDescriptionAndTypeResult = IGetChargesByIdsResult;
export type IUpdateAccountantApprovalResult = IGetChargesByIdsResult;
export type IGenerateChargeResult = IGetChargesByIdsResult;
export type IGetSimilarChargesResult = IGetChargesByIdsResult;
export type IDeleteChargesByIdsResult = void;

/** A row of the charges list: the charge, enriched (see charges-by-filters.query.ts). */
export type IGetChargesByFiltersResult = ChargeRequiredWrapper<ChargesByFiltersRow>;

export interface IGetChargesByIdsParams {
  chargeIds: readonly (string | null | void)[];
}

export interface IGetChargesByTransactionIdsParams {
  transactionIds: readonly (string | null | void)[];
}

export type IGetChargesByMissingRequiredInfoParams = void;

/** A null or missing field keeps the stored value. */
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
