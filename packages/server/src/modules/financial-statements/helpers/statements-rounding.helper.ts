import {
  isOnlyWithSeveralRows,
  STATEMENT_KEYS,
  type StatementsSettings,
} from './settings.helper.js';
import type { YearColumn } from './statements-computation.helper.js';
import { RETAINED_EARNINGS_ROW_KEYS } from './statements-model.helper.js';
import {
  isNothing,
  sameAmount,
  wholeAgorot,
  wholeProfit,
  wholeShekels,
} from './statements-text.helper.js';

/**
 * How the figures of one column are rounded to whole shekels so that every printed total is the
 * sum of the printed figures it adds up (`docs/financial-statements/spec.md`, "Rounding").
 *
 * Rounding each figure on its own leaves totals a shekel away from their rows. Here the figures of
 * a column are rounded together, from the top down: a total is rounded first, and the rows it adds
 * up are then rounded so that they add up to the figure the total prints. The exact amounts are
 * not touched; only the whole shekels each figure prints are decided here.
 */

/** A figure of a column: an amount that prints in whole shekels. */
export type RoundedAmount = {
  id: string;
  /** agorot as they were added up, fractions of an agora included */
  amount: number;
  /** the whole shekels the figure prints whatever the others do: it was decided elsewhere */
  fixed?: number;
  /**
   * how many shekels beyond the two whole numbers around its amount the figure may print, either
   * way, when the others leave it no nearer one; none when omitted
   */
  room?: number;
};

/** A figure that is the sum of others: the figure `id` prints must be what `terms` add up to. */
export type RoundedSum = {
  id: string;
  terms: readonly { id: string; sign: 1 | -1 }[];
};

/** What an amount in shekels may be off a whole number by and still be that number. */
const WHOLE = 1e-8;

/** Distances from the exact amount that differ by less than this are the same distance. */
const SAME_DISTANCE = 1e-7;

type Term = { id: string; factor: number };

/**
 * The sums that hold in the exact amounts, by the id of the figure, each term once with what it
 * counts for. No rounding makes the others add up.
 */
function relationsOf(
  amounts: readonly RoundedAmount[],
  sums: readonly RoundedSum[],
): Map<string, Term[][]> {
  const exact = new Map(amounts.map(({ id, amount }) => [id, amount]));
  const relations = new Map<string, Term[][]>();
  for (const sum of sums) {
    if (!exact.has(sum.id) || sum.terms.some(term => !exact.has(term.id))) {
      continue;
    }
    const factors = new Map<string, number>();
    for (const term of sum.terms) {
      factors.set(term.id, (factors.get(term.id) ?? 0) + term.sign);
    }
    const terms = [...factors]
      .filter(([id, factor]) => factor !== 0 && id !== sum.id)
      .map(([id, factor]) => ({ id, factor }));
    const total = terms.reduce((acc, term) => acc + term.factor * exact.get(term.id)!, 0);
    if (terms.length === 0 || !sameAmount(total, exact.get(sum.id)!)) {
      continue;
    }
    relations.set(sum.id, [...(relations.get(sum.id) ?? []), terms]);
  }
  return relations;
}

/** How many of the sums the whole shekels do not meet. */
const countUnmet = (
  relations: ReadonlyMap<string, readonly Term[][]>,
  shown: ReadonlyMap<string, number>,
): number =>
  [...relations]
    .flatMap(([id, sumsOfId]) => sumsOfId.map(terms => ({ id, terms })))
    .filter(
      ({ id, terms }) =>
        terms.reduce((total, term) => total + term.factor * shown.get(term.id)!, 0) !==
        shown.get(id),
    ).length;

