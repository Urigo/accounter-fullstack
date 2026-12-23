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
    fax: z.string().trim().optional(),
    occupationDescription: z.string().trim().optional(),
    mailingAddress: z.string().trim().optional(),
    booksAddress: z.string().trim().optional(),
    // 6111 header facts of the business; an empty string clears them
    industryCode: z
      .string()
      .trim()
      .regex(/^(\d{4})?$/, { message: 'Industry code must be 4 digits' })
      .optional(),
    businessType: z
      .enum(['INDUSTRIAL', 'COMMERCIAL', 'SERVICE', 'MULTIPLE', 'COMBINATION', ''])
      .optional(),
    reportingMethod: z.enum(['CASH', 'ACCRUAL', 'DOLLAR_REGULATIONS', '']).optional(),
    accountingMethod: z.enum(['SINGLE_ENTRY', 'DOUBLE_ENTRY', '']).optional(),
    accountingSystem: z.enum(['MANUAL', 'COMPUTERIZED', '']).optional(),
  })
  .strict();

export type AdminBusinessUpdateSchema = z.infer<typeof adminBusinessUpdateSchema>;

export const yearlyIdsSchema = z.array(yearlyIdSchema);

/**
 * The id stored for `year` in an annual-ids column (`withholding_tax_annual_ids` and the like),
 * trimmed. Undefined when the year has no entry, its id is blank, or the column does not parse.
 */
export function selectAnnualId(annualIds: unknown, year: number): string | undefined {
  const parsed = yearlyIdsSchema.safeParse(annualIds);
  if (!parsed.success) {
    return undefined;
  }
  const id = parsed.data.find(entry => entry.year === year)?.id.trim();
  return id || undefined;
}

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
