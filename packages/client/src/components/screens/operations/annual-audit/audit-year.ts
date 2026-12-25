/** The first year an annual audit can be opened for */
const MIN_AUDIT_YEAR = 2000;

/**
 * The year the annual audit is opened for: the address's, else the last one. `isValid` tells whether
 * the address names a year it can be opened for; naming none is fine.
 */
export function auditedYear(
  yearParam: string | undefined,
  today: Date = new Date(),
): { year: number; isValid: boolean } {
  const current = today.getFullYear();
  const year = yearParam ? Number(yearParam) : current - 1;
  const isValid = Number.isInteger(year) && year >= MIN_AUDIT_YEAR && year <= current;
  return { year: isValid ? year : current - 1, isValid };
}
