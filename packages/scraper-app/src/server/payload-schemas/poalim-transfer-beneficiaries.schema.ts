import { z } from 'zod';

/**
 * The fields of a Poalim saved foreign-transfer beneficiaries list that the upload relies on. The
 * scraper checks the full shape against the bank's schema; this guards what reaches the server.
 */
const TransferBeneficiarySchema = z
  .object({
    foreignTradeBeneficiaryId: z.string().min(1),
    beneficiaryEnglishName: z.string(),
    lastTransferDate: z.number().int().nullable(),
  })
  .loose();

export const PoalimTransferBeneficiariesPayloadSchema = z
  .object({
    beneficiariesData: z.array(TransferBeneficiarySchema),
  })
  .loose();
