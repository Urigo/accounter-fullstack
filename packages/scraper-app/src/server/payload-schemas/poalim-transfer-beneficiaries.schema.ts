import { z } from 'zod';

/**
 * The fields of a Poalim saved foreign-transfer beneficiaries list that the upload relies on: a
 * loose copy of the scraper's core schema (`HapoalimForeignTransferBeneficiariesCoreSchema`). The
 * id and the name are what the server requires (an empty id is refused here); the other uploaded
 * fields may be missing or null. The scraper reports every other change in the bank's response;
 * this guards what reaches the server.
 */
const TransferBeneficiarySchema = z.looseObject({
  foreignTradeBeneficiaryId: z.string().min(1),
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
  lastTransferDate: z.number().int().nullish(),
});

export const PoalimTransferBeneficiariesPayloadSchema = z.looseObject({
  beneficiariesData: z.array(TransferBeneficiarySchema),
});
