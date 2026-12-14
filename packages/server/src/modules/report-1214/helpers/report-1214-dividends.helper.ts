import { DIVIDEND_WITHHOLDING_TAX_PERCENTAGE } from '../../../shared/constants.js';

/** The `dividends` columns the form 1214 dividend codes read. */
export interface Report1214DividendRow {
  owner_id: string;
  /** `YYYY-MM-DD`: the date the dividend was distributed. */
  date: string;
  amount: string | number;
  withholding_tax_percentage_override: string | number | null;
}

/** The dividends an owner distributed in a tax year, as form 1214 part יז reports them. */
export interface Report1214DividendsSummary {
  /** Code 141: the number of distributions (distinct distribution dates). */
  distributions: number;
  /** Code 142: the total dividend distributed, before withholding. */
  gross: number;
  /** Code 143: the total tax withheld at source from it. */
  withheld: number;
}

/**
 * Sums the dividends `ownerId` distributed in `year` from the stored dividend records: the same
 * records, amounts and withholding rate the dividend ledger is generated from (the gross amount
 * is the dividend tax category's debit, the withholding the withholding-tax business's credit).
 *
 * A distribution is one date: the records of several shareholders paid on the same day are one
 * distribution, as the form counts them. Returns `null` when the owner distributed nothing in the
 * year, so the dividend codes are left out rather than reported as 0.
 */
export function summarizeDividends(
  rows: ReadonlyArray<Report1214DividendRow>,
  ownerId: string,
  year: number,
): Report1214DividendsSummary | null {
  const dates = new Set<string>();
  let gross = 0;
  let withheld = 0;
  for (const row of rows) {
    if (row.owner_id !== ownerId || !String(row.date).startsWith(`${year}-`)) {
      continue;
    }
    const amount = Math.abs(Number(row.amount));
    if (!Number.isFinite(amount) || amount === 0) {
      continue;
    }
    const override = row.withholding_tax_percentage_override;
    const rate =
      override == null || override === '' ? DIVIDEND_WITHHOLDING_TAX_PERCENTAGE : Number(override);
    dates.add(String(row.date));
    gross += amount;
    withheld += amount * (Number.isFinite(rate) ? rate : DIVIDEND_WITHHOLDING_TAX_PERCENTAGE);
  }
  if (dates.size === 0) {
    return null;
  }
  return { distributions: dates.size, gross, withheld };
}
