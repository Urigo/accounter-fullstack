import type { ChargeFacts, ChargeOutcome, MissingInfoReason, NormalizedRecord } from './types.js';

/**
 * Compares what two versions of the code made of the same charges. Pure: no I/O, so it is unit
 * tested on its own (`scripts/__tests__/ledger-replay-compare.test.ts`).
 */

const CENT = 0.005;

export type ChangeKind =
  /** the base failed to generate the ledger (or crashed), the head does not */
  | 'ledger_fixed'
  /** the head fails where the base did not */
  | 'ledger_broken'
  /** both fail, with different messages */
  | 'ledger_error_changed'
  /** the ledger's errors changed, while both generated it */
  | 'ledger_errors_changed'
  /** the ledger was unbalanced and is balanced now */
  | 'balanced_now'
  /** the ledger was balanced and is not any more */
  | 'unbalanced_now'
  /** the records differ in accounts, amounts, currencies or dates */
  | 'records_changed'
  /** the records differ only in their descriptions or references */
  | 'records_text_changed'
  /** `validateCharge` stopped reporting a reason */
  | 'missing_info_cleared'
  /** `validateCharge` started reporting a reason */
  | 'missing_info_added';

/** In the order a charge is filed under: its most telling change first. */
export const CHANGE_KINDS: ChangeKind[] = [
  'ledger_broken',
  'ledger_fixed',
  'ledger_error_changed',
  'unbalanced_now',
  'balanced_now',
  'records_changed',
  'ledger_errors_changed',
  'missing_info_added',
  'missing_info_cleared',
  'records_text_changed',
];

export type ChargeChange = {
  chargeId: string;
  ownerId: string;
  kinds: ChangeKind[];
  /** The first of `kinds` in `CHANGE_KINDS` order: what the charge is listed under. */
  primary: ChangeKind;
  missingInfoAdded: MissingInfoReason[];
  missingInfoCleared: MissingInfoReason[];
  recordsAdded: NormalizedRecord[];
  recordsRemoved: NormalizedRecord[];
  base: ChargeOutcome;
  head: ChargeOutcome;
};

function round(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100) / 100;
}

/** The record without its text, as one string: two records are the same entry when it matches. */
export function recordKey(record: NormalizedRecord, withText = false): string {
  return JSON.stringify([
    record.invoiceDate,
    record.valueDate,
    record.currency,
    record.debit1,
    round(record.debitLocal1),
    round(record.debitForeign1),
    record.debit2,
    round(record.debitLocal2),
    round(record.debitForeign2),
    record.credit1,
    round(record.creditLocal1),
    round(record.creditForeign1),
    record.credit2,
    round(record.creditLocal2),
    round(record.creditForeign2),
    ...(withText ? [record.description ?? '', record.reference ?? ''] : []),
  ]);
}

/** What `a` holds that `b` does not, counting duplicates. */
function multisetMinus(
  a: NormalizedRecord[],
  b: NormalizedRecord[],
  withText: boolean,
): NormalizedRecord[] {
  const counts = new Map<string, number>();
  for (const record of b) {
    const key = recordKey(record, withText);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const left: NormalizedRecord[] = [];
  for (const record of a) {
    const key = recordKey(record, withText);
    const count = counts.get(key) ?? 0;
    if (count > 0) {
      counts.set(key, count - 1);
    } else {
      left.push(record);
    }
  }
  return left;
}

function failed(outcome: ChargeOutcome): boolean {
  return outcome.status !== 'ok';
}

function sameSet<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const set = new Set(a);
  return b.every(item => set.has(item));
}

