import type { ShareholderInput } from '../../../../gql/schema-types.js';
import { t } from '../../../../i18n/index.js';

/** A shareholder as the report query returns it. */
export type ShareholderData = {
  id: string;
  idNumber: string;
  fullName: string;
  isControllingShareholder: boolean;
  dividendRightsPercent?: number | null;
  votingRightsPercent?: number | null;
  otherRightsPercent?: number | null;
  isMaterialShareholder?: boolean | null;
  salaryMonths1To9?: number | null;
  salaryMonths10To12?: number | null;
  /** The gross salary payroll paid the shareholder as a worker, which a blank salary stands for. */
  payrollSalaryMonths1To9?: number | null;
  payrollSalaryMonths10To12?: number | null;
  otherPayments?: number | null;
  businessId?: string | null;
};

/** The salary fields the report fills from payroll while they are blank. */
export const SALARY_FIELDS = ['salaryMonths1To9', 'salaryMonths10To12'] as const;
export type SalaryField = (typeof SALARY_FIELDS)[number];

/** The payroll salaries of one shareholder, by the salary field each one fills. */
export type PayrollSalaries = Partial<Record<SalaryField, number>>;

/**
 * What the server matches a shareholder's worker by: the ID number as it is stored (zero-padded to
 * 9 digits) and the linked business. A row that changes either one is, for payroll, another
 * shareholder until it is saved.
 */
function payrollKey(row: { idNumber: string; businessId?: string | null }): string {
  return `${row.idNumber.trim().padStart(9, '0')}|${row.businessId ?? ''}`;
}

/**
 * The payroll salaries of each editor row, by the row's position: those the server gave the saved
 * shareholder with the row's ID number and linked business, `undefined` when it gave none. Row IDs
 * cannot be used, as a save gives every row a new one.
 *
 * Saved shareholders that share both (two rows on a placeholder ID, say) are handed out in order,
 * one each: the server gives a worker's salary to one of them only, and the other must not show it.
 * A row whose ID number or business link was edited matches nothing until it is saved, so no stale
 * figure is shown for it.
 */
export function payrollSalariesOfRows(
  rows: ReadonlyArray<Pick<ShareholderRow, 'idNumber' | 'businessId'>>,
  shareholders: readonly ShareholderData[],
): Array<PayrollSalaries | undefined> {
  const byKey = new Map<string, Array<PayrollSalaries | undefined>>();
  for (const shareholder of shareholders) {
    const salaries: PayrollSalaries = {};
    if (shareholder.payrollSalaryMonths1To9 != null) {
      salaries.salaryMonths1To9 = shareholder.payrollSalaryMonths1To9;
    }
    if (shareholder.payrollSalaryMonths10To12 != null) {
      salaries.salaryMonths10To12 = shareholder.payrollSalaryMonths10To12;
    }
    const key = payrollKey(shareholder);
    const sameKey = byKey.get(key) ?? [];
    sameKey.push(Object.keys(salaries).length > 0 ? salaries : undefined);
    byKey.set(key, sameKey);
  }
  const taken = new Map<string, number>();
  return rows.map(row => {
    const key = payrollKey(row);
    const position = taken.get(key) ?? 0;
    taken.set(key, position + 1);
    return byKey.get(key)?.[position];
  });
}

/** The numeric fields of a shareholder, edited as text so a half-typed number survives. */
export const PERCENT_FIELDS = [
  'dividendRightsPercent',
  'votingRightsPercent',
  'otherRightsPercent',
] as const;
export const AMOUNT_FIELDS = ['salaryMonths1To9', 'salaryMonths10To12', 'otherPayments'] as const;

type PercentField = (typeof PERCENT_FIELDS)[number];
type AmountField = (typeof AMOUNT_FIELDS)[number];
export type NumericField = PercentField | AmountField;

/** One editable row of the shareholders table. `key` is local: React's key, never sent. */
export type ShareholderRow = {
  key: string;
  idNumber: string;
  fullName: string;
  isControllingShareholder: boolean;
  /** `null` while never set, so an untouched row saves it as it was. */
  isMaterialShareholder: boolean | null;
  /** Not editable here unless a business is picked; kept so a save does not unlink it. */
  businessId: string | null;
} & Record<NumericField, string>;

export type ShareholderRowField = Exclude<keyof ShareholderRow, 'key'>;

/** Format problems of one row, by field. */
export type ShareholderRowErrors = Partial<Record<ShareholderRowField, string>>;

/** The most shareholders form 1214 (and the server) takes. */
export const MAX_SHAREHOLDERS = 99;

