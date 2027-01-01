export type ChargeCounterparties = {
  mainBusinessId: string | null;
  allBusinessIds: readonly string[];
};

export type SimilarCounterpartySource = {
  mainBusinessId: string | null;
  /** `null` disables matching by the exact set of counterparties (lookups by a business id). */
  allBusinessIds: readonly string[] | null;
};

/**
 * Whether a candidate charge has the same counterparty as the source: either the same resolved
 * main business (which accounts for offsetting securities and directly booked executions), or
 * exactly the same set of businesses.
 */
export function isSimilarCounterparty(
  source: SimilarCounterpartySource,
  candidate: ChargeCounterparties,
): boolean {
  if (source.mainBusinessId && candidate.mainBusinessId === source.mainBusinessId) {
    return true;
  }
  if (source.allBusinessIds === null) {
    return false;
  }
  if (source.allBusinessIds.length !== candidate.allBusinessIds.length) {
    return false;
  }
  const candidateBusinessIds = new Set(candidate.allBusinessIds);
  return source.allBusinessIds.every(id => candidateBusinessIds.has(id));
}

export function filterSimilarCharges<T>(
  resolvedCandidates: readonly { charge: T; businesses: ChargeCounterparties }[],
  source: SimilarCounterpartySource,
): T[] {
  return resolvedCandidates
    .filter(({ businesses }) => isSimilarCounterparty(source, businesses))
    .map(({ charge }) => charge);
}
