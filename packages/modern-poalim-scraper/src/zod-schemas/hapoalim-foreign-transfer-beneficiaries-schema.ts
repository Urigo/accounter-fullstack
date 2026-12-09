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

export const HapoalimForeignTransferBeneficiarySchema = z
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

export const HapoalimForeignTransferBeneficiariesSchema = z
  .object({
    outputRecordsCounter: z.number().int(),
    beneficiaryManagementBlockSwitch: z.number().int(),
    occasionalPartyMaxAmount: z.number(),
    beneficiariesData: z.array(HapoalimForeignTransferBeneficiarySchema),
    countries: z.array(z.unknown()),
    states: z.array(z.unknown()),
  })
  .strict();

export type HapoalimForeignTransferBeneficiaries = z.infer<
  typeof HapoalimForeignTransferBeneficiariesSchema
>;
export type HapoalimForeignTransferBeneficiary = z.infer<
  typeof HapoalimForeignTransferBeneficiarySchema
>;
