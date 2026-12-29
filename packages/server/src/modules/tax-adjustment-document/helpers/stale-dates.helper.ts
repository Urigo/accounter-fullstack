/**
 * Dates a person typed into a text that is copied from year to year. A text that says "31 בדצמבר
 * 2024" still says so when it is copied into 2025, where a variable ({{year}}, {{periodEnd}})
 * would have moved on. This finds what was typed, so a check can name it.
 */

/** How far from the report's year a typed year still reads as a year of the books, not of a law. */
const YEAR_WINDOW = 10;

const VARIABLE = /\{\{[^{}]*\}\}/g;
/**
 * 31.12.2024, 31/12/24, 31-12-2024. Not a part of a longer dotted number: "סעיף 1.3.2.10" is a
 * section, not a date.
 */
const NUMERIC_DATE = /(?<![\d.])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?![\d]|\.\d)/g;
/** A year on its own: not a part of a longer number, of an amount (1,999) or of a decimal */
const YEAR = /(?<![\d.,])(?:19|20)\d{2}(?![\d]|[.,]\d)/g;
/** The Hebrew months, after which a Hebrew year is the year of a date and not of a law. */
const HEBREW_MONTH =
  "תשרי|מרחשוון|חשוון|חשון|כסלו|טבת|שבט|אדר|אדר א['׳]|אדר ב['׳]|ניסן|אייר|סיוון|סיון|תמוז|אב|אלול";
/**
 * The civil year a law is cited with, after its Hebrew year: `התשמ"ה - 1985`, `התשפ"א-2021`,
 * `התשפ"א (2021)`, `התשפ"א, 2021`. The year of a law is not a date of the books, however near the
 * report's year it is. A Hebrew year that follows a month (`כ"ט בטבת התשפ"ה - 2024`) is the year
 * of a date, and the civil year after it is read like any other.
 */
const LAW_YEAR = new RegExp(
  `(?<![א-ת])(?<!(?:${HEBREW_MONTH}),?\\s+)(ה?תש[א-ת]{0,2}["״'׳][א-ת]\\s*(?:[-–־,]\\s*|\\(\\s*))(?:19|20)\\d{2}(?!\\d)`,
  'g',
);
/** A numbered part of a text: what follows such a word is its number, whatever it looks like. */
const NUMBERED_PART = /(?:סעיף|סעיפים|תקן|תקנה|פרק|גרסה|מספר|מס['׳])\s*$/;

/**
 * Whether three numbers read as a date of `year`'s books. A year of four digits needs only a day
 * and a month that exist. A year of two digits is how sections and standards are numbered as well
 * ("3.2.10"), so it is a date as dates are written in full, with slashes or with a day and a
 * month of two digits each (31.12.24), or when it is of the report's year or one next to it
 * (1.1.24 in the document of 2025: the date a copied text most often carries).
 */
function readsAsDate(
  [day, separator, month, yearPart]: [string, string, string, string],
  year: number,
): boolean {
  const plausible =
    Number(day) >= 1 && Number(day) <= 31 && Number(month) >= 1 && Number(month) <= 12;
  if (!plausible) {
    return false;
  }
  return (
    yearPart.length === 4 ||
    separator === '/' ||
    (day.length === 2 && month.length === 2) ||
    Math.abs(2000 + Number(yearPart) - year) <= 1
  );
}

/**
 * The years and dates written in `text` that are not of `year`, each as it was written, once.
 *
 * - A numeric date (31.12.2024, 31/12/24) of any year other than the allowed ones.
 * - A year on its own within ten years of `year` that is not an allowed one. A year further away
 *   is taken for the year of a law (the Income Tax Ordinance of 1961) and is left alone, and so is
 *   the civil year that follows a law's Hebrew year, whatever it is.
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
  const typed = text.replace(VARIABLE, ' ').replace(LAW_YEAR, '$1 ');
  const withoutDates = typed.replace(
    NUMERIC_DATE,
    (
      written: string,
      day: string,
      separator: string,
      month: string,
      yearPart: string,
      offset: number,
    ) => {
      // the number of a section or a standard, which the year scan below must not read either
      if (NUMBERED_PART.test(typed.slice(0, offset))) {
        return ' ';
      }
      if (!readsAsDate([day, separator, month, yearPart], year)) {
        return written;
      }
      const dateYear = yearPart.length === 2 ? 2000 + Number(yearPart) : Number(yearPart);
      if (!allowedYears.includes(dateYear)) {
        add(written);
      }
      return ' ';
    },
  );
  for (const [written] of withoutDates.matchAll(YEAR)) {
    const typedYear = Number(written);
    if (Math.abs(typedYear - year) <= YEAR_WINDOW && !allowedYears.includes(typedYear)) {
      add(written);
    }
  }
  return found;
}