/**
 * The whole shekels every figure prints, by id.
 *
 * - A figure prints one of the two whole numbers its exact amount lies between, so it is never a
 *   whole shekel or more away from the exact amount. An amount that is a whole number of shekels
 *   prints as it is, and an amount of nothing (under half an agora) prints zero: neither is ever
 *   given a shekel of another row. Only a figure with `room` may go past the two, and only as far
 *   as the figures around it make it; an amount of nothing prints zero there too.
 * - A figure that nothing adds up prints its own rounding, half away from zero.
 * - The rows a sum adds up start from their own rounding. When they then add up to more or less
 *   than the figure of the sum, the difference goes, a shekel a row, to the rows whose exact amount
 *   is nearest to the next whole number in that direction: the rows that were nearest to rounding
 *   the other way. Between rows at the same distance the larger amount takes it, and between equal
 *   amounts the row that comes first.
 * - Before a figure is decided, what the rows under it can add up to is worked out, down to the
 *   last row, with the figures that are already fixed as they are. The figure is chosen within
 *   that, so a figure that is fixed further down (the year's result, the opening balance of the
 *   retained earnings, a prior-year override) is met where the amounts allow it.
 * - A sum whose exact amount is not what its terms add up to is left alone: no rounding makes it
 *   add up. So is a sum that fixed figures leave no way to meet: its rows print their own
 *   rounding. The checks name both.
 * - A row may be counted in sums that are not one inside the other. Going down one sum at a time
 *   can then miss figures that meet them all, so they are searched for, starting from the figures
 *   of the pass. Such sums can also have no whole figures that meet them all (three rows of 0.50
 *   that add up to 1 two by two); the checks name those.
 */
