/**
 * What the NetSuite bank feed reads from Accounter: each bank account and card of the business, one
 * per currency (a NetSuite account has a single currency), and its transactions within a date
 * range. NetSuite imports them into its bank data for reconciliation (Match Bank Data).
 */
import {
  addDaysToTimelessDate,
  differenceInTimelessDays,
  instantToLocalDateTime,
  instantToTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { BankLineHint } from './bank-line-hints.helper.js';

/** The most accounts one request may ask for; a NetSuite format profile links up to 500 */
export const MAX_BANK_FEED_REQUESTS = 500;
/**
 * About how many transactions one answer holds. NetSuite can ask for everything since the day an
 * account was linked, and its scripts read about 10 MB into memory at most.
 */
export const MAX_BANK_FEED_TRANSACTIONS = 5000;
/** The longest date range of a file to upload */
export const MAX_BANK_FILE_DAYS = 366;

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

/** Who issues the cards of each scraper, which NetSuite groups them under */
const CARD_ISSUERS: Record<string, string> = {
  ISRACARD: 'Isracard',
  AMEX: 'American Express',
  CAL: 'Cal',
  MAX: 'Max',
  OTSAR_HAHAYAL_CREDIT_CARD: 'Otsar Ha-Hayal',
  LEUMI_CREDIT_CARD: 'Bank Leumi',
};

export type BankFeedAccountRow = {
  financial_account_id: string;
  account_type: string;
  account_number: string;
  account_name: string | null;
  bank_number: number | null;
  branch_number: number | null;
  currency: string;
  /** what the transactions were read from, e.g. ISRACARD */
  source_origin: string;
  first_imported_at: Date;
  last_imported_at: Date;
};

/** What a NetSuite account last read of an account of the business */
export type BankFeedRead = {
  netsuite_account_id: string;
  account_mapping_key: string;
  /** the last day it asked for */
  to_date: TimelessDateString;
  last_read_at: Date;
};

export type BankFeedAccount = {
  /** The account mapping key */
  id: string;
  /** The key NetSuite links the account by, e.g. 123456-ILS, or card-1234-ILS for a card */
  accountMappingKey: string;
  displayName: string;
  /** NetSuite's account type */
  accountType: 'BANK' | 'CREDIT_CARD';
  currency: string;
  /** The institution NetSuite groups the account under */
  groupName: string;
  /**
   * When the account's newest transaction reached Accounter, on the clock of the bank. NetSuite asks
   * for transactions up to that day, so in another zone those of today could be left out.
   */
  lastUpdated: string;
  /** When that was, exactly */
  lastImportedAt: Date;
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
  /** of the invoices the business issued for the money, where they are known */
  invoice_numbers: string[] | null;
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
  /** The bank's words, and the open order or bill in NetSuite that it seems to pay */
  memo: string | null;
  /** The bank's own reference number */
  reference: string | null;
  /** Who paid, for money that came in: NetSuite looks for their open invoices */
  customerName: string | null;
  /** The customer's internal id in NetSuite, when one of their open invoices or orders fits */
  customerId: string | null;
  invoiceNumbers: string[];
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
 * A key NetSuite takes. Leading zeros keep the Luhn sum of one it would refuse, and push its digits
 * past the 20 that NetSuite checks.
 */
export function bankFeedAccountMappingKey(...parts: readonly string[]): string {
  const key = parts.join('-');
  if (!looksLikeCardNumber(key)) {
    return key;
  }
  const digitCount = key.replaceAll(/\D/g, '').length;
  return `${'0'.repeat(21 - digitCount)}${key}`;
}

/** Of a card number, only the last four digits ever leave Accounter */
function lastFour(cardNumber: string): string {
  return cardNumber.replaceAll(/\D/g, '').slice(-4) || cardNumber.slice(-4);
}

export function bankName(bankNumber: number | null): string {
  if (bankNumber == null) {
    return 'Bank';
  }
  return ISRAELI_BANK_NAMES[bankNumber] ?? `Bank ${bankNumber}`;
}

const isCardRow = ({ account_type }: BankFeedAccountRow) => account_type === 'CREDIT_CARD';

const keyPartsOf = (row: BankFeedAccountRow) =>
  isCardRow(row)
    ? ['card', lastFour(row.account_number), row.currency]
    : [row.account_number, row.currency];

/**
 * The accounts as NetSuite links them, each by a key of its own that stays the same. Two cards can
 * end in the same four digits, and two banks can give the same account number. Then the account
 * whose lines came first keeps the plain key, since NetSuite may have linked it already, and the
 * others add the end of their own id to the key and to the name.
 */
export function toBankFeedAccounts(rows: readonly BankFeedAccountRow[]): BankFeedAccount[] {
  const plainKeyOwners = new Map<string, BankFeedAccountRow>();
  for (const row of rows.toSorted(
    (a, b) =>
      a.first_imported_at.getTime() - b.first_imported_at.getTime() ||
      a.financial_account_id.localeCompare(b.financial_account_id),
  )) {
    const key = bankFeedAccountMappingKey(...keyPartsOf(row));
    if (!plainKeyOwners.has(key)) {
      plainKeyOwners.set(key, row);
    }
  }
  return rows.map(row => {
    const hasPlainKey = plainKeyOwners.get(bankFeedAccountMappingKey(...keyPartsOf(row))) === row;
    return toBankFeedAccount(row, hasPlainKey ? null : row.financial_account_id.slice(-6));
  });
}

function toBankFeedAccount(row: BankFeedAccountRow, suffix: string | null): BankFeedAccount {
  const isCard = isCardRow(row);
  const institution = isCard
    ? (CARD_ISSUERS[row.source_origin] ?? 'Credit cards')
    : bankName(row.bank_number);
  const label = isCard
    ? lastFour(row.account_number)
    : [row.branch_number, row.account_number].filter(Boolean).join('-');
  const accountMappingKey = bankFeedAccountMappingKey(
    ...keyPartsOf(row),
    ...(suffix ? [suffix] : []),
  );
  const name = `${row.account_name?.trim() || institution} ${label} ${row.currency}`;
  return {
    id: accountMappingKey,
    accountMappingKey,
    displayName: suffix ? `${name} (${suffix})` : name,
    accountType: isCard ? 'CREDIT_CARD' : 'BANK',
    currency: row.currency,
    groupName: institution,
    lastUpdated: instantToLocalDateTime(row.last_imported_at),
    lastImportedAt: row.last_imported_at,
    financialAccountId: row.financial_account_id,
  };
}

/**
 * When to say that an account was updated, to a NetSuite account that read it before or did not. It
 * asks for transactions up to that day, and skips an account that was not updated since the last
 * time, even when that import failed. So every account was updated just now: NetSuite asks for it
 * every day, and the next import makes up for one that failed. What came later on a day that it asked
 * for already counts as the next day's, and as tomorrow's at most.
 */
export function lastUpdatedFor(
  { lastImportedAt }: Pick<BankFeedAccount, 'lastImportedAt'>,
  read: Pick<BankFeedRead, 'to_date' | 'last_read_at'> | undefined,
  now: Date,
): string {
  const thisMoment = instantToLocalDateTime(now);
  if (!read) {
    return thisMoment;
  }
  const tomorrow = addDaysToTimelessDate(instantToTimelessDate(now), 1);
  const told =
    lastImportedAt > read.last_read_at ? addDaysToTimelessDate(read.to_date, 1) : read.to_date;
  const startOfTold = `${told < tomorrow ? told : tomorrow}T00:00:00`;
  return startOfTold > thisMoment ? startOfTold : thisMoment;
}

/**
 * A transaction as NetSuite takes it. The hint is what it seems to pay there; what Accounter itself
 * knows of the invoices comes first. The words of a card line are the merchant's name, so they are
 * the payee until Accounter knows the business.
 */
export function toBankFeedTransaction(
  row: BankFeedTransactionRow,
  { hint, isCard = false }: { hint?: BankLineHint; isCard?: boolean } = {},
): BankFeedTransaction {
  const amount = Number(row.amount);
  const counterparty = row.counterparty_name?.trim() || null;
  const description = row.source_description?.trim() || null;
  const isReceipt = amount > 0 && !row.is_fee;
  const known = isReceipt ? (row.invoice_numbers ?? []) : [];
  const words = [description, hint?.document].filter(Boolean);
  const customer = hint?.entity.isCustomer ? hint.entity : null;
  return {
    id: row.id,
    date: row.event_date,
    amount,
    transactionTypeCode: row.is_fee ? 'FEE' : amount >= 0 ? 'CREDIT' : 'DEBIT',
    payee: counterparty ?? hint?.entity.name ?? (isCard ? description : null),
    memo: words.join(' - ') || null,
    reference: row.source_reference?.trim() || null,
    customerName: customer?.name ?? (isReceipt ? counterparty : null),
    customerId: customer?.id ?? null,
    invoiceNumbers: known.length === 0 && hint?.invoiceNumber ? [hint.invoiceNumber] : known,
  };
}

/** Why a file can't have a date range, or null when it can */
export function bankFileRangeProblem(
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): string | null {
  if (fromDate > toDate) {
    return 'The start date is after the end date';
  }
  if (differenceInTimelessDays(toDate, fromDate) >= MAX_BANK_FILE_DAYS) {
    return `The date range is longer than ${MAX_BANK_FILE_DAYS} days`;
  }
  return null;
}
