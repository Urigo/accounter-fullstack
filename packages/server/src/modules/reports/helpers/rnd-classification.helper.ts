/**
 * The R&D classification of a ledger entity by its sort code, shared by the corporate tax ruling
 * compliance report and form 973 Part D.
 *
 * - 920, 922, 923, 924, 925: development (operating costs, development operations, subcontractors,
 *   tools);
 * - 921: business trips for R&D;
 * - 930, 931: R&D salaries.
 *
 * Together these are the R&D lines of the profit and loss report (`getProfitLossReportAmounts`).
 * The one list of those sort codes is `RESEARCH_AND_DEVELOPMENT_SORT_CODES` of
 * `profit-and-loss.helper.ts`; a test keeps this classification in step with it.
 */
export enum RndExpenseType {
  Operating = 'OPERATING',
  DevOps = 'DEV_OPS',
  RndTrips = 'RND_TRIPS',
  Salaries = 'SALARIES',
}

/** The R&D expense type of a sort code, or `null` when the sort code is not R&D. */
export function rndTaxCategoryType(sortCode?: number | null): RndExpenseType | null {
  if (!sortCode) {
    return null;
  }
  if ([920, 922, 923, 924, 925].includes(sortCode)) {
    // R&D expenses
    return RndExpenseType.DevOps;
  }
  if (sortCode === 921) {
    // R&D expenses
    return RndExpenseType.RndTrips;
  }
  if (sortCode === 930 || sortCode === 931) {
    // salary expenses
    return RndExpenseType.Salaries;
  }
  return null;
}
