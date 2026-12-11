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
 * the server requires, and an empty id is refused. The other uploaded fields may be null, but their
 * keys must be there: the server overwrites a stored beneficiary with what is uploaded (and keys it
 * on the extension id), so a key the bank renamed would null stored data. A missing key makes the
 * list unusable.
 */
const HapoalimForeignTransferBeneficiaryCoreSchema = z.looseObject({
  foreignTradeBeneficiaryId: z.string().min(1),
  beneficiaryEnglishName: z.string(),
  foreignTradeBeneficiaryExtensionId: z.string().nullable(),
  beneficiaryTypeCode: z.number().int().nullable(),
  beneficiaryTypeDescription: z.string().nullable(),
  beneficiaryCorporationRelationshipTypeCode: z.number().int().nullable(),
  beneficiaryCorporationRelationshipTypeDesc: z.string().nullable(),
  beneficiaryEnglishCountryDescription: z.string().nullable(),
  accountNumber: z.string().nullable(),
  englishBankName: z.string().nullable(),
  catenatedSwiftBankCode: z.string().nullable(),
  foreignTradeBankId: z.string().nullable(),
  bankEnglishCountryDescription: z.string().nullable(),
  /** yyyyMMdd */
  lastTransferDate: z.number().int().nullable(),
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