const ID_NUMBER_PATTERN = /^\d{1,9}$/;
const UNSIGNED_DECIMAL_PATTERN = /^(\d+\.?\d*|\.\d+)$/;
const SIGNED_DECIMAL_PATTERN = /^-?(\d+\.?\d*|\.\d+)$/;
const MAX_PERCENT_DECIMALS = 4;
const MAX_FULL_NAME_LENGTH = 200;

function numberToText(value: number | null | undefined): string {
  return value == null ? '' : String(value);
}

/** The text of a numeric cell as the number to send: blank is `null`. */
export function parseNumericText(text: string): number | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : Number(trimmed);
}

export function shareholderToRow(shareholder: ShareholderData): ShareholderRow {
  return {
    key: shareholder.id,
    idNumber: shareholder.idNumber,
    fullName: shareholder.fullName,
    isControllingShareholder: shareholder.isControllingShareholder,
    isMaterialShareholder: shareholder.isMaterialShareholder ?? null,
    businessId: shareholder.businessId ?? null,
    dividendRightsPercent: numberToText(shareholder.dividendRightsPercent),
    votingRightsPercent: numberToText(shareholder.votingRightsPercent),
    otherRightsPercent: numberToText(shareholder.otherRightsPercent),
    salaryMonths1To9: numberToText(shareholder.salaryMonths1To9),
    salaryMonths10To12: numberToText(shareholder.salaryMonths10To12),
    otherPayments: numberToText(shareholder.otherPayments),
  };
}

export function emptyShareholderRow(key: string): ShareholderRow {
  return {
    key,
    idNumber: '',
    fullName: '',
    isControllingShareholder: false,
    isMaterialShareholder: null,
    businessId: null,
    dividendRightsPercent: '',
    votingRightsPercent: '',
    otherRightsPercent: '',
    salaryMonths1To9: '',
    salaryMonths10To12: '',
    otherPayments: '',
  };
}

/** The row as `setShareholders` takes it. Assumes {@link validateShareholderRow} found nothing. */
export function rowToShareholderInput(row: ShareholderRow): ShareholderInput {
  return {
    idNumber: row.idNumber.trim(),
    fullName: row.fullName.trim(),
    isControllingShareholder: row.isControllingShareholder,
    isMaterialShareholder: row.isMaterialShareholder,
    businessId: row.businessId,
    dividendRightsPercent: parseNumericText(row.dividendRightsPercent),
    votingRightsPercent: parseNumericText(row.votingRightsPercent),
    otherRightsPercent: parseNumericText(row.otherRightsPercent),
    salaryMonths1To9: parseNumericText(row.salaryMonths1To9),
    salaryMonths10To12: parseNumericText(row.salaryMonths10To12),
    otherPayments: parseNumericText(row.otherPayments),
  };
}

/**
 * Whether two lists hold the same shareholders in the same order (local keys aside). An unset
 * material flag equals `false`: the generator writes both as 0, so checking and unchecking the box
 * changes nothing.
 */
