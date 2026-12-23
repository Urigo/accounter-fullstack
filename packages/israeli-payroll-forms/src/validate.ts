import { PayrollFormValidationError, type PayrollFormIssue } from './errors.js';

/**
 * Israeli ID check digit (also used by company numbers and deduction files): digits weighted
 * 1,2,1,2,… from the left of the 9-digit, zero-padded number, two-digit products summed as their
 * digits, total divisible by 10.
 */
export function isValidIsraeliId(id: string): boolean {
  if (!/^\d{1,9}$/.test(id)) return false;
  const padded = id.padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let product = Number(padded[i]) * ((i % 2) + 1);
    if (product > 9) product -= 9;
    sum += product;
  }
  return sum % 10 === 0;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH = /^(\d{4})-(\d{2})$/;

export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function isYearMonth(value: string): boolean {
  const match = YEAR_MONTH.exec(value);
  return !!match && Number(match[2]) >= 1 && Number(match[2]) <= 12;
}

/** Collects every problem in an input, then throws them together. */
export class Validator {
  readonly issues: PayrollFormIssue[] = [];
  private readonly form: string;

  constructor(form: string) {
    this.form = form;
  }

  add(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /** Throws `PayrollFormValidationError` if anything was added. */
  done(): void {
    if (this.issues.length > 0) throw new PayrollFormValidationError(this.form, this.issues);
  }

  object<T>(value: T | undefined | null, path: string): value is T {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      this.add(path, 'is required');
      return false;
    }
    return true;
  }

  text(
    value: unknown,
    path: string,
    { required = true, max }: { required?: boolean; max?: number } = {},
  ): void {
    if (value === undefined || value === null || value === '') {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'string') {
      this.add(path, 'must be a string');
      return;
    }
    if (required && value.trim() === '') this.add(path, 'is required');
    if (max !== undefined && value.length > max)
      this.add(path, `must be at most ${max} characters`);
  }

  israeliId(value: unknown, path: string, { required = true }: { required?: boolean } = {}): void {
    if (value === undefined || value === null || value === '') {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) {
      this.add(path, 'must be 1-9 digits');
    } else if (!isValidIsraeliId(value)) {
      this.add(path, `${value} fails the Israeli ID check digit`);
    }
  }

  /** Deduction file number (תיק ניכויים): 9 digits starting with 9. */
  deductionFile(
    value: unknown,
    path: string,
    { required = true }: { required?: boolean } = {},
  ): void {
    if (value === undefined || value === null || value === '') {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'string' || !/^9\d{8}$/.test(value)) {
      this.add(path, 'must be a 9-digit deduction file number starting with 9');
    }
  }

  digits(
    value: unknown,
    path: string,
    length: { min: number; max: number },
    { required = true } = {},
  ): void {
    if (value === undefined || value === null || value === '') {
      if (required) this.add(path, 'is required');
      return;
    }
    const pattern = new RegExp(`^\\d{${length.min},${length.max}}$`);
    if (typeof value !== 'string' || !pattern.test(value)) {
      this.add(
        path,
        length.min === length.max
          ? `must be exactly ${length.min} digits`
          : `must be ${length.min}-${length.max} digits`,
      );
    }
  }

  date(value: unknown, path: string, { required = true }: { required?: boolean } = {}): void {
    if (value === undefined || value === null || value === '') {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'string' || !isIsoDate(value))
      this.add(path, 'must be a real date, YYYY-MM-DD');
  }

  yearMonth(value: unknown, path: string, { required = true }: { required?: boolean } = {}): void {
    if (value === undefined || value === null || value === '') {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'string' || !isYearMonth(value)) this.add(path, 'must be YYYY-MM');
  }

  year(value: unknown, path: string): void {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 2000 || value > 2099) {
      this.add(path, 'must be a year between 2000 and 2099');
    }
  }

  amount(
    value: unknown,
    path: string,
    {
      required = false,
      allowNegative = false,
    }: { required?: boolean; allowNegative?: boolean } = {},
  ): void {
    if (value === undefined || value === null) {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      this.add(path, 'must be a finite number');
    } else if (!allowNegative && value < 0) {
      this.add(path, 'must not be negative');
    }
  }

  integer(
    value: unknown,
    path: string,
    {
      required = true,
      min = 0,
      max = Number.MAX_SAFE_INTEGER,
    }: { required?: boolean; min?: number; max?: number } = {},
  ): void {
    if (value === undefined || value === null) {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      this.add(path, `must be a whole number from ${min} to ${max}`);
    }
  }

  percent(value: unknown, path: string, { required = false } = {}): void {
    if (value === undefined || value === null) {
      if (required) this.add(path, 'is required');
      return;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
      this.add(path, 'must be a percentage from 0 to 100');
    }
  }

  oneOf<T>(value: unknown, path: string, allowed: readonly T[], { required = true } = {}): void {
    if (value === undefined || value === null) {
      if (required) this.add(path, 'is required');
      return;
    }
    if (!allowed.includes(value as T)) {
      this.add(path, `must be one of ${allowed.map(item => JSON.stringify(item)).join(', ')}`);
    }
  }

  /** `actual` must equal `expected` to the agora. */
  sum(actual: number | undefined, expected: number, path: string, what: string): void {
    if (typeof actual !== 'number' || !Number.isFinite(actual)) return;
    if (Math.abs(actual - expected) > 0.005) {
      this.add(path, `is ${actual.toFixed(2)} but ${what} add up to ${expected.toFixed(2)}`);
    }
  }
}
