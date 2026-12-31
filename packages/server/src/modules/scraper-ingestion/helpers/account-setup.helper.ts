import { GraphQLError } from 'graphql';

/**
 * Israeli bank codes for the banks whose uploads carry no bank number of their own. The upload
 * is checked against the account's `financial_bank_accounts.bank_number`.
 */
export const BANK_CODES = {
  LEUMI: 10,
  DISCOUNT: 11,
  POALIM: 12,
  OTSAR_HAHAYAL: 14,
} as const;

export type FinancialAccountType =
  'BANK_ACCOUNT' | 'CREDIT_CARD' | 'CRYPTO_WALLET' | 'FOREIGN_SECURITIES' | 'BANK_DEPOSIT_ACCOUNT';

/** An account or card an upload names, as its insert trigger will look it up. */
export type UploadedAccountRef = {
  /** The value the trigger compares to `financial_accounts.account_number`, as text. */
  number: string | null;
  /**
   * When set, the account must also have bank details (`financial_bank_accounts`) with this bank
   * number. Left out for cards, and for accounts that are not at an Israeli bank.
   */
  bankNumber?: number | null;
  /** When set (with `bankNumber`), the bank details' branch must match too. */
  branchNumber?: number | null;
};

/**
 * How one upload's insert trigger finds its account, beyond the account number every trigger
 * compares. Each field mirrors a condition of the trigger's `SELECT … FROM financial_accounts`; a
 * check that is stricter or looser than its trigger would refuse uploads the database accepts, or
 * let through ones it refuses.
 */
export type AccountSetupRule = {
  /** Names the source in the message, e.g. `Poalim`. */
  source: string;
  /** Words the message for bank accounts or for cards. */
  kind: 'bank' | 'card';
  /** `AND type = …` */
  type?: FinancialAccountType;
  /** `AND owner_id = NEW.owner_id` */
  ownerId?: string;
  /**
   * The legacy `owner` column, which the triggers read the charge's owner from: `'not-null'` for
   * the triggers that refuse an account without one, or the business id for `AND owner = …`.
   */
  legacyOwner?: 'not-null' | { equals: string };
};

/** A `financial_accounts` row with its bank details, if it has any. */
export type StoredAccount = {
  account_number: string;
  type: string;
  owner: string | null;
  owner_id: string;
  bank_number: number | null;
  branch_number: number | null;
};

export type MissingAccountReason = 'NOT_SET_UP' | 'NO_BANK_DETAILS' | 'BANK_BRANCH_MISMATCH';

export type MissingAccount = {
  accountNumber: string | null;
  bankNumber?: number;
  branchNumber?: number;
  reason: MissingAccountReason;
  /** For `BANK_BRANCH_MISMATCH`: the bank details the account is set up with. */
  setUpAs?: { bankNumber: number; branchNumber: number }[];
};

/** The account types a scraper uploads to. */
export type ScraperAccountKind = 'BANK_ACCOUNT' | 'CREDIT_CARD';

/**
 * How the Leumi uploads find their accounts: by number and type, within the uploading business.
 * Bank accounts must also have Leumi's bank details; the uploads carry no branch, so only the
 * bank is compared. The uploads and the `scraperAccountsSetUp` pre-check both build their check
 * here, so the pre-check cannot pass an account the upload then refuses.
 */
export function leumiAccountSetup(
  type: ScraperAccountKind,
  ownerId: string,
  numbers: readonly string[],
): { rule: AccountSetupRule; refs: UploadedAccountRef[] } {
  return {
    rule: { source: 'Leumi', kind: type === 'CREDIT_CARD' ? 'card' : 'bank', type, ownerId },
    refs: numbers.map(number => ({
      number,
      ...(type === 'BANK_ACCOUNT' && { bankNumber: BANK_CODES.LEUMI }),
    })),
  };
}

function refKey(ref: UploadedAccountRef): string {
  return `${ref.number ?? ''}|${ref.bankNumber ?? ''}|${ref.branchNumber ?? ''}`;
}

/** The distinct refs of an upload, in the order they first appear. */
export function distinctAccountRefs(refs: readonly UploadedAccountRef[]): UploadedAccountRef[] {
  const byKey = new Map<string, UploadedAccountRef>();
  for (const ref of refs) {
    const key = refKey(ref);
    if (!byKey.has(key)) byKey.set(key, ref);
  }
  return [...byKey.values()];
}

