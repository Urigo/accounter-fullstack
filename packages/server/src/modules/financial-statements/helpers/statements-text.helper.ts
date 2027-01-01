import type { Figure } from './statements-model.helper.js';

/**
 * How the statements print amounts, dates and texts. Amounts are carried in agorot as they were
 * added up, fractions of an agora included, and are rounded once, here, when a figure is produced.
 */

/**
 * What two sums may differ by and still be equal: less than half an agora. The ledger holds
 * amounts with fractions of an agora (currency conversions), so sums that are equal on paper
 * differ by what floating point adds.
 */
export const HALF_AGORA = 0.5;

/**
 * What the debits and the credits of the whole ledger may differ by, in agorot, before that alone
 * fails the statements: one shekel. Ledger generation accepts a balance of under half an agora in
 * each charge, so the charges of a long history can add up to more than half an agora with books
 * the app takes as balanced. Under this limit what decides is whether the printed totals agree.
 */
export const LEDGER_DIFFERENCE_LIMIT = 100;

/** What floating point may take from a half before it is rounded. */
const ROUNDING_EPSILON = 1e-6;

/** Whether an amount in agorot is nothing: under half an agora either way. */
export function isNothing(agorot: number): boolean {
  return Math.abs(agorot) < HALF_AGORA;
}

/** Whether two amounts in agorot are the same sum: they differ by less than half an agora. */
export function sameAmount(first: number, second: number): boolean {
  return isNothing(first - second);
}

/** An amount in agorot rounded to whole agorot, half away from zero. */
export function wholeAgorot(agorot: number): number {
  const whole = Math.floor(Math.abs(agorot) + 0.5 + ROUNDING_EPSILON);
  return agorot < 0 && whole !== 0 ? -whole : whole;
}

/** A sum in shekels as whole agorot. */
export function agorotOf(shekels: number): number {
  return wholeAgorot(shekels * 100);
}

/**
 * Whole shekels of an amount in agorot, half away from zero. Rounded from the amount as it is, not
 * from its whole agorot: 100.495 is 100, where rounding twice (100.50, then 101) would add a shekel
 * the sum does not have.
 */
export function wholeShekels(agorot: number): number {
  const whole = Math.floor((Math.abs(agorot) + 50 + ROUNDING_EPSILON) / 100);
  return agorot < 0 && whole !== 0 ? -whole : whole;
}

/**
 * Whole shekels of a profit in agorot, positive for a profit: a half goes up, also below zero, so a
 * loss of 100.50 is (100). It is how form 6111 and the tax adjustment document round a profit. It
 * also makes the difference of two rounded profits one of the two whole numbers their exact
 * difference lies between, so the rows between them can always add up.
 */
export function wholeProfit(agorot: number): number {
  return Math.floor((agorot + 50 + ROUNDING_EPSILON) / 100) || 0;
}

/**
 * `wholeProfit` of an amount in shekels: the one rounding of the tax adjustment document and of form
 * 6111, so the same amount is the same figure in both and in the statements. `Math.round` alone
 * parts from them on a half that floating point left a hair short (1,000.4999999999999).
 */
export function wholeProfitOfShekels(shekels: number): number {
  return wholeProfit(shekels * 100);
}

const withThousands = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** How zero prints beside a figure: a dash, or the digit. */
export type ZeroText = '0' | '-';

/** A whole number as it prints: "1,234", in brackets when negative, `zero` ("-") for zero. */
export function shownText(whole: number, zero: ZeroText = '-'): string {
  if (whole === 0) {
    return zero;
  }
  const digits = withThousands(String(Math.abs(whole)));
  return whole < 0 ? `(${digits})` : digits;
}

/**
 * The printed figure of an amount in agorot: to whole agorot for `exact`, and the whole shekels it
 * prints for `shown`. `shown` is never rounded from `exact`. It is given by the rounding of the
 * column the figure is in (`statements-rounding.helper.ts`), which makes the printed figures add
 * up; without one, the amount is rounded on its own, half away from zero.
 */
export function figureOf(
  agorot: number,
  zero: ZeroText = '-',
  shown: number = wholeShekels(agorot),
): Figure {
  const exact = wholeAgorot(agorot);
  return { exact: exact / 100, shown, text: shownText(shown, zero) };
}

/** An amount in agorot for a check's message, to the agora: "1,234.56", "-1,234.56". */
export function exactText(agorot: number): string {
  const rounded = wholeAgorot(agorot);
  const abs = Math.abs(rounded);
  const text = `${withThousands(String(Math.floor(abs / 100)))}.${String(abs % 100).padStart(2, '0')}`;
  return rounded < 0 ? `-${text}` : text;
}

/** A whole number for a check's message: "1,234", "-1,234". */
export function wholeText(whole: number): string {
  const text = withThousands(String(Math.abs(whole)));
  return whole < 0 ? `-${text}` : text;
}

const HEBREW_MONTHS = [
  'ינואר',
  'פברואר',
  'מרץ',
  'אפריל',
  'מאי',
  'יוני',
  'יולי',
  'אוגוסט',
  'ספטמבר',
  'אוקטובר',
  'נובמבר',
  'דצמבר',
];

/** A `yyyy-mm-dd` date as Hebrew prints it in a statement: "31 בדצמבר 2025". */
export function hebrewLongDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const monthName = HEBREW_MONTHS[(month ?? 0) - 1];
  if (!year || !day || !monthName) {
    return date;
  }
  return `${day} ב${monthName} ${year}`;
}

/** The values a text of the statements may name as `{{name}}`; null: not set yet. */
export type TextVariables = Readonly<Record<string, string | null>>;

export function textVariables(params: {
  company: string;
  year: number;
  approvalDate: string | null;
}): TextVariables {
  const { company, year, approvalDate } = params;
  return {
    company: company || null,
    year: String(year),
    priorYear: String(year - 1),
    periodEnd: hebrewLongDate(`${year}-12-31`),
    priorPeriodEnd: hebrewLongDate(`${year - 1}-12-31`),
    approvalDate: approvalDate ? hebrewLongDate(approvalDate) : null,
  };
}

const VARIABLE = /\{\{\s*([^{}]*?)\s*\}\}/g;

/**
 * A text with its variables filled in. A variable with no value (an unknown name, or the approval
 * date before it is set) stays as it was written and is reported in `unresolved`.
 */
export function fillVariables(
  text: string,
  variables: TextVariables,
): { text: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const filled = text.replace(VARIABLE, (written: string, name: string) => {
    const value = Object.hasOwn(variables, name) ? variables[name] : null;
    if (value == null) {
      if (!unresolved.includes(written)) {
        unresolved.push(written);
      }
      return written;
    }
    return value;
  });
  return { text: filled, unresolved };
}

/** The paragraphs of a text: a blank line ends one. */
export function paragraphsOf(text: string): string[] {
  return text
    .split(/\r?\n[^\S\n]*(?:\r?\n[^\S\n]*)+/)
    .map(paragraph => paragraph.trim())
    .filter(paragraph => paragraph.length > 0);
}
