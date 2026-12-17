/**
 * What the NetSuite bank feed plug-in reads from Accounter: each bank account of the business, one
 * per currency (a NetSuite bank account has a single currency), and the account's transactions
 * within a date range. NetSuite imports them into its bank data for reconciliation (Match Bank Data).
 */
import type { TimelessDateString } from '../../../shared/types/index.js';

/** The most accounts one request may ask for; a NetSuite format profile links up to 500 */
export const MAX_BANK_FEED_REQUESTS = 500;
/** The longest date range one account request may cover. NetSuite's first import asks for 60 days */
export const MAX_BANK_FEED_RANGE_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Israeli bank codes and the names NetSuite shows to group accounts by institution */
const ISRAELI_BANK_NAMES: Record<number, string> = {
  4: 'Bank Yahav',
  9: 'Israel Postal Bank',
  10: 'Bank Leumi',
  11: 'Discount Bank',
  12: 'Bank Hapoalim',
  13: 'Union Bank',
  14: 'Otsar Ha-Hayal',
  17: 'Mercantile Discount Bank',
  20: 'Mizrahi-Tefahot',
  31: 'First International Bank',
  46: 'Bank Massad',
  52: 'Poalei Agudat Israel',
  54: 'Bank of Jerusalem',
};

export type BankFeedAccountRow = {
  financial_account_id: string;
  account_number: string;
  account_name: string | null;
  bank_number: number | null;
  branch_number: number | null;
  currency: string;
  last_imported_at: Date;
};

export type BankFeedAccount = {
  /** The account mapping key */
  id: string;
  /** The key NetSuite links the account by, e.g. 410915-ILS */
  accountMappingKey: string;
  displayName: string;
  /** NetSuite's account type; only bank accounts are offered */
  accountType: 'BANK';
  currency: string;
  /** The institution NetSuite groups the account under */
  groupName: string;
  /** When the account's newest transaction reached Accounter, as NetSuite's local date-time */
  lastUpdated: string;
  financialAccountId: string;
};

export type BankFeedTransactionRow = {
  id: string;
  event_date: TimelessDateString;
  amount: string;
  is_fee: boolean;
  source_description: string | null;
  source_reference: string | null;
  counterparty_name: string | null;
};

/** NetSuite's bank data types the plug-in maps these codes to */
export type BankFeedTransactionTypeCode = 'CREDIT' | 'DEBIT' | 'FEE';

export type BankFeedTransaction = {
  /** The Accounter transaction id; NetSuite detects duplicates by it */
  id: string;
  date: TimelessDateString;
  /** Positive for money in, negative for money out */
  amount: number;
  transactionTypeCode: BankFeedTransactionTypeCode;
  payee: string | null;
  memo: string | null;
  /** The bank's own reference number */
  reference: string | null;
};

/** The Luhn checksum card numbers carry */
export function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/**
 * NetSuite refuses an account mapping key that could be a card number: it drops everything but
 * digits and rejects 13 to 20 digits that pass the Luhn check.
 */
export function looksLikeCardNumber(key: string): boolean {
  const digits = key.replaceAll(/\D/g, '');
  return digits.length >= 13 && digits.length <= 20 && passesLuhn(digits);
}

/**
 * The key an account and currency are linked by in NetSuite. Accounter looks the key up again
 * among the business's accounts, so it only has to be stable and unique within the business.
 */
export function bankFeedAccountMappingKey(accountNumber: string, currency: string): string {
  const key = `${accountNumber}-${currency}`;
  if (!looksLikeCardNumber(key)) {
    return key;
  }
  // leading zeros keep the Luhn sum and push the digits past the 20 NetSuite checks
  const digitCount = key.replaceAll(/\D/g, '').length;
  return `${'0'.repeat(21 - digitCount)}${key}`;
}

/** A date-time as NetSuite reads it: local, without zone or fractions, e.g. 2026-12-17T08:30:00 */
export function toNetSuiteDateTime(date: Date): string {
  return date.toISOString().slice(0, 19);
}

export function bankName(bankNumber: number | null): string {
  if (bankNumber == null) {
    return 'Bank';
  }
  return ISRAELI_BANK_NAMES[bankNumber] ?? `Bank ${bankNumber}`;
}

export function toBankFeedAccount(row: BankFeedAccountRow): BankFeedAccount {
  const accountLabel = [row.branch_number, row.account_number].filter(Boolean).join('-');
  const name = row.account_name?.trim() || bankName(row.bank_number);
  const accountMappingKey = bankFeedAccountMappingKey(row.account_number, row.currency);
  return {
    id: accountMappingKey,
    accountMappingKey,
    displayName: `${name} ${accountLabel} ${row.currency}`,
    accountType: 'BANK',
    currency: row.currency,
    groupName: bankName(row.bank_number),
    lastUpdated: toNetSuiteDateTime(row.last_imported_at),
    financialAccountId: row.financial_account_id,
  };
}

export function toBankFeedTransaction(row: BankFeedTransactionRow): BankFeedTransaction {
  const amount = Number(row.amount);
  return {
    id: row.id,
    date: row.event_date,
    amount,
    transactionTypeCode: row.is_fee ? 'FEE' : amount >= 0 ? 'CREDIT' : 'DEBIT',
    payee: row.counterparty_name?.trim() || null,
    memo: row.source_description?.trim() || null,
    reference: row.source_reference?.trim() || null,
  };
}

/** Why a date range can't be served, or null when it can */
export function bankFeedRangeError(fromDate: string, toDate: string): string | null {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) {
    return 'Invalid date range';
  }
  if (from > to) {
    return 'The start date is after the end date';
  }
  if ((to - from) / DAY_MS + 1 > MAX_BANK_FEED_RANGE_DAYS) {
    return `The date range is longer than ${MAX_BANK_FEED_RANGE_DAYS} days`;
  }
  return null;
}
