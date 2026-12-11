import { z } from 'zod';

/**
 * A repeated element of the "mytrade" API, whose JSON is converted from XML (hence the `-` prefix
 * on attribute keys). In that conversion an element that occurs once can arrive as a lone object
 * instead of a one-item array, and an element that does not occur is left out altogether, or (to
 * be safe) comes as `null` or as the empty string of an empty element. All of them become an
 * array: a missing, `null` or `''` value is `[]` and a lone object is wrapped.
 */
export function toXmlList(value: unknown): unknown[] {
  if (value == null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

/** `toXmlList` as a schema: the items are then checked against `item`. */
export function xmlJsonList<T extends z.ZodType>(item: T) {
  return z.preprocess(toXmlList, z.array(item));
}

/**
 * `xmlJsonList` for a core schema whose rows stand on their own: a row that `item` cannot read is
 * dropped and the others are kept, so one odd row does not cost the whole list. The strict tier
 * still reports that row. Only for lists where a missing row is noticed and harmless (a latest
 * prices batch, checked against the keys it asked for), never where a missing row would read as
 * data (a holding no longer held, a day with no price).
 */
export function xmlJsonListOfReadable<T extends z.ZodType>(item: T) {
  return z.preprocess(
    value => toXmlList(value).filter(row => item.safeParse(row).success),
    z.array(item),
  );
}

/**
 * Whether a string starts with a `YYYY-MM-DD` that is a real calendar day (no `2024-13-45`), in
 * any year. `Date.UTC` reads years 0–99 as 1900–1999, so the year is set with `setUTCFullYear`,
 * which takes it as given (`0001-01-01` is a calendar day). Whether the year is plausible is
 * `isInDateWindow`'s question.
 */
export function isCalendarDay(value: string): boolean {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number) as [number, number, number];
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** The years a mytrade date may fall in. */
export const MYTRADE_YEARS = { first: 1900, last: 2999 } as const;

/**
 * Whether a string's `YYYY` year is in `MYTRADE_YEARS`. 1900 is well before any exchange history
 * read here. The server's `TimelessDate` refuses some dates after 2999 (the 29th to the 31st of a
 * month), so an absurd date is refused here, as one row, rather than failing the whole price
 * upload on the server.
 */
export function isInDateWindow(value: string): boolean {
  const year = Number(value.slice(0, 4));
  return year >= MYTRADE_YEARS.first && year <= MYTRADE_YEARS.last;
}

/**
 * The bank's "no date": .NET's `DateTime.MinValue`, `0001-01-01T00:00:00.0000000`, which mytrade
 * sends in a date field that has no value (seen on a latest price, Dec 2026, with no offset). It
 * counts with or without the midnight time, a zero fraction and an offset; anything else is a
 * malformed date and is still reported and refused.
 *
 * It is read as "no date" only in the market table's `LastKnownRateDate`. Every date schema here
 * refuses it, with its own message, so in any other field it is reported and unreadable.
 */
export function isMytradeNoDate(value: unknown): boolean {
  return (
    typeof value === 'string' && /^0001-01-01(T00:00:00(\.0+)?(Z|[+-]\d{2}:\d{2})?)?$/.test(value)
  );
}

/**
 * A string that matches `pattern` (else `formError`), is not the bank's "no date"
 * (`isMytradeNoDate`), and starts with a real calendar day in `MYTRADE_YEARS`. Each check stops
 * at the first that fails, so a value gets one message.
 */
function datedString(pattern: RegExp, formError: (input: string) => string) {
  return z
    .string()
    .regex(pattern, { error: issue => formError(String(issue.input)), abort: true })
    .refine(value => !isMytradeNoDate(value), {
      error: issue => `${String(issue.input)} is the bank's "no date", where a date is required`,
      abort: true,
    })
    .refine(isCalendarDay, {
      error: issue => `${String(issue.input).slice(0, 10)} is not a calendar date`,
      abort: true,
    })
    .refine(isInDateWindow, {
      error: issue =>
        `${String(issue.input).slice(0, 10)} is outside the years ${MYTRADE_YEARS.first}-${MYTRADE_YEARS.last}`,
    });
}

/**
 * A .NET round-trip timestamp with an offset, as mytrade sends them, e.g.
 * `2024-01-15T00:00:00.0000000+02:00` or `2024-01-15T10:30:00+02:00`, on a real calendar day: the
 * strict tier's form.
 */
export const mytradeTimestamp = datedString(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?[+-]\d{2}:\d{2}$/,
  input => `expected a timestamp like 2024-01-15T00:00:00+02:00, got ${input}`,
);

/**
 * A mytrade timestamp as the core tier checks it: only that it starts with a real calendar day
 * (`2024-01-15`), the one part callers use. The full form is `mytradeTimestamp`, in the strict
 * tier, so a change in the time or the offset is reported without costing the data. For a price
 * date, which must be read as a trading day, use `mytradeTradingDay`.
 */
export const mytradeDate = datedString(
  /^\d{4}-\d{2}-\d{2}/,
  input => `expected a date like 2024-01-15 at the start, got ${input}`,
);

/**
 * A trading day, as the core tier reads a price's date: the exchange's own calendar day. The bank
 * sends the exchange's local midnight, `T00:00:00` or `T00:00:01` (any fraction) with the
 * exchange's offset (`Z` for a UTC+0 exchange), so the date part is that day; a date alone is
 * accepted too. No time zone is converted: the date part is the exchange's own date, and
 * converting it would move foreign exchanges' days. Any other time (a midnight converted to UTC,
 * `2026-01-04T22:00:00Z` for the 5th, say) makes the day ambiguous, so it is unreadable rather
 * than read as the wrong day.
 */
export const mytradeTradingDay = datedString(
  /^\d{4}-\d{2}-\d{2}(T00:00:0[01](\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/,
  input => `price dates are not at the exchange's midnight; the day cannot be read (got ${input})`,
);
