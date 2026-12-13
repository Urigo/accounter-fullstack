import { z } from 'zod';
import type { TimelessDateString } from '../../../shared/types/index.js';

const timelessDateSchema = z.iso.date().transform(date => date as TimelessDateString);

const yearlyIdSchema = z
  .object({
    year: z.number().min(2000).max(2100),
    id: z.string().min(1, { message: 'ID is required' }),
  })
  .strict();

const taxAdvanceRateSchema = z
  .object({
    date: timelessDateSchema,
    rate: z.number().min(0).max(1),
  })
  .strict();

export const adminBusinessUpdateSchema = z
  .object({
    id: z.uuid(),
    registrationDate: timelessDateSchema.optional(),
    companyTaxId: z.string().optional(),
    advanceTaxRates: z.array(taxAdvanceRateSchema).optional(),
    taxAdvancesIds: z.array(yearlyIdSchema).optional(),
    socialSecurityEmployerIds: z.array(yearlyIdSchema).optional(),
    withholdingTaxAnnualIds: z.array(yearlyIdSchema).optional(),
    // Optional text fields: undefined keeps the current value, an empty string clears it.
    taxAssessingOffice: z.string().trim().optional(),
    taxRepresentativeName: z.string().trim().optional(),
    taxRepresentativeLicense: z.string().trim().optional(),
    // undefined keeps the stored year, null clears it
    vcInvestmentYear: z.number().int().min(1900).max(2100).nullable().optional(),
  })
  .strict();

export type AdminBusinessUpdateSchema = z.infer<typeof adminBusinessUpdateSchema>;

export const yearlyIdsSchema = z.array(yearlyIdSchema);

export const taxAdvancesRatesSchema = z.array(taxAdvanceRateSchema);

/**
 * Maps a nullable GraphQL text input to the provider's update value: undefined (field omitted)
 * keeps the stored value; null or a blank string clears it (stored as NULL); anything else is
 * stored trimmed.
 */
export function toClearableText(value: string | null | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return value?.trim() ?? '';
}
