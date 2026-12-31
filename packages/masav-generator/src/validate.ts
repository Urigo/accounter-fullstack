import { normalizeText, unencodableCharacters } from './text.js';
import type { MasavCreditFileInput, MasavIssue, MasavPayment } from './types.js';

/** Field widths of the spec (section 3). */
export const WIDTHS = {
  institutionCode: 8,
  senderCode: 5,
  institutionName: 30,
  serialNumber: 3,
  bankCode: 2,
  branchCode: 3,
  accountNumber: 9,
  beneficiaryId: 9,
  beneficiaryName: 16,
  amount: 13,
  reference: 20,
  total: 15,
  paymentCount: 7,
} as const;

const MAX_AMOUNT_AGOROT = 10 ** WIDTHS.amount - 1;
const MAX_PAYMENT_COUNT = 10 ** WIDTHS.paymentCount - 1;

/** A payment with every field checked and brought to its width, ready to be written. */
export interface NormalizedPayment {
  /** Index in the input, for messages. */
  index: number;
  /** Normalized, cut to 16 characters, logical order. */
  name: string;
  beneficiaryId: string;
  bankCode: string;
  branchCode: string;
  accountNumber: string;
  amountAgorot: number;
  reference: string;
  /** `YYMMYYMM`, or eight zeros. */
  period: string;
}

export interface NormalizedInput {
  institutionCode: string;
  senderCode: string;
  /** Normalized, logical order. */
  institutionName: string;
  /** `YYMMDD` */
  paymentDate: string;
  /** `YYMMDD` */
  creationDate: string;
  serialNumber: string;
  payments: NormalizedPayment[];
  totalAgorot: number;
  warnings: MasavIssue[];
}

/**
 * Israeli ID check digit (also used by company numbers): digits weighted 1,2,1,2,…, two-digit
 * products summed as their digits, total divisible by 10.
 */
export function isValidIsraeliId(id: string): boolean {
  if (!/^\d{1,9}$/.test(id)) {
    return false;
  }
  const padded = id.padStart(9, '0');
  if (/^0+$/.test(padded)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let product = Number(padded[i]) * (i % 2 === 0 ? 1 : 2);
    if (product > 9) {
      product -= 9;
    }
    sum += product;
  }
  return sum % 10 === 0;
}

class IssueCollector {
  readonly issues: MasavIssue[] = [];

  add(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /** Digits only, 1..maxLength of them (exactly maxLength when `exact`), returned zero-padded. */
  digits(
    value: unknown,
    path: string,
    maxLength: number,
    { exact = false, allowZero = false } = {},
  ): string {
    if (typeof value !== 'string') {
      this.add(path, `must be a string of digits, got ${typeof value}`);
      return '0'.repeat(maxLength);
    }
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      this.add(path, `must contain digits only, got "${value}"`);
    } else if (exact && trimmed.length !== maxLength) {
      this.add(path, `must be exactly ${maxLength} digits, got ${trimmed.length}`);
    } else if (trimmed.length > maxLength) {
      this.add(path, `must be at most ${maxLength} digits, got ${trimmed.length}`);
    } else if (!allowZero && /^0+$/.test(trimmed)) {
      this.add(path, 'must not be zero');
    }
    return trimmed.padStart(maxLength, '0').slice(-maxLength);
  }

  text(value: unknown, path: string): string {
    if (typeof value !== 'string') {
      this.add(path, `must be a string, got ${typeof value}`);
      return '';
    }
    const normalized = normalizeText(value);
    if (normalized.length === 0) {
      this.add(path, 'must not be empty');
    }
    const bad = unencodableCharacters(normalized);
    if (bad.length > 0) {
      this.add(
        path,
        `holds characters the file cannot encode (Hebrew letters and printable ASCII only): ${bad
          .map(char => JSON.stringify(char))
          .join(', ')}`,
      );
    }
    return normalized;
  }

  /** `YYYY-MM-DD` → `YYMMDD` */
  date(value: unknown, path: string): string {
    const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
    if (!match) {
      this.add(path, `must be a date as YYYY-MM-DD, got ${JSON.stringify(value)}`);
      return '000000';
    }
    const [, year, month, day] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (
      date.getUTCFullYear() !== Number(year) ||
      date.getUTCMonth() !== Number(month) - 1 ||
      date.getUTCDate() !== Number(day)
    ) {
      this.add(path, `is not a calendar date: ${value}`);
    } else if (!year!.startsWith('20')) {
      this.add(path, 'must be in the years 2000–2099 (the file writes two-digit years)');
    }
    return `${year!.slice(2)}${month}${day}`;
  }

  /** `YYYY-MM` → `YYMM` */
  yearMonth(value: unknown, path: string): string {
    const match = typeof value === 'string' ? /^(20\d{2})-(\d{2})$/.exec(value) : null;
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) {
      this.add(path, `must be a month as YYYY-MM in 2000–2099, got ${JSON.stringify(value)}`);
      return '0000';
    }
    return `${match[1]!.slice(2)}${match[2]}`;
  }
}

