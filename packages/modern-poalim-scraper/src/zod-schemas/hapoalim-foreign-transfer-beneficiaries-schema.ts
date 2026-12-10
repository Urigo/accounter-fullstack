import { z } from 'zod';

/**
 * The saved beneficiaries of an account's foreign transfers, as returned by
 * `foreign-trade/beneficiaries`: the payees kept on file to send money abroad to.
 *
 * A transfer order names the saved beneficiary it paid in
 * `beneficiaryIdentifierData.foreignTradeBeneficiaryId` (see
 * `hapoalim-foreign-transfer-order-schema.ts`), which is `foreignTradeBeneficiaryId` here.
 *
 * Fields seen null on some beneficiaries (state, ISO country code, SWIFT) are nullable; text
 * fields the bank might leave out on others are nullable too, as one odd beneficiary should not
 * fail the whole list.
 */

const nullableText = z.string().nullable();

const HapoalimForeignTransferBeneficiaryStrictSchema = z
  .object({
    beneficiaryEnglishName: z.string(),
    beneficiaryTypeCode: z.number().int().nullable(),
    beneficiaryTypeDescription: nullableText,
    englishBankName: nullableText,
    /** The beneficiary's account at their bank: an IBAN, or a local account number */
    accountNumber: nullableText,
    bankEnglishCountryDescription: nullableText,
    beneficiaryEnglishStateDescription: nullableText,
    beneficiaryEnglishCountryDescription: nullableText,
    isoBeneficiaryCountryCode: nullableText,
    /** yyyyMMdd */
    lastTransferDate: z.number().int().nullable(),
    formattedLastTransferDate: nullableText,
    foreignTradeBankId: nullableText,
    bankCountryCode: z.number().int().nullable(),
    foreignTradeBeneficiaryId: z.string(),
    foreignTradeBeneficiaryExtensionId: nullableText,
    foreignTradeBranchId: nullableText,
    catenatedSwiftBankCode: nullableText,
    beneficiaryCorporationRelationshipTypeCode: z.number().int().nullable(),
    beneficiaryCorporationRelationshipTypeDesc: nullableText,
    country_DPT: nullableText,
  })
  .strict();

/** The `beneficiaries` response: the strict schema (see `two-tier.ts`). */
export const HapoalimForeignTransferBeneficiariesStrictSchema = z
  .object({
    outputRecordsCounter: z.number().int(),
    beneficiaryManagementBlockSwitch: z.number().int(),
    occasionalPartyMaxAmount: z.number(),
    beneficiariesData: z.array(HapoalimForeignTransferBeneficiaryStrictSchema),
    countries: z.array(z.unknown()),
    states: z.array(z.unknown()),
  })
  .strict();

/**
 * The fields of a saved beneficiary that the upload uses, checked; everything else is passed
 * through as sent (the whole beneficiary is also uploaded as JSON). The id and the name are what
 * the server requires; the other uploaded fields may be missing or null.
 */
const HapoalimForeignTransferBeneficiaryCoreSchema = z.looseObject({
  foreignTradeBeneficiaryId: z.string(),
  beneficiaryEnglishName: z.string(),
  foreignTradeBeneficiaryExtensionId: z.string().nullish(),
  beneficiaryTypeCode: z.number().int().nullish(),
  beneficiaryTypeDescription: z.string().nullish(),
  beneficiaryCorporationRelationshipTypeCode: z.number().int().nullish(),
  beneficiaryCorporationRelationshipTypeDesc: z.string().nullish(),
  beneficiaryEnglishCountryDescription: z.string().nullish(),
  accountNumber: z.string().nullish(),
  englishBankName: z.string().nullish(),
  catenatedSwiftBankCode: z.string().nullish(),
  foreignTradeBankId: z.string().nullish(),
  bankEnglishCountryDescription: z.string().nullish(),
  /** yyyyMMdd */
  lastTransferDate: z.number().int().nullish(),
});

/** The core schema of the `beneficiaries` response (see `two-tier.ts`). */
export const HapoalimForeignTransferBeneficiariesCoreSchema = z.looseObject({
  beneficiariesData: z.array(HapoalimForeignTransferBeneficiaryCoreSchema),
});

/** The beneficiaries as `getForeignTransferBeneficiaries` returns them: core fields typed. */
export type HapoalimForeignTransferBeneficiaries = z.infer<
  typeof HapoalimForeignTransferBeneficiariesCoreSchema
>;
export type HapoalimForeignTransferBeneficiary = z.infer<
  typeof HapoalimForeignTransferBeneficiaryCoreSchema
>;
/** The beneficiaries when they passed the strict schema (`isValid: true`). */
export type HapoalimForeignTransferBeneficiariesStrict = z.infer<
  typeof HapoalimForeignTransferBeneficiariesStrictSchema
>;
export type HapoalimForeignTransferBeneficiaryStrict = z.infer<
  typeof HapoalimForeignTransferBeneficiaryStrictSchema
>;