export function roundTogether(
  amounts: readonly RoundedAmount[],
  sums: readonly RoundedSum[],
): Map<string, number> {
  const byId = new Map(amounts.map(amount => [amount.id, amount]));
  const position = new Map(amounts.map((amount, index) => [amount.id, index]));
  const exactOf = (id: string): number => byId.get(id)!.amount;

  const relations = relationsOf(amounts, sums);
  const isTerm = new Set([...relations.values()].flat(2).map(term => term.id));

  const shown = new Map<string, number>();

  /** The whole numbers a figure may print by its own amount: the two it lies between, and its room. */
  const own = (id: string): [number, number] => {
    const { amount, fixed, room = 0 } = byId.get(id)!;
    if (fixed !== undefined) {
      return [fixed, fixed];
    }
    if (isNothing(amount)) {
      return [0, 0];
    }
    // An amount that is whole shekels to the agora prints as it is: 100.004 is 100.00.
    if (wholeAgorot(amount) % 100 === 0) {
      return [wholeShekels(amount) - room, wholeShekels(amount) + room];
    }
    const shekels = amount / 100;
    return [Math.floor(shekels + WHOLE) - room, Math.ceil(shekels - WHOLE) + room];
  };

  // What a figure may print so that the rows under it can still add up to it. Worked out again
  // after every figure that is decided.
  let ranges = new Map<string, [number, number]>();
  const open = new Set<string>();
  const range = (id: string): [number, number] => {
    const decided = shown.get(id);
    if (decided !== undefined) {
      return [decided, decided];
    }
    const known = ranges.get(id);
    if (known) {
      return known;
    }
    let [low, high] = own(id);
    // Validation refuses a sum that adds itself up; `open` keeps a stored one from looping.
    if (!open.has(id)) {
      open.add(id);
      for (const terms of relations.get(id) ?? []) {
        let least = 0;
        let most = 0;
        for (const term of terms) {
          const [termLow, termHigh] = range(term.id);
          least += term.factor * (term.factor > 0 ? termLow : termHigh);
          most += term.factor * (term.factor > 0 ? termHigh : termLow);
        }
        // Terms that cannot reach the figure at all do not narrow it: that sum stays unmet.
        if (Math.max(low, least) <= Math.min(high, most)) {
          low = Math.max(low, least);
          high = Math.min(high, most);
        }
      }
      open.delete(id);
    }
    ranges.set(id, [low, high]);
    return [low, high];
  };

  const within = (value: number, [low, high]: [number, number]): number =>
    Math.min(Math.max(value, low), high);
  /** A figure's own rounding, or the nearest to it that the rows under it can add up to. */
  const preferred = (id: string, allowed: [number, number]): number => {
    const { amount, fixed } = byId.get(id)!;
    return within(fixed ?? wholeShekels(amount), allowed);
  };

  /** the figures in the order they were decided */
  const decidedOrder: string[] = [];
  const decide = (id: string, value: number): void => {
    if (shown.has(id)) {
      return;
    }
    shown.set(id, value);
    decidedOrder.push(id);
    ranges = new Map();
    for (const terms of relations.get(id) ?? []) {
      distribute(terms, value);
    }
  };

  /** Rounds the terms of a sum so that they add up to the figure the sum prints. */
  const distribute = (terms: readonly Term[], figure: number): void => {
    let left = figure;
    const undecided: (Term & { allowed: [number, number]; value: number; own: number })[] = [];
    for (const term of terms) {
      const decided = shown.get(term.id);
      if (decided === undefined) {
        const allowed = range(term.id);
        const value = preferred(term.id, allowed);
        undecided.push({ ...term, allowed, value, own: value });
        left -= term.factor * value;
      } else {
        left -= term.factor * decided;
      }
    }
    while (left !== 0) {
      const direction = Math.sign(left);
      let best: { term: (typeof undecided)[number]; next: number; distance: number } | null = null;
      for (const term of undecided) {
        if (Math.abs(term.factor) > Math.abs(left)) {
          continue;
        }
        const next = term.value + direction * Math.sign(term.factor);
        if (next < term.allowed[0] || next > term.allowed[1]) {
          continue;
        }
        const distance = Math.abs(next - exactOf(term.id) / 100);
        const closer = best !== null && distance < best.distance - SAME_DISTANCE;
        const asClose = best !== null && Math.abs(distance - best.distance) <= SAME_DISTANCE;
        const larger =
          best !== null && Math.abs(exactOf(term.id)) > Math.abs(exactOf(best.term.id));
        const sameSize =
          best !== null && Math.abs(exactOf(term.id)) === Math.abs(exactOf(best.term.id));
        const earlier = best !== null && position.get(term.id)! < position.get(best.term.id)!;
        if (best === null || closer || (asClose && (larger || (sameSize && earlier)))) {
          best = { term, next, distance };
        }
      }
      if (!best) {
        break;
      }
      left -= best.term.factor * (best.next - best.term.value);
      best.term.value = best.next;
    }
    // A sum that cannot be reached is left alone: each of its rows prints its own rounding, and
    // is not moved a shekel towards a figure the rows cannot add up to anyway.
    if (left !== 0) {
      for (const term of undecided) {
        term.value = term.own;
      }
    }
    for (const term of undecided) {
      decide(term.id, term.value);
    }
  };

  // From the top down: the figures nothing adds up, the smaller first, so that a sum beside the
  // main totals (a subtotal no total counts) is settled before a total that shares its rows.
  const sizes = new Map<string, number>();
  const sizeOf = (id: string): number => {
    const known = sizes.get(id);
    if (known !== undefined) {
      return known;
    }
    const under = new Set<string>();
    const walk = (at: string): void => {
      for (const terms of relations.get(at) ?? []) {
        for (const term of terms) {
          if (!under.has(term.id)) {
            under.add(term.id);
            walk(term.id);
          }
        }
      }
    };
    walk(id);
    sizes.set(id, under.size);
    return under.size;
  };
  const tops = amounts
    .map(amount => amount.id)
    .filter(id => !isTerm.has(id))
    .sort((first, second) => sizeOf(first) - sizeOf(second));
  for (const id of [...tops, ...byId.keys()]) {
    if (!shown.has(id)) {
      decide(id, preferred(id, range(id)));
    }
  }

  // Going down one sum at a time settles every layout where a row is counted in one chain of
  // totals. Where a row is counted in sums that are not one inside the other (a subtotal beside
  // the totals that shares rows with them), a sum met first can leave a later one no way to add
  // up although figures that meet both exist. Then they are searched for.
  if (countUnmet(relations, shown) === 0) {
    return shown;
  }
  return searchFigures() ?? shown;

  /**
   * Figures that meet every sum, each one of the whole numbers its amount lets it print, or
   * null when there are none (or too many ways to look through). The figures of the pass above
   * are tried first, in the order they were decided, so the result stays as near to it as the
   * sums allow.
   */
  function searchFigures(): Map<string, number> | null {
    type Bounds = Map<string, [number, number]>;
    const constraints = [...relations].flatMap(([id, sumsOfId]) =>
      sumsOfId.map(terms => [{ id, factor: -1 }, ...terms]),
    );
    /** Narrows every figure to what the sums still allow; false when a sum cannot be met. */
    const narrow = (bounds: Bounds): boolean => {
      for (let changed = true; changed;) {
        changed = false;
        for (const terms of constraints) {
          let least = 0;
          let most = 0;
          for (const { id, factor } of terms) {
            const [low, high] = bounds.get(id)!;
            least += factor * (factor > 0 ? low : high);
            most += factor * (factor > 0 ? high : low);
          }
          if (least > 0 || most < 0) {
            return false;
          }
          for (const { id, factor } of terms) {
            const [low, high] = bounds.get(id)!;
            // what the other terms leave for this one, so that all of them add up to zero
            const othersLeast = least - factor * (factor > 0 ? low : high);
            const othersMost = most - factor * (factor > 0 ? high : low);
            const from = factor > 0 ? -othersMost / factor : -othersLeast / factor;
            const to = factor > 0 ? -othersLeast / factor : -othersMost / factor;
            const nextLow = Math.max(low, Math.ceil(from - WHOLE));
            const nextHigh = Math.min(high, Math.floor(to + WHOLE));
            if (nextLow > nextHigh) {
              return false;
            }
            if (nextLow !== low || nextHigh !== high) {
              bounds.set(id, [nextLow, nextHigh]);
              least += factor * (factor > 0 ? nextLow - low : nextHigh - high);
              most += factor * (factor > 0 ? nextHigh - high : nextLow - low);
              changed = true;
            }
          }
        }
      }
      return true;
    };

    const start: Bounds = new Map(amounts.map(({ id }) => [id, own(id)]));
    if (!narrow(start)) {
      return null;
    }
    let tries = 20_000;
    const settle = (bounds: Bounds, from: number): Bounds | null => {
      let index = from;
      while (index < decidedOrder.length) {
        const [low, high] = bounds.get(decidedOrder[index]!)!;
        if (low !== high) {
          break;
        }
        index++;
      }
      if (index === decidedOrder.length) {
        return bounds;
      }
      const id = decidedOrder[index]!;
      const [low, high] = bounds.get(id)!;
      const first = within(shown.get(id)!, [low, high]);
      const values = Array.from({ length: high - low + 1 }, (_, index) => low + index).sort(
        (one, other) => Math.abs(one - first) - Math.abs(other - first),
      );
      for (const value of values) {
        if (tries-- <= 0) {
          return null;
        }
        const next: Bounds = new Map(bounds);
        next.set(id, [value, value]);
        const settled = narrow(next) ? settle(next, index + 1) : null;
        if (settled) {
          return settled;
        }
      }
      return null;
    };
    const settled = settle(start, 0);
    return settled && new Map([...settled].map(([id, [low]]) => [id, low]));
  }
}

