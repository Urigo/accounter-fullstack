/** Display formatting shared by the PDFs. Amounts are in shekels. */

const MONEY = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const PLAIN = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** `1234.5` → `1,234.50`; `undefined` → `''`. */
export function money(value: number | undefined | null): string {
  if (value === undefined || value === null) return '';
  return MONEY.format(Math.abs(value) < 0.005 ? 0 : value);
}

/** Whole shekels: `1234.5` → `1,235`. */
export function wholeMoney(value: number | undefined | null): string {
  if (value === undefined || value === null) return '';
  return WHOLE.format(Math.round(value));
}

/** A plain number with up to two decimals: `2.25` → `2.25`, `3` → `3`. */
export function plainNumber(value: number | undefined | null): string {
  if (value === undefined || value === null) return '';
  return PLAIN.format(value);
}

export function percent(value: number | undefined | null): string {
  if (value === undefined || value === null) return '';
  return `${PLAIN.format(value)}%`;
}

/** `2026-03-05` → `05/03/2026`. */
export function date(value: string | undefined | null): string {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

/** `2026-03` → `03/2026`. */
export function yearMonth(value: string | undefined | null): string {
  if (!value) return '';
  const [year, month] = value.split('-');
  return `${month}/${year}`;
}

export const HEBREW_MONTHS = [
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
] as const;

/** `2026-03` → `מרץ 2026`. */
export function hebrewMonth(value: string): string {
  const [year, month] = value.split('-');
  return `${HEBREW_MONTHS[Number(month) - 1]} ${year}`;
}

export function yesNo(value: boolean | undefined | null): string {
  if (value === undefined || value === null) return '';
  return value ? 'כן' : 'לא';
}