/** How the head's outcome for a charge differs from the base's, or null when it does not. */
export function compareCharge(base: ChargeOutcome, head: ChargeOutcome): ChargeChange | null {
  const kinds: ChangeKind[] = [];
  let recordsAdded: NormalizedRecord[] = [];
  let recordsRemoved: NormalizedRecord[] = [];

  if (failed(base) && !failed(head)) {
    kinds.push('ledger_fixed');
  } else if (!failed(base) && failed(head)) {
    kinds.push('ledger_broken');
  } else if (failed(base) && failed(head)) {
    if (base.status !== head.status || base.message !== head.message) {
      kinds.push('ledger_error_changed');
    }
  } else {
    if (!sameSet([...new Set(base.ledgerErrors)], [...new Set(head.ledgerErrors)])) {
      kinds.push('ledger_errors_changed');
    }
    if (base.isBalanced === false && head.isBalanced === true) {
      kinds.push('balanced_now');
    } else if (base.isBalanced === true && head.isBalanced === false) {
      kinds.push('unbalanced_now');
    }
    recordsAdded = multisetMinus(head.records, base.records, false);
    recordsRemoved = multisetMinus(base.records, head.records, false);
    if (recordsAdded.length || recordsRemoved.length) {
      kinds.push('records_changed');
    } else if (
      multisetMinus(head.records, base.records, true).length ||
      multisetMinus(base.records, head.records, true).length
    ) {
      kinds.push('records_text_changed');
    }
  }

  const baseMissing = base.missingInfo ?? [];
  const headMissing = head.missingInfo ?? [];
  const missingInfoAdded =
    base.missingInfo && head.missingInfo
      ? headMissing.filter(reason => !baseMissing.includes(reason))
      : [];
  const missingInfoCleared =
    base.missingInfo && head.missingInfo
      ? baseMissing.filter(reason => !headMissing.includes(reason))
      : [];
  if (missingInfoAdded.length) {
    kinds.push('missing_info_added');
  }
  if (missingInfoCleared.length) {
    kinds.push('missing_info_cleared');
  }

  if (!kinds.length) {
    return null;
  }
  const primary = CHANGE_KINDS.find(kind => kinds.includes(kind))!;
  return {
    chargeId: base.chargeId,
    ownerId: base.ownerId,
    kinds,
    primary,
    missingInfoAdded,
    missingInfoCleared,
    recordsAdded,
    recordsRemoved,
    base,
    head,
  };
}

/** A charge where `validateCharge` and the All Charges filter disagree, on one side. */
export type ParityMismatch = {
  chargeId: string;
  ownerId: string;
  /** reported by `validateCharge` only */
  typescriptOnly: MissingInfoReason[];
  /** reported by the SQL filter only */
  sqlOnly: MissingInfoReason[];
};

export function parityMismatches(outcomes: Iterable<ChargeOutcome>): ParityMismatch[] {
  const mismatches: ParityMismatch[] = [];
  for (const outcome of outcomes) {
    if (!outcome.missingInfo || !outcome.sqlMissingInfo) {
      continue;
    }
    const sql = outcome.sqlMissingInfo;
    const ts = outcome.missingInfo;
    const typescriptOnly = ts.filter(reason => !sql.includes(reason));
    const sqlOnly = sql.filter(reason => !ts.includes(reason));
    if (typescriptOnly.length || sqlOnly.length) {
      mismatches.push({
        chargeId: outcome.chargeId,
        ownerId: outcome.ownerId,
        typescriptOnly,
        sqlOnly,
      });
    }
  }
  return mismatches;
}

/** The net movement (debits less credits, in local currency) of each entity in each year. */
export function entityTotalsByYear(outcomes: Iterable<ChargeOutcome>): Map<string, number> {
  const totals = new Map<string, number>();
  const add = (year: string, entity: string | null, amount: number | null) => {
    if (!entity || amount === null) {
      return;
    }
    const key = `${year}|${entity}`;
    totals.set(key, (totals.get(key) ?? 0) + amount);
  };
  for (const outcome of outcomes) {
    for (const record of outcome.records) {
      const year = record.invoiceDate.slice(0, 4);
      add(year, record.debit1, record.debitLocal1);
      add(year, record.debit2, record.debitLocal2);
      add(year, record.credit1, record.creditLocal1 === null ? null : -record.creditLocal1);
      add(year, record.credit2, record.creditLocal2 === null ? null : -record.creditLocal2);
    }
  }
  return totals;
}

export type TotalsDelta = { year: string; entityId: string; base: number; head: number };

/** Where the base and head totals differ by a cent or more, largest difference first. */
export function totalsDeltas(base: Map<string, number>, head: Map<string, number>): TotalsDelta[] {
  const keys = new Set([...base.keys(), ...head.keys()]);
  const deltas: TotalsDelta[] = [];
  for (const key of keys) {
    const before = base.get(key) ?? 0;
    const after = head.get(key) ?? 0;
    if (Math.abs(after - before) >= CENT) {
      const [year, entityId] = key.split('|');
      deltas.push({ year, entityId, base: before, head: after });
    }
  }
  return deltas.sort(
    (a, b) => b.year.localeCompare(a.year) || Math.abs(b.head - b.base) - Math.abs(a.head - a.base),
  );
}

/**
 * What a charge is made of, with no ids, amounts, names or exact dates: the description a test case
 * can be written from. Charges with the same shape and the same change are counted together.
 */
