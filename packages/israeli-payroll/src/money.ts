/** How amounts are rounded: to whole shekels (as observed in payroll software) or to agorot. */
export type MoneyRounding = 'shekel' | 'agora';

/** Round half away from zero, tolerant of binary floating-point noise. */
export function roundTo(x: number, decimals = 0): number {
  const f = 10 ** decimals;
  const v = Math.abs(x) * f;
  return (Math.sign(x) * Math.round(v + 1e-7)) / f || 0;
}

export function roundMoney(x: number, unit: MoneyRounding = 'shekel'): number {
  return roundTo(x, unit === 'shekel' ? 0 : 2);
}

/** Sum with agorot precision, so a long list of amounts does not drift. */
export function sum(values: Iterable<number>): number {
  let s = 0;
  for (const v of values) s += v;
  return roundTo(s, 2);
}