/**
 * The whole shekels every figure of one column prints, by the row's key; the rows of the retained
 * earnings movement by `RETAINED_EARNINGS_ROW_KEYS`, the dividend as the amount distributed.
 *
 * The sums of the column, in the order they are met:
 *
 * 1. Each total and subtotal is what its terms add up to.
 * 2. The two totals of the balance sheet print one figure, when their exact amounts are equal.
 * 3. An item is what its note rows add up to, when it holds nothing outside them.
 * 4. The retained earnings item of the balance sheet is the closing balance of the movement,
 *    which is the opening balance plus the result less the dividend.
 * 5. The result of the movement is the result row of the profit and loss.
 *
 * The year's result is never moved to make the others add up: it prints its own amount, rounded to
 * the nearest shekel, in every place. So do the profit before tax and the other subtotals of the
 * profit and loss: the items between them take the difference (`heldFigures`). In the balance sheet
 * and the movement the retained earnings carry it:
 *
 * - The year opens at the figure the prior year closed with in print, and closes at what that, the
 *   result and the dividend add up to. The rest of the balance sheet is rounded around it.
 * - When the closing balance cannot print one of the two whole numbers around its amount, it (with
 *   the equity totals above it) may print one shekel further, so it is always under two shekels
 *   from its amount.
 * - When the figures still cannot add up (the rest of the balance sheet is whole shekels), or the
 *   closing balance would be further off, the opening balance is rounded as any row, and prints
 *   another figure than the prior year closed with. This keeps what is carried from growing from
 *   year to year.
 */
