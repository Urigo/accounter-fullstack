import type { Figure } from './statements-model.helper.js';

/**
 * How the statements print amounts, dates and texts. Amounts are whole agorot (integers) until
 * they are printed, so nothing here adds up floating point shekels.
 */

/** A sum in shekels as whole agorot. */
export function agorotOf(shekels: number): number {
  const agorot = Math.round(Math.abs(shekels) * 100);
  return shekels < 0 && agorot !== 0 ? -agorot : agorot;
}

/** Whole shekels of an amount in agorot, half away from zero. */
export function wholeShekels(agorot: number): number {
  const whole = Math.floor((Math.abs(agorot) + 50) / 100);
  return agorot < 0 && whole !== 0 ? -whole : whole;
}

const withThousands = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** A whole number as it prints: "1,234", in brackets when negative, "-" for zero. */
export function shownText(whole: number): string {
  if (whole === 0) {
    return '-';
  }
  const digits = withThousands(String(Math.abs(whole)));
  return whole < 0 ? `(${digits})` : digits;
}

/** The printed figure of an exact amount in agorot. */
export function figureOf(agorot: number): Figure {
  const shown = wholeShekels(agorot);
  return { exact: agorot / 100, shown, text: shownText(shown) };
}

/** An exact amount for a check's message: "1,234.56", "-1,234.56". */
export function exactText(agorot: number): string {
  const abs = Math.abs(agorot);
  const text = `${withThousands(String(Math.floor(abs / 100)))}.${String(abs % 100).padStart(2, '0')}`;
  return agorot < 0 ? `-${text}` : text;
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
