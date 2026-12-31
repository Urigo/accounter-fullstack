import type { TimelessDateString } from './dates.js';
import { formatStringifyAmount } from './numbers.js';

/** "USD5000,00" or "USD5000,": a currency and an amount with a decimal comma. */
const AMOUNT = /^([A-Z]{3})(\d+)(?:,(\d*))?$/;

/**
 * An amount of a SWIFT message as people write it: "USD5000," is "USD 5,000.00". Text of any other
 * shape is returned as the bank sent it.
 */
export function formatSwiftAmount(value: string): string {
  const match = AMOUNT.exec(value.trim());
  if (!match) return value;
  const [, currency, whole, fraction] = match;
  return `${currency} ${formatStringifyAmount(Number(`${whole}.${fraction || '0'}`))}`;
}

/**
 * Field 32A of a SWIFT message, "240115USD4980,00": the value date (yyyy-mm-dd) and the amount.
 * The date is null, and the amount the whole text, when the field has another shape.
 */
export function readSwiftValueDateAndAmount(value: string): {
  valueDate: TimelessDateString | null;
  amount: string;
} {
  const match = /^(\d{2})(\d{2})(\d{2})([A-Z]{3}.*)$/.exec(value.trim());
  if (!match) return { valueDate: null, amount: value };
  const [, year, month, day, amount] = match;
  return {
    valueDate: `20${year}-${month}-${day}` as TimelessDateString,
    amount: formatSwiftAmount(amount),
  };
}