export function roundColumn(
  settings: StatementsSettings,
  column: YearColumn,
  options: {
    /** figures that are decided elsewhere, in whole shekels: the overrides of a prior column */
    fixed?: ReadonlyMap<string, number>;
    /** what the prior year's retained earnings closed with in print, when the year opens at it */
    openedAt?: number;
  } = {},
): {
  /** the whole shekels each figure prints */
  shown: Map<string, number>;
  /** whether the opening balance prints another figure than `openedAt`, so that the rest adds up */
  openingMoved: boolean;
} {
  const { openedAt } = options;
  const { amounts, sums } = figuresOf(
    settings,
    column,
    heldFigures(settings, column, options.fixed),
  );
  const openingKey = RETAINED_EARNINGS_ROW_KEYS.opening;
  const carrying = carryingKeys(settings);

  /** The opening balance at a figure, unless an override already decides it. */
  const openingAt = (figure: number): RoundedAmount[] =>
    amounts.map(amount =>
      amount.id === openingKey && amount.fixed === undefined
        ? { ...amount, fixed: figure }
        : amount,
    );
  const withRoom = (list: readonly RoundedAmount[]): RoundedAmount[] =>
    list.map(amount => (carrying.has(amount.id) ? { ...amount, room: 1 } : amount));
  const attempts: RoundedAmount[][] = [];
  if (openedAt !== undefined) {
    attempts.push(openingAt(openedAt), withRoom(openingAt(openedAt)));
  } else if (column.roll && column.roll.opening !== null) {
    // Nothing ties the opening balance: its own rounding, where the rest can add up around it.
    attempts.push(openingAt(wholeShekels(column.roll.opening)));
  }
  attempts.push(amounts);
  const relations = relationsOf(amounts, sums);
  let best: { shown: Map<string, number>; unmet: number } | null = null;
  // The first that adds up. A column that never does (its amounts do not) takes the one that
  // misses the fewest sums, the earlier one first.
  for (const attempt of attempts) {
    const shown = roundTogether(attempt, sums);
    const unmet = countUnmet(relations, shown);
    if (best === null || unmet < best.unmet) {
      best = { shown, unmet };
    }
    if (unmet === 0) {
      break;
    }
  }
  const { shown } = best!;
  const opening = shown.get(openingKey);
  return {
    shown,
    openingMoved: openedAt !== undefined && opening !== undefined && opening !== openedAt,
  };
}

/**
 * The figures of the profit and loss that print their own rounding whatever the rows around them
 * do, in whole shekels: the year's result (in its row and in the movement), the profit before tax
 * and the other subtotals. The items between them take the difference.
 *
 * The result always holds. The others hold in this order, as long as the rows can still add up:
 * first the subtotals the result is made of (the profit before tax), then the rest, each from the
 * last one up. Among those of the result, one that prints only over several rows (the subtotal of
 * the taxes) comes last: it may not print at all, and moves no figure that does. One does not hold where a subtotal adds up other subtotals and no item between them has
 * agorot to take the difference. An override of the result is left to decide what its other place
 * prints.
 */
