import type { Bracket } from '../rules/index.js';

/** Tax on `income` under progressive brackets (`upTo` inclusive tops). Unrounded. */
export function bracketTax(income: number, brackets: readonly Bracket[]): number {
  let tax = 0;
  let floor = 0;
  for (const b of brackets) {
    if (income <= floor) break;
    const top = b.upTo ?? Number.POSITIVE_INFINITY;
    tax += (Math.min(income, top) - floor) * b.rate;
    floor = top;
  }
  return tax;
}

/** Monthly brackets widened to `months` months, as the cumulative method uses them. */
export function scaleBrackets(brackets: readonly Bracket[], months: number): Bracket[] {
  return brackets.map(b => ({ upTo: b.upTo === null ? null : b.upTo * months, rate: b.rate }));
}

/** The rate of the bracket the next shekel of `income` falls in. */
export function marginalRate(income: number, brackets: readonly Bracket[]): number {
  for (const b of brackets) if (b.upTo === null || income < b.upTo) return b.rate;
  return brackets.at(-1)?.rate ?? 0;
}