export function sameShareholderRows(a: ShareholderRow[], b: ShareholderRow[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((row, index) => {
    const other = b[index];
    return (Object.keys(row) as Array<keyof ShareholderRow>).every(field => {
      if (field === 'key') {
        return true;
      }
      if (field === 'isMaterialShareholder') {
        return (row[field] ?? false) === (other[field] ?? false);
      }
      return row[field] === other[field];
    });
  });
}

/**
 * The sum of the rows' dividend rights, in percent. Cells that are blank or not a number count as
 * zero; the sum is rounded to the 4 decimals a percent may have, so float noise never shows.
 */
export function dividendRightsTotal(rows: ShareholderRow[]): number {
  const total = rows.reduce((sum, row) => {
    const value = parseNumericText(row.dividendRightsPercent);
    return value === null || Number.isNaN(value) ? sum : sum + value;
  }, 0);
  return Math.round(total * 10 ** MAX_PERCENT_DECIMALS) / 10 ** MAX_PERCENT_DECIMALS;
}

/** Whether the dividend rights add up to 100%, as the generator expects. */
export function isDividendTotalComplete(total: number): boolean {
  return Math.abs(total - 100) < 1e-9;
}

const NUMBER_FORMAT_MESSAGE = t('Use digits and a dot, e.g. 12.5');

/** Whether `text` (trimmed, not blank) is a plain decimal number: `12`, `12.5`, `.5`, `5.`. */
function isDecimalText(text: string, allowNegative: boolean): boolean {
  const pattern = allowNegative ? SIGNED_DECIMAL_PATTERN : UNSIGNED_DECIMAL_PATTERN;
  return pattern.test(text) && Number.isFinite(Number(text));
}

/** The server's precision check: the value survives rounding to 4 decimals (`12.50000` does). */
function hasAtMostPercentDecimals(value: number): boolean {
  return Number(value.toFixed(MAX_PERCENT_DECIMALS)) === value;
}

/**
 * Format checks only, mirroring the server's input checks, so an obvious typo is caught before the
 * round trip. Duplicate IDs need the whole list: see {@link validateShareholderRows}. The 100%
 * dividend total is left to the generator.
 */
export function validateShareholderRow(row: ShareholderRow): ShareholderRowErrors {
  const errors: ShareholderRowErrors = {};

  const idNumber = row.idNumber.trim();
  if (!ID_NUMBER_PATTERN.test(idNumber)) {
    errors.idNumber = t('ID number must be 1-9 digits');
  }

  const fullName = row.fullName.trim();
  if (fullName === '') {
    errors.fullName = t('Full name is required');
  } else if (fullName.length > MAX_FULL_NAME_LENGTH) {
    errors.fullName = t('Full name must be at most {max} characters', {
      max: MAX_FULL_NAME_LENGTH,
    });
  }

  for (const field of PERCENT_FIELDS) {
    const text = row[field].trim();
    if (text === '') {
      continue;
    }
    if (!isDecimalText(text, false)) {
      errors[field] = NUMBER_FORMAT_MESSAGE;
    } else if (Number(text) > 100) {
      errors[field] = t('Must be at most 100');
    } else if (!hasAtMostPercentDecimals(Number(text))) {
      errors[field] = t('At most {max} decimals', { max: MAX_PERCENT_DECIMALS });
    }
  }

  // Amounts may be negative (a correction): the server and the generator take signed amounts
  for (const field of AMOUNT_FIELDS) {
    const text = row[field].trim();
    if (text !== '' && !isDecimalText(text, true)) {
      errors[field] = t('Must be a number. Use digits and a dot, e.g. 12.5');
    }
  }

  return errors;
}

/** IDs that may repeat: 999999964 (not registered in Israel) and 999999998 (public holding). */
const PLACEHOLDER_ID_NUMBERS = new Set(['999999964', '999999998']);

/**
 * Rows whose ID repeats an earlier row's, as the server stores it (zero-padded to 9 digits), so
 * `12345` and `000012345` are the same ID. Maps each such row's index to the index of the first
 * row with that ID. Placeholder IDs and malformed IDs are skipped.
 */
export function findDuplicateIdNumbers(rows: ShareholderRow[]): Map<number, number> {
  const firstIndexById = new Map<string, number>();
  const duplicates = new Map<number, number>();
  for (const [index, row] of rows.entries()) {
    const idNumber = row.idNumber.trim();
    if (!ID_NUMBER_PATTERN.test(idNumber)) {
      continue;
    }
    const normalized = idNumber.padStart(9, '0');
    if (PLACEHOLDER_ID_NUMBERS.has(normalized)) {
      continue;
    }
    const first = firstIndexById.get(normalized);
    if (first === undefined) {
      firstIndexById.set(normalized, index);
    } else {
      duplicates.set(index, first);
    }
  }
  return duplicates;
}

/** Every row's problems: its format, and an ID that repeats an earlier row's (1-based in text). */
export function validateShareholderRows(rows: ShareholderRow[]): ShareholderRowErrors[] {
  const duplicates = findDuplicateIdNumbers(rows);
  return rows.map((row, index) => {
    const errors = validateShareholderRow(row);
    const first = duplicates.get(index);
    if (first !== undefined && !errors.idNumber) {
      errors.idNumber = t('Same ID as row {row}', { row: first + 1 });
    }
    return errors;
  });
}

/** Whether any row has a format problem. */
export function hasShareholderRowErrors(errors: ShareholderRowErrors[]): boolean {
  return errors.some(rowErrors => Object.keys(rowErrors).length > 0);
}

/** The rows with the one at `index` moved by `offset`; unchanged when that leaves the list. */
export function moveShareholderRow(
  rows: ShareholderRow[],
  index: number,
  offset: number,
): ShareholderRow[] {
  const target = index + offset;
  if (index < 0 || index >= rows.length || target < 0 || target >= rows.length) {
    return rows;
  }
  const next = [...rows];
  const [row] = next.splice(index, 1);
  next.splice(target, 0, row);
  return next;
}