function matchesRule(account: StoredAccount, rule: AccountSetupRule): boolean {
  if (rule.type && account.type !== rule.type) return false;
  if (rule.ownerId && account.owner_id !== rule.ownerId) return false;
  if (rule.legacyOwner === 'not-null' && account.owner == null) return false;
  if (
    rule.legacyOwner &&
    rule.legacyOwner !== 'not-null' &&
    account.owner !== rule.legacyOwner.equals
  ) {
    return false;
  }
  return true;
}

/**
 * The refs that are not set up, given the accounts stored under their numbers. A null number is
 * never set up: the trigger's `account_number = NULL` matches nothing.
 */
export function findMissingAccounts(
  refs: readonly UploadedAccountRef[],
  stored: readonly StoredAccount[],
  rule: AccountSetupRule,
): MissingAccount[] {
  const missing: MissingAccount[] = [];
  for (const ref of distinctAccountRefs(refs)) {
    const base = {
      accountNumber: ref.number,
      ...(ref.bankNumber != null && { bankNumber: ref.bankNumber }),
      ...(ref.bankNumber != null && ref.branchNumber != null && { branchNumber: ref.branchNumber }),
    };
    const candidates =
      ref.number == null
        ? []
        : stored.filter(a => a.account_number === ref.number && matchesRule(a, rule));
    if (candidates.length === 0) {
      missing.push({ ...base, reason: 'NOT_SET_UP' });
      continue;
    }
    if (ref.bankNumber == null) continue;

    const withDetails = candidates.filter(
      (a): a is StoredAccount & { bank_number: number; branch_number: number } =>
        a.bank_number != null && a.branch_number != null,
    );
    if (withDetails.length === 0) {
      missing.push({ ...base, reason: 'NO_BANK_DETAILS' });
      continue;
    }
    const matches = withDetails.some(
      a =>
        a.bank_number === ref.bankNumber &&
        (ref.branchNumber == null || a.branch_number === ref.branchNumber),
    );
    if (!matches) {
      missing.push({
        ...base,
        reason: 'BANK_BRANCH_MISMATCH',
        setUpAs: withDetails.map(a => ({
          bankNumber: a.bank_number,
          branchNumber: a.branch_number,
        })),
      });
    }
  }
  return missing;
}

