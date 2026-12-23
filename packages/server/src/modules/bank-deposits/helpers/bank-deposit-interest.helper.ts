/**
 * The deposit event a bank transaction belongs to: the bank reports a withdrawal and the interest
 * paid out with it under one reference. Without a reference, the day the money moved.
 */
export function depositEventKey(transaction: {
  source_reference?: string | null;
  debit_date_override?: string | null;
  debit_date?: string | null;
  event_date?: string | null;
}): string {
  return (
    transaction.source_reference?.trim() ||
    transaction.debit_date_override ||
    transaction.debit_date ||
    transaction.event_date ||
    ''
  );
}

/**
 * Tells the interest lines of deposit charges from their principal movements (top-ups and
 * withdrawals).
 *
 * A charge may hold several deposit events, such as a top-up and a few withdrawals. Its
 * transactions are grouped into events by `getEventKey`; in each event the largest transaction is
 * the principal movement and the others are interest paid out with it. Without `getEventKey` the
 * whole charge is one event.
 */
export function identifyInterestTransactionIds<T>(
  transactions: readonly T[],
  opts: {
    getId: (row: T) => string;
    getChargeId: (row: T) => string | null | undefined;
    getAmount: (row: T) => number;
    getEventKey?: (row: T) => string | null | undefined;
  },
): Set<string> {
  const { getId, getChargeId, getAmount, getEventKey } = opts;

  const eventGroups = new Map<string, Map<string, T[]>>();
  for (const row of transactions) {
    const chargeId = getChargeId(row);
    if (!chargeId) continue;
    const chargeEvents = eventGroups.getOrInsertComputed(chargeId, () => new Map<string, T[]>());
    chargeEvents.getOrInsertComputed(getEventKey?.(row) || '', () => []).push(row);
  }

  const interestIds = new Set<string>();
  for (const chargeEvents of eventGroups.values()) {
    for (const txs of chargeEvents.values()) {
      if (txs.length < 2) continue;
      const sorted = [...txs].sort((a, b) => Math.abs(getAmount(b)) - Math.abs(getAmount(a)));
      for (const row of sorted.slice(1)) {
        interestIds.add(getId(row));
      }
    }
  }

  return interestIds;
}
