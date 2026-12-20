export type AnnualFinancialChargeCandidate = {
  id: string;
  tax_category_id?: string | null;
  user_description?: string | null;
  business_array?: readonly string[] | null;
};

/**
 * The tax year a generated financial charge belongs to. Every generator writes the year or a full
 * date into `user_description` (`Revaluation charge for 2025-12-31`, `Tax expenses charge for
 * 2025`, ...); the ledger generators parse the year from there as well.
 */
export function getFinancialChargeYear(
  charge: Pick<AnnualFinancialChargeCandidate, 'user_description'>,
): number | null {
  const match = charge.user_description?.match(/\b((?:19|20)\d{2})\b/);
  return match ? Number(match[1]) : null;
}

/**
 * Finds the year's annual financial charge of a kind, identified by the tax category the generator
 * tagged it with. Dated charges come from the date-filtered list; charges without any ledger,
 * documents or transactions have no dates and are matched in the owner's full FINANCIAL-charge
 * list by the year in their description. That keeps step 4 working for a ledger-less loss-year tax
 * charge and for charges whose description was edited (the year is still in the text; a single
 * yearless charge of that category is also accepted).
 */
export function findAnnualFinancialCharge<T extends AnnualFinancialChargeCandidate>(options: {
  datedCharges: readonly T[];
  allFinancialCharges: readonly T[];
  taxCategoryId?: string | null;
  year: number;
}): T | undefined {
  const { datedCharges, allFinancialCharges, taxCategoryId, year } = options;
  if (!taxCategoryId) {
    return undefined;
  }

  const dated =
    datedCharges.find(charge => charge.tax_category_id === taxCategoryId) ??
    // Legacy charges generated before the tax category was stored on the charge itself.
    datedCharges.find(charge => charge.business_array?.includes(taxCategoryId));
  if (dated) {
    return dated;
  }

  const candidates = allFinancialCharges.filter(charge => charge.tax_category_id === taxCategoryId);
  const byYear = candidates.find(charge => getFinancialChargeYear(charge) === year);
  if (byYear) {
    return byYear;
  }
  const yearless = candidates.filter(charge => getFinancialChargeYear(charge) == null);
  return yearless.length === 1 ? yearless[0] : undefined;
}
