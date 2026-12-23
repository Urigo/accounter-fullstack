/**
 * Step 3 of the annual audit for a business whose previous year is already in Accounter: last
 * year's closing balances in the books, compared with the figures the accountant signed off.
 *
 * Every amount here is debit positive (debit minus credit), as the dynamic report shows it and
 * stores its baselines. The ledger keeps balances credit positive: `toDebitPositive` turns one
 * into the other.
 */

/** Below this (in local currency) two balances are the same: agorot rounding. */
export const DIFFERENCE_TOLERANCE = 0.005;

/** Where the signed-off figures of the previous year end come from. */
export type OpeningBalanceSignedOffSource = 'FINAL_BALANCE_SHEET' | 'YEAR_END_LOCK' | 'NONE';

/** What the accountant wrote about one account's difference, and the difference it was about. */
export interface DifferenceExplanation {
  text: string;
  /** the difference (books minus signed off) when the explanation was saved */
  difference: number;
}

/** Step 3 evidence key holding the explanations, by entity id. */
export const DIFFERENCE_EXPLANATIONS_KEY = 'differenceExplanations';

export interface OpeningBalanceDifference {
  entityId: string;
  /** the balance in the signed-off figures; 0 when the account is not in them */
  signedOff: number;
  /** the balance in the books now; 0 when the account has none */
  books: number;
  /** books minus signed off */
  difference: number;
  /** the saved explanation, even when it was written for another difference */
  explanation: DifferenceExplanation | null;
  /** an explanation was saved for this very difference */
  isExplained: boolean;
}

export interface OpeningBalanceComparison {
  /** accounts with a balance in the books, the signed-off figures or both */
  comparedCount: number;
  /** largest first */
  differences: OpeningBalanceDifference[];
  unexplainedCount: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Credit minus debit (the ledger's sign) to debit minus credit, rounded to agorot. */
export function toDebitPositive(creditPositive: number): number {
  return round2(-creditPositive) || 0;
}

function sameAmount(a: number, b: number): boolean {
  return Math.abs(a - b) < DIFFERENCE_TOLERANCE;
}

/** Reads the explanations kept in the step 3 evidence; anything malformed is ignored. */
export function readDifferenceExplanations(evidence: unknown): Map<string, DifferenceExplanation> {
  const explanations = new Map<string, DifferenceExplanation>();
  if (evidence == null || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return explanations;
  }
  const raw = (evidence as Record<string, unknown>)[DIFFERENCE_EXPLANATIONS_KEY];
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    return explanations;
  }
  for (const [entityId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value == null || typeof value !== 'object') continue;
    const { text, difference } = value as Record<string, unknown>;
    if (typeof text === 'string' && text.trim() && typeof difference === 'number') {
      explanations.set(entityId, { text, difference });
    }
  }
  return explanations;
}

/**
 * Lists every account whose balance in the books differs from the signed-off one, with what the
 * accountant wrote about it. An account missing on one side counts as zero there. An explanation
 * counts only for the difference it was written for: when the books move again, the account needs
 * a new one.
 */
export function compareOpeningBalances({
  books,
  signedOff,
  explanations,
}: {
  books: ReadonlyMap<string, number>;
  signedOff: ReadonlyMap<string, number>;
  explanations: ReadonlyMap<string, DifferenceExplanation>;
}): OpeningBalanceComparison {
  const entityIds = new Set<string>();
  for (const [entityId, balance] of books) {
    if (!sameAmount(balance, 0)) entityIds.add(entityId);
  }
  for (const [entityId, balance] of signedOff) {
    if (!sameAmount(balance, 0)) entityIds.add(entityId);
  }

  const differences: OpeningBalanceDifference[] = [];
  for (const entityId of entityIds) {
    const bookBalance = round2(books.get(entityId) ?? 0);
    const signedOffBalance = round2(signedOff.get(entityId) ?? 0);
    const difference = round2(bookBalance - signedOffBalance);
    if (sameAmount(difference, 0)) continue;
    const explanation = explanations.get(entityId) ?? null;
    differences.push({
      entityId,
      signedOff: signedOffBalance,
      books: bookBalance,
      difference,
      explanation,
      isExplained: !!explanation && sameAmount(explanation.difference, difference),
    });
  }
  differences.sort(
    (a, b) =>
      Math.abs(b.difference) - Math.abs(a.difference) || a.entityId.localeCompare(b.entityId),
  );

  return {
    comparedCount: entityIds.size,
    differences,
    unexplainedCount: differences.filter(d => !d.isExplained).length,
  };
}
