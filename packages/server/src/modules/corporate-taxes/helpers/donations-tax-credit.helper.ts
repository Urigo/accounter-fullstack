/**
 * The tax credit for donations (זיכוי בעד תרומות), section 46 of the Income Tax Ordinance.
 *
 * A donation is not a deductible expense: it is added back to taxable income, and earns a credit
 * against the tax instead. For a company:
 *
 * - The rate is the corporate tax rate of section 126(a), whatever rate the company's income is
 *   taxed at (an individual's credit is 35%, which is not computed here).
 * - Only a year whose donations are over the year's minimum earns it.
 * - The donations credited in a year are capped at 30% of its taxable income or the year's
 *   shekel cap, the lower of the two. What is above that ceiling may be credited in the next three
 *   tax years. That carry-forward is NOT computed: the donations are reported as uncredited.
 * - The credit is taken off the tax due for the year, so it is never more than that tax. The section
 *   says nothing of carrying forward a credit that is under the ceiling and over the tax.
 *
 * The text of the Ordinance was read in a consolidation that is not official (Hebrew Wikisource).
 *
 * Open assumptions are marked `TODO(section 46)` next to the logic they govern, here and at the
 * callers: check them with the accountant when a real case comes up.
 */
export interface DonationsCreditYearAmounts {
  /** Only donations of more than this in the year earn the credit */
  minimum: number;
  /** The shekel cap on the donations credited in the year */
  cap: number;
}

/**
 * The yearly amounts of section 46(a), in shekels, from the Israel Tax Authority's deductions
 * booklets (לוח עזר לחישוב מס הכנסה ממשכורת): the annual booklet of each year from 2021 to 2025,
 * and the booklet of January 2026.
 *
 * A year that is not here gets no credit and a warning: add it from the year's booklet, never by
 * extending the last one.
 *
 * TODO(section 46): add 2027 when the Tax Authority publishes its amounts.
 */
export const DONATIONS_CREDIT_AMOUNTS_BY_YEAR: Readonly<
  Partial<Record<number, DonationsCreditYearAmounts>>
> = {
  2021: { minimum: 190, cap: 9_294_000 },
  2022: { minimum: 190, cap: 9_517_000 },
  2023: { minimum: 200, cap: 10_019_808 },
  2024: { minimum: 207, cap: 10_354_816 },
  2025: { minimum: 207, cap: 10_354_816 },
  2026: { minimum: 207, cap: 10_354_816 },
};

/** The part of the year's taxable income that caps the donations credited in it */
const TAXABLE_INCOME_SHARE = 0.3;

const toCents = (amount: number) => Math.round(amount * 100) / 100;

export type DonationsTaxCredit = {
  /** The credit against the year's tax, to the cent */
  credit: number;
  /** The donations of the year that earned no credit in it, to the cent */
  uncreditedDonations: number;
  /** The year's minimum and cap are not in the table, so no credit was computed */
  amountsMissing: boolean;
  /** Why donations earned no credit, each a whole sentence */
  warnings: string[];
};

/** The section 46 credit of a company for the donations of `year`. */
export function computeDonationsTaxCredit({
  year,
  donations,
  taxableIncome,
  taxDue,
  corporateTaxRate,
}: {
  year: number;
  /** The year's donations; a net refund (zero or less) earns nothing */
  donations: number;
  /** The year's taxable income over all its rates; 0 in a loss */
  taxableIncome: number;
  /** The tax the credit can be taken off: after the other credits */
  taxDue: number;
  /** The regular corporate tax rate as a fraction, not a preferred one */
  corporateTaxRate: number;
}): DonationsTaxCredit {
  const total = toCents(donations);
  if (total <= 0) {
    return { credit: 0, uncreditedDonations: 0, amountsMissing: false, warnings: [] };
  }

  const warnings: string[] = [];
  const amounts = DONATIONS_CREDIT_AMOUNTS_BY_YEAR[year];
  if (!amounts) {
    warnings.push(
      `No tax credit is computed for the donations of ${year}, so the annual tax may be too high: the minimum donation and the cap of section 46 for the year are not in the system`,
    );
    return { credit: 0, uncreditedDonations: total, amountsMissing: true, warnings };
  }
  if (total <= amounts.minimum) {
    warnings.push(
      `The donations of ${year}, ${total}, earn no tax credit: section 46 credits only donations of more than ${amounts.minimum} in the year`,
    );
    return { credit: 0, uncreditedDonations: total, amountsMissing: false, warnings };
  }

  // TODO(section 46): assumed that a loss year has a ceiling of 0, so all its donations are above it
  // TODO(section 46): the joint 50% ceiling with R&D participation (section 46A) is not checked
  const ceiling = toCents(Math.min(Math.max(0, taxableIncome) * TAXABLE_INCOME_SHARE, amounts.cap));
  const underCeiling = Math.min(total, ceiling);
  const aboveCeiling = toCents(total - underCeiling);
  // TODO(section 46): what is above the ceiling may be credited in the next three tax years. That is
  // not implemented, and neither are fields 070 (donations) and 069 (earlier years' excess) of
  // form 1214
  if (aboveCeiling > 0) {
    warnings.push(
      `Donations of ${aboveCeiling} in ${year} are above the ceiling of the section 46 tax credit, ${ceiling}, and earn no credit this year. The law lets them be credited in the next three tax years, but the system does not carry them forward: keep the amount for the accountant`,
    );
  }

  const fullCredit = toCents(underCeiling * corporateTaxRate);
  const credit = Math.min(fullCredit, toCents(Math.max(0, taxDue)));
  const unusedCredit = toCents(fullCredit - credit);
  if (unusedCredit > 0) {
    warnings.push(
      `The tax credit for the donations of ${year} is limited to the tax due: ${unusedCredit} of it is unused and is not carried forward. Check with the accountant whether it can be used in another year`,
    );
  }

  return {
    credit,
    uncreditedDonations: toCents(
      aboveCeiling + (unusedCredit > 0 ? unusedCredit / corporateTaxRate : 0),
    ),
    amountsMissing: false,
    warnings,
  };
}