function normalizePayment(
  payment: MasavPayment,
  index: number,
  issues: IssueCollector,
): NormalizedPayment {
  const at = (field: string) => `payments[${index}].${field}`;

  const name = issues.text(payment.beneficiaryName, at('beneficiaryName'));

  const beneficiaryId = issues.digits(payment.beneficiaryId, at('beneficiaryId'), 9);
  if (
    typeof payment.beneficiaryId === 'string' &&
    /^\d{1,9}$/.test(payment.beneficiaryId.trim()) &&
    !/^0+$/.test(payment.beneficiaryId.trim()) &&
    !isValidIsraeliId(payment.beneficiaryId.trim())
  ) {
    issues.add(at('beneficiaryId'), 'fails the Israeli ID check digit');
  }

  const amount = payment.amountAgorot;
  let amountValid = false;
  if (typeof amount !== 'number' || !Number.isInteger(amount)) {
    issues.add(at('amountAgorot'), `must be an integer number of agorot, got ${String(amount)}`);
  } else if (amount <= 0) {
    issues.add(at('amountAgorot'), 'must be greater than zero');
  } else if (amount > MAX_AMOUNT_AGOROT) {
    issues.add(at('amountAgorot'), `must be at most ${MAX_AMOUNT_AGOROT} agorot (13 digits)`);
  } else {
    amountValid = true;
  }

  const reference =
    payment.reference === undefined || payment.reference === ''
      ? '0'.repeat(WIDTHS.reference)
      : issues.digits(payment.reference, at('reference'), WIDTHS.reference, { allowZero: true });

  let period = '00000000';
  const hasFrom = payment.periodFrom !== undefined;
  const hasTo = payment.periodTo !== undefined;
  if (hasFrom !== hasTo) {
    issues.add(
      hasFrom ? at('periodTo') : at('periodFrom'),
      'give periodFrom and periodTo together',
    );
  } else if (hasFrom && hasTo) {
    const from = issues.yearMonth(payment.periodFrom, at('periodFrom'));
    const to = issues.yearMonth(payment.periodTo, at('periodTo'));
    if (from > to) {
      issues.add(at('periodTo'), 'must not be before periodFrom');
    }
    period = `${from}${to}`;
  }

  return {
    index,
    name: name.slice(0, WIDTHS.beneficiaryName),
    beneficiaryId,
    bankCode: issues.digits(payment.bankCode, at('bankCode'), WIDTHS.bankCode),
    branchCode: issues.digits(payment.branchCode, at('branchCode'), WIDTHS.branchCode, {
      allowZero: true,
    }),
    accountNumber: issues.digits(payment.accountNumber, at('accountNumber'), WIDTHS.accountNumber),
    // An invalid amount counts as zero, so the total check reports only a real overflow.
    amountAgorot: amountValid ? amount : 0,
    reference,
    period,
  };
}

/** Sort order of the movement records (spec 2.2): bank, branch, account, account type, reference. */
function comparePayments(a: NormalizedPayment, b: NormalizedPayment): number {
  const keyA = a.bankCode + a.branchCode + a.accountNumber + a.reference;
  const keyB = b.bankCode + b.branchCode + b.accountNumber + b.reference;
  return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
}

/**
 * Checks the whole input and brings every field to its width. Throws nothing: returns the issues,
 * so the caller can report all of them at once.
 */
export function normalizeInput(input: MasavCreditFileInput): {
  normalized: NormalizedInput;
  issues: MasavIssue[];
} {
  const issues = new IssueCollector();
  const institution = input.institution ?? ({} as MasavCreditFileInput['institution']);

  const institutionCode = issues.digits(
    institution.institutionCode,
    'institution.institutionCode',
    WIDTHS.institutionCode,
    { exact: true },
  );
  const senderCode = issues.digits(
    institution.senderCode,
    'institution.senderCode',
    WIDTHS.senderCode,
    {
      exact: true,
    },
  );
  const institutionName = issues.text(institution.name, 'institution.name');
  if (institutionName.length > WIDTHS.institutionName) {
    issues.add(
      'institution.name',
      `must be at most ${WIDTHS.institutionName} characters, got ${institutionName.length}`,
    );
  }

  const paymentDate = issues.date(input.paymentDate, 'paymentDate');
  const creationDate = issues.date(input.creationDate, 'creationDate');
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  if (
    typeof input.paymentDate === 'string' &&
    typeof input.creationDate === 'string' &&
    isoDate.test(input.paymentDate) &&
    isoDate.test(input.creationDate) &&
    input.creationDate > input.paymentDate
  ) {
    issues.add('creationDate', 'must not be after paymentDate');
  }

  const serial = input.serialNumber ?? 1;
  if (!Number.isInteger(serial) || serial < 1 || serial > 999) {
    issues.add('serialNumber', `must be an integer from 1 to 999, got ${String(serial)}`);
  }

  const payments: NormalizedPayment[] = [];
  if (!Array.isArray(input.payments) || input.payments.length === 0) {
    issues.add('payments', 'must hold at least one payment');
  } else if (input.payments.length > MAX_PAYMENT_COUNT) {
    issues.add('payments', `must hold at most ${MAX_PAYMENT_COUNT} payments`);
  } else {
    for (const [index, payment] of input.payments.entries())
      payments.push(normalizePayment(payment, index, issues));
  }

  const totalAgorot = payments.reduce((sum, payment) => sum + payment.amountAgorot, 0);
  if (!Number.isSafeInteger(totalAgorot) || totalAgorot > 10 ** WIDTHS.total - 1) {
    issues.add('payments', 'total amount is too large for the total record');
  }

  const warnings: MasavIssue[] = [];
  const firstByAccount = new Map<string, number>();
  for (const payment of payments) {
    const account = `${payment.bankCode}-${payment.branchCode}-${payment.accountNumber}`;
    const first = firstByAccount.get(account);
    if (first === undefined) {
      firstByAccount.set(account, payment.index);
    } else {
      warnings.push({
        path: `payments[${payment.index}]`,
        message: `pays the same account as payments[${first}]`,
      });
    }
  }

  return {
    normalized: {
      institutionCode,
      senderCode,
      institutionName,
      paymentDate,
      creationDate,
      serialNumber: String(serial).padStart(WIDTHS.serialNumber, '0').slice(-WIDTHS.serialNumber),
      payments: payments.sort(comparePayments),
      totalAgorot,
      warnings,
    },
    issues: issues.issues,
  };
}