function heldFigures(
  settings: StatementsSettings,
  column: YearColumn,
  overridden: ReadonlyMap<string, number> = new Map(),
): Map<string, number> {
  const { profitAndLoss, roll } = column;
  if (!profitAndLoss) {
    return new Map(overridden);
  }
  const rows = settings.statements.profitAndLoss;
  const sumRows = rows.filter(row => row.kind === 'subtotal' || row.kind === 'total');
  const movementKey = RETAINED_EARNINGS_ROW_KEYS.profit;
  const resultKey =
    settings.retainedEarnings?.profitKey ?? sumRows.findLast(row => row.kind === 'total')?.key;
  /** A row's own rounding, on its own side. */
  const ownOf = (key: string): number => {
    const amount = profitAndLoss.amounts.get(key) ?? 0;
    const row = rows.find(candidate => candidate.key === key);
    return row && row.kind !== 'heading' && row.side === 'debit'
      ? -wholeProfit(-amount) || 0
      : wholeProfit(amount);
  };

  let held = new Map(overridden);
  if (resultKey !== undefined && !held.has(resultKey) && !held.has(movementKey)) {
    held.set(resultKey, ownOf(resultKey));
    if (roll && roll.profit !== null) {
      held.set(movementKey, wholeProfit(roll.profit));
    }
  }

  // The profit and loss alone: the result is the only figure the rest of the column shares.
  const { amounts, sums } = figuresOf(settings, { ...column, balanceSheet: null, roll: null });
  const relations = relationsOf(amounts, sums);
  const unmetWith = (figures: ReadonlyMap<string, number>): number =>
    countUnmet(
      relations,
      roundTogether(
        amounts.map(amount => {
          const fixed = figures.get(amount.id);
          return fixed === undefined ? amount : { ...amount, fixed };
        }),
        sums,
      ),
    );
  const resultRow = sumRows.find(row => row.key === resultKey);
  const ofResult = new Set(resultRow?.terms.map(term => term.key));
  const free = sumRows.filter(row => row.key !== resultKey && !held.has(row.key)).toReversed();
  const ofTheResult = free.filter(row => ofResult.has(row.key));
  const others = [
    ...ofTheResult.filter(row => !isOnlyWithSeveralRows(row)),
    ...ofTheResult.filter(isOnlyWithSeveralRows),
    ...free.filter(row => !ofResult.has(row.key)),
  ];
  const all = new Map([...held, ...others.map(({ key }) => [key, ownOf(key)] as const)]);
  if (unmetWith(all) === 0) {
    return all;
  }
  let unmet = unmetWith(held);
  for (const { key } of others) {
    const next = new Map(held).set(key, ownOf(key));
    const unmetNext = unmetWith(next);
    if (unmetNext <= unmet) {
      held = next;
      unmet = unmetNext;
    }
  }
  return held;
}

/**
 * The figures that hold the closing balance of the retained earnings: the movement's, the item of
 * the balance sheet, and the sums that count it, up to the total its side closes with. That total
 * is not one of them: it prints what the other side prints.
 */
export function carryingKeys(settings: StatementsSettings): Set<string> {
  const { retainedEarnings } = settings;
  if (!retainedEarnings) {
    return new Set();
  }
  const rows = settings.statements.balanceSheet;
  const closing = closingTotals(rows);
  const keys = new Set<string>([
    RETAINED_EARNINGS_ROW_KEYS.closing,
    retainedEarnings.balanceSheetKey,
  ]);
  for (let size = 0; size !== keys.size;) {
    size = keys.size;
    for (const row of rows) {
      if (
        (row.kind === 'subtotal' || row.kind === 'total') &&
        row.key !== closing.debit &&
        row.key !== closing.credit &&
        row.terms.some(term => keys.has(term.key))
      ) {
        keys.add(row.key);
      }
    }
  }
  return keys;
}

