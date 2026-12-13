import { roundTo } from '../money.js';

/**
 * Severance Pay Law, 1963: one month's last salary per year of employment (pro rata for part of a
 * year).
 *
 * Section 14: under the general approval, employer severance deposits replace severance for the
 * wage they were made on. 8.33% (or a pension fund at 14.33% employer total) covers 100%; 6%
 * severance with 6% employer benefits covers 72%. The rest is owed by the employer.
 */
export function severancePay(input: {
  lastMonthlySalary: number;
  years: number;
  /** Employer severance rate deposited, in percent (e.g. 8.33 or 6). */
  section14DepositPct?: number;
  /** Whether a section 14 arrangement applies (the 2008 pension order applies it to the 6% deposits). */
  section14?: boolean;
}): { full: number; coveredShare: number; dueFromEmployer: number } {
  const full = roundTo(input.lastMonthlySalary * input.years, 2);
  let coveredShare = 0;
  if (input.section14) {
    const pct = input.section14DepositPct ?? 8.33;
    coveredShare = pct >= 8.33 ? 1 : pct >= 6 ? 0.72 : roundTo(pct / 8.33, 4);
  }
  return { full, coveredShare, dueFromEmployer: roundTo(full * (1 - coveredShare), 2) };
}
