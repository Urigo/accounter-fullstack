/** How the bank words an interest line, e.g. "ריבית מפקדון DEPOSIT INT", "ריבית זכות 4.5000 %" */
const INTEREST_DESCRIPTION = /ריבית|\bINT(?:EREST)?\b/i;

/**
 * How the bank words money moved into or out of a deposit: "הפקדה לפקדון", "משיכת פקדון",
 * "פרעון פקדון", "הקמת פקדון", "תיקון פקדון".
 */
const PRINCIPAL_DESCRIPTION = /(?:הפקדה ל|(?:משיכת|פי?רעון|הקמת|תיקון)\s+)פי?קדון/;

/**
 * Which transactions of deposit charges are interest, the rest being principal: money moved into or
 * out of the deposit. A charge usually holds one principal line and its interest, but several
 * deposits and withdrawals can share one.
 *
 * Within each charge the bank's description decides. Where it says nothing, the largest line is
 * principal and any other is interest. A charge always has a principal line: with nothing but
 * interest lines, the largest one.
 */
export function identifyInterestTransactionIds<T>(
  transactions: readonly T[],
  opts: {
    getId: (row: T) => string;
    getChargeId: (row: T) => string | null | undefined;
    getAmount: (row: T) => number;
    getDescription: (row: T) => string | null | undefined;
  },
): Set<string> {
  const { getId, getChargeId, getAmount, getDescription } = opts;

  const chargeGroups = new Map<string, T[]>();
  for (const row of transactions) {
    const chargeId = getChargeId(row);
    if (!chargeId) continue;
    const group = chargeGroups.get(chargeId);
    if (group) {
      group.push(row);
    } else {
      chargeGroups.set(chargeId, [row]);
    }
  }

  const interestIds = new Set<string>();
  for (const rows of chargeGroups.values()) {
    const notInterest = rows.filter(row => !INTEREST_DESCRIPTION.test(getDescription(row) ?? ''));
    const largest = (notInterest.length > 0 ? notInterest : rows).reduce((a, b) =>
      Math.abs(getAmount(b)) > Math.abs(getAmount(a)) ? b : a,
    );
    const principal = new Set([
      largest,
      ...notInterest.filter(row => PRINCIPAL_DESCRIPTION.test(getDescription(row) ?? '')),
    ]);
    for (const row of rows) {
      if (!principal.has(row)) {
        interestIds.add(getId(row));
      }
    }
  }

  return interestIds;
}
