import { DataTypes, Model, type InferAttributes } from '@sequelize/core';
import { Attribute, NotNull, PrimaryKey, Table } from '@sequelize/core/decorators-legacy';
import { registerModels } from '../../../shared/helpers/sequelize-sql.js';

/** `accounter_schema.accountant_status` */
export const ACCOUNTANT_STATUSES = ['APPROVED', 'PENDING', 'UNAPPROVED'] as const;
export type accountant_status = (typeof ACCOUNTANT_STATUSES)[number];

/** `accounter_schema.charge_type` */
export const CHARGE_TYPES = [
  'BANK_DEPOSIT',
  'BUSINESS_TRIP',
  'COMMON',
  'CONVERSION',
  'CREDITCARD_BANK',
  'DIVIDEND',
  'FINANCIAL',
  'FOREIGN_SECURITIES',
  'INTERNAL',
  'PAYROLL',
  'VAT',
] as const;
export type charge_type = (typeof CHARGE_TYPES)[number];

/** `accounter_schema.currency` */
export type currency =
  'AUD' | 'CAD' | 'ETH' | 'EUR' | 'GBP' | 'GRT' | 'ILS' | 'JPY' | 'SEK' | 'USD' | 'USDC';

/**
 * `accounter_schema.charges`. Attribute names are the column names, so the row type inferred from
 * the model is the snake_case row `pg` returns for `SELECT *`.
 */
@Table({ tableName: 'charges', schema: 'accounter_schema', timestamps: false })
export class Charge extends Model<InferAttributes<Charge>> {
  @Attribute(DataTypes.UUID)
  @PrimaryKey
  declare id: string;

  @Attribute(DataTypes.UUID)
  @NotNull
  declare owner_id: string;

  @Attribute(DataTypes.BOOLEAN)
  @NotNull
  declare is_property: boolean;

  @Attribute(DataTypes.TEXT)
  declare user_description: string | null;

  @Attribute(DataTypes.DATE)
  @NotNull
  declare created_at: Date;

  @Attribute(DataTypes.DATE)
  @NotNull
  declare updated_at: Date;

  @Attribute(DataTypes.UUID)
  declare tax_category_id: string | null;

  @Attribute(DataTypes.BOOLEAN)
  declare invoice_payment_currency_diff: boolean | null;

  @Attribute(DataTypes.ENUM(CHARGE_TYPES))
  declare type: charge_type | null;

  @Attribute(DataTypes.BOOLEAN)
  @NotNull
  declare optional_vat: boolean;

  @Attribute(DataTypes.ENUM(ACCOUNTANT_STATUSES))
  @NotNull
  declare accountant_status: accountant_status;

  @Attribute(DataTypes.BOOLEAN)
  @NotNull
  declare documents_optional_flag: boolean;
}

registerModels(Charge);

/** A row of `accounter_schema.charges`, inferred from the model. */
export type ChargeRow = InferAttributes<Charge>;

/** The columns a charge update may set, by the name callers use for them. */
export const CHARGE_UPDATE_COLUMNS = {
  userDescription: 'user_description',
  type: 'type',
  isInvoicePaymentDifferentCurrency: 'invoice_payment_currency_diff',
  accountantStatus: 'accountant_status',
  taxCategoryId: 'tax_category_id',
  optionalVAT: 'optional_vat',
  optionalDocuments: 'documents_optional_flag',
  isProperty: 'is_property',
} as const satisfies Record<string, keyof ChargeRow>;

type ChargeUpdateFields = {
  [Field in keyof typeof CHARGE_UPDATE_COLUMNS]?:
    ChargeRow[(typeof CHARGE_UPDATE_COLUMNS)[Field]] | null | void;
};

export type IUpdateChargeParams = ChargeUpdateFields & { chargeId?: string | null | void };

export type IBatchUpdateChargesParams = ChargeUpdateFields & {
  chargeIds: readonly (string | null | void)[];
};

export type IGenerateChargeParams = Omit<
  ChargeUpdateFields,
  'isInvoicePaymentDifferentCurrency'
> & {
  ownerId?: string | null | void;
};

export interface IUpdateAccountantApprovalParams {
  accountantStatus?: accountant_status | null | void;
  chargeId?: string | null | void;
}

export interface IUpdateChargesDescriptionAndTypeParams {
  chargeIds?: string[] | null | void;
  types?: charge_type[] | null | void;
  userDescriptions?: string[] | null | void;
}

export interface IDeleteChargesByIdsParams {
  chargeIds: readonly (string | null | void)[];
}

export interface IGetSimilarChargesParams {
  businessArray?: string[] | null | void;
  businessId?: string | null | void;
  descriptionDifferentThan?: string | null | void;
  ownerId?: string | null | void;
  tagsDifferentThan?: string[] | null | void;
  withMissingDescription?: boolean | null | void;
  withMissingTags?: boolean | null | void;
}
