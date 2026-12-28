import { STATEMENT_KEYS, type StatementsSettings } from './settings.helper.js';
import type { YearColumn } from './statements-computation.helper.js';
import { RETAINED_EARNINGS_ROW_KEYS } from './statements-model.helper.js';
import { isNothing, sameAmount, wholeAgorot, wholeShekels } from './statements-text.helper.js';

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
 * The whole shekels every figure prints, by id.
 *
 * - A figure prints one of the two whole numbers its exact amount lies between, so it is never a
 *   whole shekel or more away from the exact amount. An amount that is a whole number of shekels
 *   prints as it is, and an amount of nothing (under half an agora) prints zero: neither is ever
 *   given a shekel of another row.
 * - A figure that nothing adds up prints its own rounding, half away from zero.
 * - The rows a sum adds up start from their own rounding. When they then add up to more or less
 *   than the figure of the sum, the difference goes, a shekel a row, to the rows whose exact amount
 *   is nearest to the next whole number in that direction: the rows that were nearest to rounding
 *   the other way. Between rows at the same distance the larger amount takes it, and between equal
 *   amounts the row that comes first.
 * - Before a figure is decided, what the rows under it can add up to is worked out, down to the
 *   last row, with the figures that are already fixed as they are. The figure is chosen within
 *   that, so a figure that is fixed further down (the opening balance of the retained earnings, a
 *   prior-year override) is met where the amounts allow it.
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

  // The sums that hold in the exact amounts, each term once with what it counts for.
  const relations = new Map<string, Term[][]>();
  const isTerm = new Set<string>();
  for (const sum of sums) {
    if (!byId.has(sum.id) || sum.terms.some(term => !byId.has(term.id))) {
      continue;
    }
    const factors = new Map<string, number>();
    for (const term of sum.terms) {
      factors.set(term.id, (factors.get(term.id) ?? 0) + term.sign);
    }
    const terms = [...factors]
      .filter(([id, factor]) => factor !== 0 && id !== sum.id)
      .map(([id, factor]) => ({ id, factor }));
    const total = terms.reduce((acc, term) => acc + term.factor * exactOf(term.id), 0);
    if (terms.length === 0 || !sameAmount(total, exactOf(sum.id))) {
      continue;
    }
    relations.set(sum.id, [...(relations.get(sum.id) ?? []), terms]);
    for (const term of terms) {
      isTerm.add(term.id);
    }
  }

  const shown = new Map<string, number>();

  /** The whole numbers a figure may print by its own amount: the two it lies between. */
  const own = (id: string): [number, number] => {
    const { amount, fixed } = byId.get(id)!;
    if (fixed !== undefined) {
      return [fixed, fixed];
    }
    if (isNothing(amount)) {
      return [0, 0];
    }
    // An amount that is whole shekels to the agora prints as it is: 100.004 is 100.00.
    if (wholeAgorot(amount) % 100 === 0) {
      return [wholeShekels(amount), wholeShekels(amount)];
    }
    const shekels = amount / 100;
    return [Math.floor(shekels + WHOLE), Math.ceil(shekels - WHOLE)];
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
  const isMet = (figures: ReadonlyMap<string, number>): boolean =>
    [...relations].every(([id, sumsOfId]) =>
      sumsOfId.every(
        terms =>
          terms.reduce((total, term) => total + term.factor * figures.get(term.id)!, 0) ===
          figures.get(id),
      ),
    );
  if (isMet(shown)) {
    return shown;
  }
  return searchFigures() ?? shown;

  /**
   * Figures that meet every sum, each one of the two whole numbers its amount lies between, or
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
      for (const value of [first, first === low ? high : low]) {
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
 * So the balance sheet is rounded first, from its totals down to the retained earnings; the
 * movement then gives the result, and the profit and loss is rounded from its result up to its
 * first row. What each figure can print is worked out before the figure above it is chosen
 * (`roundTogether`), so the chain is met from the total of the balance sheet down to the last
 * expense.
 *
 * @param fixed figures that are decided elsewhere, in whole shekels: the opening balance of the
 *   retained earnings as the prior year printed it, and the overrides of a prior column
 */
export function roundColumn(
  settings: StatementsSettings,
  column: YearColumn,
  fixed: ReadonlyMap<string, number> = new Map(),
): Map<string, number> {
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
    // The row each side closes with: its last total.
    const totals: { debit?: string; credit?: string } = {};
    for (const row of settings.statements.balanceSheet) {
      if (row.kind === 'total') {
        totals[row.side] = row.key;
      }
    }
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

  return roundTogether(amounts, sums);
}

/** Whether a whole number of shekels is one of the two an amount in agorot lies between. */
export function isRoundingOf(shown: number, agorot: number): boolean {
  return Math.abs(shown - agorot / 100) < 1 - WHOLE;
}