function describeAccount(account: MissingAccount): string {
  if (account.accountNumber == null) return '(no account number)';
  if (account.bankNumber != null && account.branchNumber != null) {
    return `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
  }
  return account.accountNumber;
}

function plural(count: number, one: string, many: string): string {
  return count > 1 ? many : one;
}

function notSetUpSentence(rule: AccountSetupRule, accounts: MissingAccount[]): string {
  const n = accounts.length;
  const list = accounts.map(describeAccount).join(', ');
  const subject =
    rule.kind === 'card'
      ? `${rule.source} ${plural(n, 'card', 'cards')} ending ${list}`
      : `${rule.source} ${plural(n, 'account', 'accounts')} ${list}`;
  return (
    `${subject} ${plural(n, 'is', 'are')} not set up in Accounter for this business. ` +
    `Add ${plural(n, 'it', 'them')} as ${rule.kind === 'card' ? 'a credit card' : 'a bank account'}, then run the scrape again.`
  );
}

function noBankDetailsSentence(rule: AccountSetupRule, accounts: MissingAccount[]): string {
  const n = accounts.length;
  const list = accounts.map(describeAccount).join(', ');
  return (
    `${rule.source} ${plural(n, 'account', 'accounts')} ${list} ${plural(n, 'is', 'are')} set up in Accounter without bank details. ` +
    `Add ${plural(n, 'its', 'their')} bank and branch numbers, then run the scrape again.`
  );
}

function mismatchSentence(rule: AccountSetupRule, accounts: MissingAccount[]): string {
  const n = accounts.length;
  const list = accounts
    .map(account => {
      const setUpAs = (account.setUpAs ?? [])
        .map(d => `${d.bankNumber}-${d.branchNumber}`)
        .join(' or ');
      return `${describeAccount(account)} (set up as bank-branch ${setUpAs})`;
    })
    .join(', ');
  const scope = accounts.some(a => a.branchNumber != null) ? 'bank or branch' : 'bank';
  return (
    `${rule.source} ${plural(n, 'account', 'accounts')} ${list} ${plural(n, 'is', 'are')} set up in Accounter under a different ${scope}. ` +
    `Correct ${plural(n, 'its', 'their')} bank details, then run the scrape again.`
  );
}

/**
 * The `financial_accounts.type` to set the missing accounts up as: the rule's own type, or for a
 * source whose trigger accepts any type, the usual one for its kind.
 */
export function accountTypeOf(rule: AccountSetupRule): FinancialAccountType {
  return rule.type ?? (rule.kind === 'card' ? 'CREDIT_CARD' : 'BANK_ACCOUNT');
}

/**
 * The error for an upload naming accounts that are not set up. The message names each one and
 * says what to do; `extensions` carries them for a client that acts on them, with the account
 * type to create them as and, when known, the business the upload is for: enough for the scraper
 * to link to Accounter's "New Account" form, prefilled.
 */
export function accountsNotSetUpError(
  rule: AccountSetupRule,
  missing: readonly MissingAccount[],
  businessId?: string | null,
): GraphQLError {
  const byReason = (reason: MissingAccountReason) => missing.filter(m => m.reason === reason);
  const sentences = [
    byReason('NOT_SET_UP').length > 0 && notSetUpSentence(rule, byReason('NOT_SET_UP')),
    byReason('NO_BANK_DETAILS').length > 0 &&
      noBankDetailsSentence(rule, byReason('NO_BANK_DETAILS')),
    byReason('BANK_BRANCH_MISMATCH').length > 0 &&
      mismatchSentence(rule, byReason('BANK_BRANCH_MISMATCH')),
  ].filter((s): s is string => typeof s === 'string');

  const accountNumbers = [
    ...new Set(missing.map(m => m.accountNumber).filter((n): n is string => n != null)),
  ];
  return new GraphQLError(sentences.join(' '), {
    extensions: {
      code: 'ACCOUNT_NOT_SET_UP',
      accountNumbers,
      accounts: missing,
      accountType: accountTypeOf(rule),
      ...(businessId && { businessId }),
    },
  });
}

// ── Rows a trigger looks the account up for ────────────────────────────────────

// Validated rows type their optional fields as `T | null | void`, hence `unknown` here.
type IsracardAmexSummaryFields = {
  fullSupplierNameOutbound?: unknown;
  supplierName?: unknown;
  paymentSum?: unknown;
};

/** A text column's value, or null for SQL NULL. */
function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

const SUMMARY_FULL_SUPPLIER_NAMES_OUTBOUND = new Set(['TOTAL FOR DATE', 'CASH ADVANCE FEE']);
// Copied byte for byte from the trigger; the second has two spaces after `חיוב`.
const SUMMARY_SUPPLIER_NAMES = new Set(['סך חיוב בש"ח:', 'סך חיוב  ב-$:']);
const CARD_FEE_SUPPLIER_NAMES = new Set(['דמי כרטיס הנחה', 'פועלים- דמי כרט']);

/**
 * Whether a `numeric(_, 2)` column holding this value equals zero; null when the value is NULL.
 * The column rounds what it stores to two places, and the trigger compares the stored value, so a
 * fee of `0.004` is zero to it.
 */
function numericIsZero(value: unknown): boolean | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  const parsed = parseDecimal(String(value));
  if (parsed === null) return null;
  return multiplyRounded(parsed, { digits: 1n, scale: 0 }, 2).digits === 0n;
}

/**
 * Whether the Isracard and Amex insert triggers look up this row's card. They skip summary rows
 * (daily totals, the charge total, a zero card fee) and create no transaction for them, so a
 * summary row needs no card set up. This is the trigger's `IF`, with SQL's NULL rules: a NULL
 * comparison makes the whole condition NULL, which `IF` treats as false.
 */
export function isracardAmexLooksUpCard(row: IsracardAmexSummaryFields): boolean {
  const outbound = textOrNull(row.fullSupplierNameOutbound);
  if (outbound != null && SUMMARY_FULL_SUPPLIER_NAMES_OUTBOUND.has(outbound)) return false;

  const name = textOrNull(row.supplierName);
  if (name == null) return true;
  if (SUMMARY_SUPPLIER_NAMES.has(name)) return false;
  if (!CARD_FEE_SUPPLIER_NAMES.has(name)) return true;
  // `NOT (name IN (…) AND payment_sum = 0.00)`: NULL when payment_sum is NULL.
  const isZero = numericIsZero(row.paymentSum);
  return isZero === false;
}

/** An exact decimal: `digits × 10^-scale`. */
type Decimal = { digits: bigint; scale: number };

const DECIMAL_PATTERN = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i;

/**
 * Parses text the way a cast to `numeric` does for plain decimals (surrounding whitespace, a sign,
 * a decimal point, an exponent). Returns null for anything else, including `NaN` and `Infinity`.
 */
function parseDecimal(text: string): Decimal | null {
  const match = DECIMAL_PATTERN.exec(text.trim());
  if (!match) return null;
  const [, sign, whole = '', fraction = '', exponent] = match;
  if (whole === '' && fraction === '') return null;
  let digits = BigInt(`${whole}${fraction}` || '0');
  let scale = fraction.length - Number(exponent ?? 0);
  if (scale < 0) {
    digits *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return { digits: sign === '-' ? -digits : digits, scale };
}

function rescale(value: Decimal, scale: number): bigint {
  return value.digits * 10n ** BigInt(scale - value.scale);
}

function subtract(a: Decimal, b: Decimal): Decimal {
  const scale = Math.max(a.scale, b.scale);
  return { digits: rescale(a, scale) - rescale(b, scale), scale };
}

/** `ROUND(a * b, 2)`, rounding half away from zero as `numeric` does. */
function multiplyRounded(a: Decimal, b: Decimal, places: number): Decimal {
  const digits = a.digits * b.digits;
  const scale = a.scale + b.scale;
  if (scale <= places) return { digits, scale };
  const divisor = 10n ** BigInt(scale - places);
  const negative = digits < 0n;
  const magnitude = negative ? -digits : digits;
  let rounded = magnitude / divisor;
  if ((magnitude % divisor) * 2n >= divisor) rounded += 1n;
  return { digits: negative ? -rounded : rounded, scale: places };
}

/** Postgres `LEFT(text, n)` for n ≥ 0. */
function pgLeft(text: string, n: number): string {
  return Array.from(text).slice(0, n).join('');
}

/** Postgres `RIGHT(text, n)`: the last n characters, or all but the first |n| when n < 0. */
function pgRight(text: string, n: number): string {
  const chars = Array.from(text);
  if (n >= 0) return n === 0 ? '' : chars.slice(Math.max(chars.length - n, 0)).join('');
  return chars.slice(Math.min(-n, chars.length)).join('');
}

/** `CASE WHEN field <> ' ' THEN … END`: NULL for NULL or a single space. */
function swiftField(value: unknown): string | null {
  const text = textOrNull(value);
  return text === ' ' ? null : text;
}

type SwiftAmountFields = {
  swiftCurrencyInstructedAmount33B?: unknown;
  swiftValueDateCurrencyAmount32A?: unknown;
  swiftExchangeRate36?: unknown;
};

/**
 * Whether the Poalim SWIFT insert trigger looks up this row's account. It does so only when the
 * transfer's fee (the instructed amount, converted when its currency differs, less the value-date
 * amount) is zero or more; other rows are stored with no transaction, and need no account.
 *
 * A port of the trigger's amount parsing, in exact decimals. A row whose fields the trigger could
 * not parse returns false: the trigger raises for it anyway, so the upload is refused either way.
 */
export function poalimSwiftLooksUpAccount(row: SwiftAmountFields): boolean {
  const field33B = swiftField(row.swiftCurrencyInstructedAmount33B);
  const field32A = swiftField(row.swiftValueDateCurrencyAmount32A);
  const field36 = swiftField(row.swiftExchangeRate36);

  let instructedAmount: Decimal | null = null;
  if (field33B !== null) {
    instructedAmount = parseDecimal(
      pgRight(field33B, Array.from(field33B).length - 3).replaceAll(',', '.'),
    );
    if (instructedAmount === null) return false;
  }
  let valueDateAmount: Decimal | null = null;
  if (field32A !== null) {
    valueDateAmount = parseDecimal(
      pgRight(field32A, Array.from(field32A).length - 9).replaceAll(',', '.'),
    );
    if (valueDateAmount === null) return false;
  }
  let exchangeRate: Decimal | null = null;
  if (field36 !== null) {
    exchangeRate = parseDecimal(field36.replaceAll(',', '.'));
    if (exchangeRate === null) return false;
  }
  const instructedCurrency = field33B === null ? null : pgLeft(field33B, 3);
  const valueDateCurrency = field32A === null ? null : pgRight(pgLeft(field32A, 9), 3);

  let transactionAmount = instructedAmount ?? valueDateAmount;
  if (
    instructedAmount !== null &&
    valueDateCurrency !== null &&
    instructedCurrency !== null &&
    valueDateCurrency !== instructedCurrency
  ) {
    if (exchangeRate === null) return false;
    transactionAmount = multiplyRounded(instructedAmount, exchangeRate, 2);
  }

  if (transactionAmount === null || valueDateAmount === null) return false;
  return subtract(transactionAmount, valueDateAmount).digits >= 0n;
}
