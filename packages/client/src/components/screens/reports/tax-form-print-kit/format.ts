import { formatStringifyAmount } from '../../../../helpers/index.js';

/** Whole shekels with thousands separators, no currency sign (the column header says ש״ח) */
export function formatFormAmount(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = formatStringifyAmount(Math.abs(rounded), 0);
  return rounded < 0 ? `−${formatted}` : formatted;
}

/** A share in percent with 2 decimals */
export function formatFormPercent(percent: number): string {
  return `${formatStringifyAmount(percent, 2)}%`;
}

/** `YYYY-MM-DD` as `D/M/YYYY`; anything else is returned as it came */
export function formatFormDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) {
    return date;
  }
  return `${day}/${month}/${year}`;
}

/** A tick box as the printed form shows it */
export function checkbox(checked: boolean | null | undefined): '☑' | '☐' {
  return checked ? '☑' : '☐';
}
