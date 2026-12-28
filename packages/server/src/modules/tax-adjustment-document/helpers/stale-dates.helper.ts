/**
 * Dates a person typed into a text that is copied from year to year. A text that says "31 בדצמבר
 * 2024" still says so when it is copied into 2025, where a variable ({{year}}, {{periodEnd}})
 * would have moved on. This finds what was typed, so a check can name it.
 */

/** How far from the report's year a typed year still reads as a year of the books, not of a law. */
const YEAR_WINDOW = 10;

const VARIABLE = /\{\{[^{}]*\}\}/g;
/** 31.12.2024, 31/12/24, 31-12-2024 */
const NUMERIC_DATE = /(?<!\d)\d{1,2}[./-]\d{1,2}[./-](\d{4}|\d{2})(?!\d)/g;
/** A year on its own: not a part of a longer number, of an amount (1,999) or of a decimal */
const YEAR = /(?<![\d.,])(?:19|20)\d{2}(?![\d]|[.,]\d)/g;

/**
 * The years and dates written in `text` that are not of `year`, each as it was written, once.
 *
 * - A numeric date (31.12.2024, 31/12/24) of any year other than the allowed ones.
 * - A year on its own within ten years of `year` that is not an allowed one. A year further away
 *   is taken for the year of a law (the Income Tax Ordinance of 1961) and is left alone.
 *
 * Variables (`{{year}}`) are not text a person typed, and are skipped.
 *
 * @param allowedYears the years the text may name; the report's year when omitted. The notes of
 *   financial statements name the prior year as well.
 */
export function staleDatesIn(
  text: string,
  year: number,
  allowedYears: readonly number[] = [year],
): string[] {
  const found: string[] = [];
  const add = (written: string) => {
    if (!found.includes(written)) {
      found.push(written);
    }
  };
  const typed = text.replace(VARIABLE, ' ');
  const withoutDates = typed.replace(NUMERIC_DATE, (written: string, yearPart: string) => {
    const dateYear = yearPart.length === 2 ? 2000 + Number(yearPart) : Number(yearPart);
    if (!allowedYears.includes(dateYear)) {
      add(written);
    }
    return ' ';
  });
  for (const [written] of withoutDates.matchAll(YEAR)) {
    const typedYear = Number(written);
    if (Math.abs(typedYear - year) <= YEAR_WINDOW && !allowedYears.includes(typedYear)) {
      add(written);
    }
  }
  return found;
}