/** The row each side of the balance sheet closes with: its last total. */
function closingTotals(rows: StatementsSettings['statements']['balanceSheet']): {
  debit?: string;
  credit?: string;
} {
  const totals: { debit?: string; credit?: string } = {};
  for (const row of rows) {
    if (row.kind === 'total') {
      totals[row.side] = row.key;
    }
  }
  return totals;
}

/** The amounts of a column and the sums they add up in. */
function figuresOf(
  settings: StatementsSettings,
  column: YearColumn,
  fixed: ReadonlyMap<string, number> = new Map(),
): { amounts: RoundedAmount[]; sums: RoundedSum[] } {
  const amounts: RoundedAmount[] = [];
  const sums: RoundedSum[] = [];
  const add = (id: string, amount: number): void => {
    const decided = fixed.get(id);
    amounts.push(decided === undefined ? { id, amount } : { id, amount, fixed: decided });
  };

  for (const statement of STATEMENT_KEYS) {
    const values = column[statement];
    if (!values) {
      continue;
    }
    const amountOf = (key: string): number => values.amounts.get(key) ?? 0;
    for (const row of settings.statements[statement]) {
      if (row.kind === 'heading') {
        continue;
      }
      add(row.key, amountOf(row.key));
      if (row.kind === 'item') {
        const noteRows = row.noteRows ?? [];
        for (const noteRow of noteRows) {
          add(noteRow.key, amountOf(noteRow.key));
        }
        sums.push({ id: row.key, terms: noteRows.map(({ key }) => ({ id: key, sign: 1 })) });
      } else {
        sums.push({ id: row.key, terms: row.terms.map(({ key, sign }) => ({ id: key, sign })) });
      }
    }
  }

  if (column.balanceSheet) {
    const totals = closingTotals(settings.statements.balanceSheet);
    if (totals.debit && totals.credit) {
      sums.push({ id: totals.debit, terms: [{ id: totals.credit, sign: 1 }] });
    }
  }

  const { retainedEarnings } = settings;
  const { roll } = column;
  if (retainedEarnings && roll) {
    const keys = RETAINED_EARNINGS_ROW_KEYS;
    if (roll.opening !== null) {
      add(keys.opening, roll.opening);
    }
    if (roll.profit !== null) {
      add(keys.profit, roll.profit);
      const profitRow = settings.statements.profitAndLoss.find(
        row => row.key === retainedEarnings.profitKey,
      );
      const isDebit = !!profitRow && profitRow.kind !== 'heading' && profitRow.side === 'debit';
      sums.push({
        id: keys.profit,
        terms: [{ id: retainedEarnings.profitKey, sign: isDebit ? -1 : 1 }],
      });
    }
    if (roll.dividend !== null) {
      add(keys.dividend, roll.dividend);
    }
    if (roll.closing !== null) {
      add(keys.closing, roll.closing);
      sums.push({
        id: keys.closing,
        terms: [
          { id: keys.opening, sign: 1 },
          { id: keys.profit, sign: 1 },
          { id: keys.dividend, sign: -1 },
        ],
      });
      sums.push({
        id: retainedEarnings.balanceSheetKey,
        terms: [{ id: keys.closing, sign: 1 }],
      });
    }
  }

  return { amounts, sums };
}

/** Whether a whole number of shekels is one of the two an amount in agorot lies between. */
export function isRoundingOf(shown: number, agorot: number): boolean {
  return Math.abs(shown - agorot / 100) < 1 - WHOLE;
}

/**
 * Whether a whole number of shekels is one the retained earnings may print for an amount in
 * agorot, with the shekel they may carry for the figures around them (`roundColumn`).
 */
export function isCarriedRoundingOf(shown: number, agorot: number): boolean {
  return Math.abs(shown - agorot / 100) < 2 - WHOLE;
}