export type ChargeShape = {
  change: ChangeKind;
  chargeType: string;
  documentTypes: string[];
  documentCurrencies: string[];
  transactionCurrencies: string[];
  transactions: number;
  miscExpenses: number;
  /** days between the earliest and the latest document or transaction, in rough buckets */
  dateSpan: 'same day' | 'under a month' | 'under a year' | 'a year or more' | 'no dates';
  lockedInSource: boolean;
  count: number;
};

function dateSpan(facts: ChargeFacts): ChargeShape['dateSpan'] {
  const times = [...facts.documents, ...facts.transactions]
    .map(item => (item.date ? Date.parse(item.date) : Number.NaN))
    .filter(time => !Number.isNaN(time));
  if (!times.length) {
    return 'no dates';
  }
  const days = (Math.max(...times) - Math.min(...times)) / 86_400_000;
  if (days < 1) {
    return 'same day';
  }
  if (days < 31) {
    return 'under a month';
  }
  if (days < 365) {
    return 'under a year';
  }
  return 'a year or more';
}

const sorted = (values: (string | null)[]) =>
  values.map(value => value ?? 'none').sort((a, b) => a.localeCompare(b));
const distinctSorted = (values: (string | null)[]) => [...new Set(sorted(values))];

export function chargeShapes(
  changes: ChargeChange[],
  facts: Map<string, ChargeFacts>,
): ChargeShape[] {
  const shapes = new Map<string, ChargeShape>();
  for (const change of changes) {
    const fact = facts.get(change.chargeId);
    if (!fact) {
      continue;
    }
    const shape: Omit<ChargeShape, 'count'> = {
      change: change.primary,
      chargeType: fact.type ?? 'inferred',
      documentTypes: sorted(fact.documents.map(document => document.type)),
      documentCurrencies: distinctSorted(fact.documents.map(document => document.currency)),
      transactionCurrencies: distinctSorted(fact.transactions.map(tx => tx.currency)),
      transactions: fact.transactions.length,
      miscExpenses: fact.miscExpenses,
      dateSpan: dateSpan(fact),
      lockedInSource: fact.lockedInSource,
    };
    const key = JSON.stringify(shape);
    const existing = shapes.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      shapes.set(key, { ...shape, count: 1 });
    }
  }
  return [...shapes.values()].sort(
    (a, b) => CHANGE_KINDS.indexOf(a.change) - CHANGE_KINDS.indexOf(b.change) || b.count - a.count,
  );
}

export type Comparison = {
  changes: ChargeChange[];
  /** charges one side has an outcome for and the other does not */
  onlyInBase: string[];
  onlyInHead: string[];
  countsByKind: Record<ChangeKind, number>;
  totals: TotalsDelta[];
  parity: { base: ParityMismatch[] | null; head: ParityMismatch[] | null };
  shapes: ChargeShape[];
};

export function compareSides(
  base: Map<string, ChargeOutcome>,
  head: Map<string, ChargeOutcome>,
  facts: Map<string, ChargeFacts>,
): Comparison {
  const changes: ChargeChange[] = [];
  const onlyInBase: string[] = [];
  for (const [chargeId, before] of base) {
    const after = head.get(chargeId);
    if (!after) {
      onlyInBase.push(chargeId);
      continue;
    }
    const change = compareCharge(before, after);
    if (change) {
      changes.push(change);
    }
  }
  const onlyInHead = [...head.keys()].filter(chargeId => !base.has(chargeId));

  const countsByKind = Object.fromEntries(CHANGE_KINDS.map(kind => [kind, 0])) as Record<
    ChangeKind,
    number
  >;
  for (const change of changes) {
    for (const kind of change.kinds) {
      countsByKind[kind] += 1;
    }
  }
  changes.sort(
    (a, b) =>
      CHANGE_KINDS.indexOf(a.primary) - CHANGE_KINDS.indexOf(b.primary) ||
      a.chargeId.localeCompare(b.chargeId),
  );

  const hasSql = (side: Map<string, ChargeOutcome>) =>
    [...side.values()].some(outcome => outcome.sqlMissingInfo !== null);

  return {
    changes,
    onlyInBase,
    onlyInHead,
    countsByKind,
    totals: totalsDeltas(entityTotalsByYear(base.values()), entityTotalsByYear(head.values())),
    parity: {
      base: hasSql(base) ? parityMismatches(base.values()) : null,
      head: hasSql(head) ? parityMismatches(head.values()) : null,
    },
    shapes: chargeShapes(changes, facts),
  };
}
