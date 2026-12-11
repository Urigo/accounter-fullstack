import { z } from 'zod';

/**
 * The fields of a Poalim saved foreign-transfer beneficiaries list that the upload relies on: a
 * loose copy of the scraper's core schema (`HapoalimForeignTransferBeneficiariesCoreSchema`). The
 * id and the name are what the server requires (an empty id is refused here); the other uploaded
 * fields may be null, but their keys must be there (the server overwrites a stored beneficiary with
 * them, so a renamed key would null stored data). The scraper reports every other change in the
 * bank's response; this guards what reaches the server.
 */
const TransferBeneficiarySchema = z.looseObject({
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
  lastTransferDate: z.number().int().nullable(),
});

export const PoalimTransferBeneficiariesPayloadSchema = z.looseObject({
  beneficiariesData: z.array(TransferBeneficiarySchema),
});
