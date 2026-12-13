import { z } from 'zod';

/**
 * One executed activity inside a securities portfolio, from the "mytrade" order
 * executions history API (`Account.Execution[]`): buys, sells, dividend and
 * interest payments, redemptions and other corporate actions.
 *
 * The strict schema is deliberately as tight as the observed responses allow —
 * closed enums, date/identifier formats, value ranges, and the cross-field
 * invariants the bank's own data obeys — so that every bank-side change is
 * reported, located. Every constraint carries a message naming the field, what
 * it received, and what to widen. What it received is described by its shape
 * (type, sign, length), never shown: an amount, a date, a name or a number in a
 * warning would leak the portfolio. Only the closed vocabularies show a new
 * value, which is the bank's own label. The core schema (below) decides whether
 * the executions are still usable.
 *
 * Field names — including `IsraeTaxValue`, `PeymentPecentage`,
 * `TradeCurrnecyRate`, `LastTranactionDate` and
 * `FundPlusAccumulatedInerestValue` — are the bank's own spellings.
 */

/**
 * Renders an unexpected value of a closed vocabulary (a label the bank sends) for an error
 * message, without ever throwing. Only for those: any other value is described by its shape.
 */
function describeInput(input: unknown): string {
  if (input === undefined) return 'nothing (the key is missing)';
  if (typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean') {
    return JSON.stringify(input);
  }
  if (input === null) return 'null';
  if (Array.isArray(input)) return `an array of ${input.length}`;
  return typeof input;
}

/**
 * Describes an unexpected value without showing it: its type, its sign and its length. Amounts,
 * dates, names and the numbers that identify an account or a security must never reach a warning.
 */
function describeShape(input: unknown): string {
  if (typeof input === 'string') return `a string of ${input.length} characters`;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 'a number that is not finite';
    if (input < 0) return 'a negative number';
    return input === 0 ? 'zero' : 'a positive number';
  }
  if (typeof input === 'boolean') return 'a boolean';
  return describeInput(input);
}

/**
 * Describes a timestamp by its form, each digit shown as `d`, so a changed format can be read off
 * the line (`dddd-dd-ddTdd:dd:dd+dd:dd`) without the date itself. Only a string of digits and
 * separators has a form shown; one with words in it is described by its shape alone.
 */
function describeTimestamp(input: unknown): string {
  // Only digits and separators: anything else (a word, a name) is described by its shape alone
  if (typeof input === 'string' && input.length <= 40 && /^[\d\s:.+\-TZ/]*$/.test(input)) {
    return `a string shaped "${input.replace(/\d/g, 'd')}"`;
  }
  return describeShape(input);
}

/**
 * A new label of a closed vocabulary: shown, as it is the bank's own word, when it reads as one
 * (at most 40 characters, with no run of 5 or more digits, which could be an account or a
 * security number); otherwise described by its shape.
 */
function describeLabel(input: unknown): string {
  if (typeof input === 'string' && (input.length > 40 || /\d{5}/.test(input))) {
    return describeShape(input);
  }
  return describeInput(input);
}

const quoted = (values: readonly string[]) => values.map(value => `"${value}"`).join(', ');

/**
 * A closed set of Hebrew/English labels the bank sends. Extending one of these
 * lists is the intended fix when the message below fires — the values are the
 * bank's vocabulary, not ours.
 */
function poalimEnum<const T extends readonly [string, ...string[]]>(
  field: string,
  values: T,
  constant: string,
) {
  return z.enum(values, {
    error: issue =>
      `${field}: unexpected value ${describeLabel(issue.input)}. Known values are ${quoted(values)} — if the bank started sending another, add it to ${constant}.`,
  });
}

/** `z.number()` already rejects NaN and Infinity, so a plain number is finite. */
function poalimNumber(field: string) {
  return z.number({
    error: issue => `${field}: expected a finite number, got ${describeShape(issue.input)}.`,
  });
}

/** Amounts, quantities and prices the bank never sends below zero. */
function nonNegativeNumber(field: string) {
  return poalimNumber(field).min(0, {
    error: issue => `${field}: expected a value of 0 or more, got ${describeShape(issue.input)}.`,
  });
}

/** A rate expressed in percent — 23 means 23%, never 0.23. */
function percentNumber(field: string) {
  return poalimNumber(field)
    .min(0, {
      error: issue =>
        `${field}: expected a percentage of 0 or more, got ${describeShape(issue.input)}.`,
    })
    .max(100, {
      error: `${field}: expected a percentage of at most 100, got more; the bank may have switched to another unit.`,
    });
}

function nonEmptyString(field: string, description: string) {
  return z
    .string({
      error: issue => `${field}: expected ${description}, got ${describeShape(issue.input)}.`,
    })
    .min(1, { error: `${field}: expected ${description}, got an empty string.` });
}

/**
 * `.NET` round-trip timestamps: `2026-08-11T00:00:00.0000000+03:00`. Every
 * observed value is midnight, but only the shape is enforced — a real intraday
 * execution timestamp is a plausible bank-side addition and parses the same.
 * `ExecutionDate` uses the offset-less `0001-01-01T00:00:00.0000000` sentinel,
 * hence the optional offset.
 */
const POALIM_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}([+-]\d{2}:\d{2})?$/;

/**
 * Whether a string that starts `yyyy-MM-dd` names a real calendar day (`2024-13-45` does not):
 * the date is built in UTC and must read back the same. The year is set on its own, because
 * `Date.UTC` maps years 0-99 to 1900-1999 (and `ExecutionDate`'s sentinel is year 1).
 */
function isCalendarDate(value: string): boolean {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/**
 * A Poalim timestamp: the bank's full format, on a real calendar day. The core schema checks the
 * same, because the server stores the date off these strings in `DATE` columns: a value Postgres
 * cannot parse would fail the upload, and one it reads differently would store the wrong day.
 */
function poalimDateTime(field: string) {
  return z
    .string({
      error: issue => `${field}: expected a date string, got ${describeShape(issue.input)}.`,
    })
    .regex(POALIM_DATE_TIME_RE, {
      error: issue =>
        `${field}: ${describeTimestamp(issue.input)} is not a Poalim timestamp (expected yyyy-MM-ddTHH:mm:ss.fffffff with an optional ±hh:mm offset).`,
    })
    .refine(isCalendarDate, {
      error: `${field}: the timestamp is not on a real calendar date.`,
    });
}

/**
 * Null in every observed row. Typed as `null` rather than "optional string" on
 * purpose: if the bank starts populating it we want to hear about it and decide
 * how to store it, not quietly drop the value.
 */
function alwaysNull(field: string) {
  return z.null({
    error: issue =>
      `${field}: was null in every observed response and is typed as null, but this one carries ${describeShape(issue.input)}. Give the field a real type here and in the ingestion pipe (GraphQL input + poalim_securities_transactions column).`,
  });
}

// ── The bank's closed vocabularies ────────────────────────────────────────────

/** Answers to the bank's yes/no flags. */
const HEBREW_YES_NO = ['כן', 'לא'] as const;

const OTHER_TRANSACTION_TYPE = 'אחר';

const TRANSACTION_TYPES = [
  'קניה',
  'מכירה',
  'תשלומים ואירועי חברה',
  'העברות',
  // The bank's catch-all bucket ("other"). It can hold a plain buy (seen on a
  // TASE share), so it says nothing about TradeType; see the cross-field check.
  OTHER_TRANSACTION_TYPE,
] as const;

const TRADE_TYPES = [
  'קניה',
  'מכירה',
  'דבידנד תשלום',
  'ריבית תשלום',
  'פדיון',
  'הטבה חלוקת מניות',
  'העברה לזכות הפקדון',
  'העברה לחובת הפקדון',
  'העברה לחובת הפקדון (דו צדדית)',
  // Not yet observed, but the bank pairs every "לחובת" transfer with a "לזכות"
  // one; listed so the credit side of a two-sided transfer does not fail a scrape.
  'העברה לזכות הפקדון (דו צדדית)',
] as const;

/** The `TradeType`s that mean a position was bought or sold outright. */
const TRADING_TRADE_TYPES: ReadonlySet<string> = new Set(['קניה', 'מכירה']);

/** Set on corporate actions; note `פידיון` here vs `פדיון` in TRADE_TYPES. */
const PAYMENT_TYPES = [
  'דיבידנד',
  'דיבידנד בעין',
  'ריבית',
  'פידיון',
  'פקיעה',
  'איחוד מניות',
  'הצעת רכש כפויה',
  'איחוד/הפחתת הון',
] as const;

/**
 * The bank spells currencies out in Hebrew. Every value here must also be
 * mapped in `formatCurrency` (`packages/server/src/shared/helpers/amount.ts`),
 * which turns the label into a `Currency` when the executions are read back —
 * widening this list alone only moves the failure downstream.
 */
const CURRENCIES = [
  'שקל חדש', // ILS
  'דולר ארה"ב', // USD
  'אירו', // EUR
  'לירה שטרלינג', // GBP
  'ין יפני', // JPY
] as const;

const SECURITY_GROUPS = [
  'מניות', // TASE-listed shares
  'מניות ניע"ז',
  'אג"ח ממשלתי ניע"ז',
  'אג"ח קונצרני ניע"ז',
  'תעודת סל ETF ניע"ז',
  'תעודות סל מניתיות', // TASE equity ETFs; "מניתיות" is the bank's spelling
  'קרן נאמנות',
  'קרנות נאמנות זרות',
] as const;

const TRADABILITY = ['סחיר', 'לא סחיר'] as const;

const PoalimSecurityTransactionFields = z.strictObject({
  // ── identity ────────────────────────────────────────────────────────────────
  /**
   * Poalim's security number; joins to the reference feed's `-Key`. TASE-listed
   * securities carry their TASE number, which is 6 digits for older shares.
   */
  Security: nonEmptyString('Security', "the bank's security number").regex(/^\d{6,8}$/, {
    error: issue =>
      `Security: expected a 6- to 8-digit Poalim security number, got ${describeShape(issue.input)}.`,
  }),
  TradeDate: poalimDateTime('TradeDate'),
  ValueDate: poalimDateTime('ValueDate').nullable(),
  SettlementDate: poalimDateTime('SettlementDate').nullable(),
  TradeType: poalimEnum('TradeType', TRADE_TYPES, 'TRADE_TYPES'),
  TransactionType: poalimEnum('TransactionType', TRANSACTION_TYPES, 'TRANSACTION_TYPES'),
  /** Nominal value / quantity. Zero on corporate actions that move no units. */
  NV: nonNegativeNumber('NV').nullable(),
  TradePrice: nonNegativeNumber('TradePrice').nullable(),
  /** Signed: negative on a buy, positive on a sale or a payment received. */
  NetValueTradeCurrency: poalimNumber('NetValueTradeCurrency').nullable(),
  PaymentType: poalimEnum('PaymentType', PAYMENT_TYPES, 'PAYMENT_TYPES').nullable(),
  PaymentDate: poalimDateTime('PaymentDate').nullable(),
  ExDate: poalimDateTime('ExDate').nullable(),
  CancelDate: poalimDateTime('CancelDate').nullable(),

  // ── account ─────────────────────────────────────────────────────────────────
  Branch: poalimNumber('Branch')
    .int()
    .positive({
      error: issue =>
        `Branch: expected a positive branch number, got ${describeShape(issue.input)}.`,
    }),
  Account: poalimNumber('Account')
    .int()
    .positive({
      error: issue =>
        `Account: expected a positive account number, got ${describeShape(issue.input)}.`,
    }),
  AccountName: nonEmptyString('AccountName', "the account holder's name").nullable(),
  /** The branch that executed the order — often a trading desk, not the account's. */
  ExecutingBranch: nonEmptyString('ExecutingBranch', 'a numeric branch string')
    .regex(/^\d+$/, {
      error: issue => `ExecutingBranch: expected digits only, got ${describeShape(issue.input)}.`,
    })
    .nullable(),
  FinancialAccountBranch: nonEmptyString('FinancialAccountBranch', 'a numeric branch string')
    .regex(/^\d+$/, {
      error: issue =>
        `FinancialAccountBranch: expected digits only, got ${describeShape(issue.input)}.`,
    })
    .nullable(),
  FinancialAccountNumber: nonEmptyString('FinancialAccountNumber', 'a numeric account string')
    .regex(/^\d+$/, {
      error: issue =>
        `FinancialAccountNumber: expected digits only, got ${describeShape(issue.input)}.`,
    })
    .nullable(),

  // ── security descriptors ────────────────────────────────────────────────────
  /** ISO 6166: 2-letter prefix, 9 alphanumerics, check digit. */
  ISIN: nonEmptyString('ISIN', 'an ISIN')
    .regex(/^[A-Z]{2}[A-Z0-9]{9}\d$/, {
      error: issue =>
        `ISIN: ${describeShape(issue.input)} is not a 12-character ISIN (2 letters, 9 alphanumerics, 1 check digit).`,
    })
    .nullable(),
  Symbol: nonEmptyString('Symbol', 'a ticker symbol').max(30, {
    error: issue => `Symbol: expected at most 30 characters, got ${describeShape(issue.input)}.`,
  }),
  SymbolOSI: nonEmptyString('SymbolOSI', 'an exchange-qualified ticker')
    .max(30, {
      error: issue =>
        `SymbolOSI: expected at most 30 characters, got ${describeShape(issue.input)}.`,
    })
    .nullable(),
  // The bank truncates the short names to 30 characters and sends the same text
  // for the Hebrew and English variants (see the cross-field check below). The
  // *Full variants are not truncated: long fund names run past 30.
  EngName: nonEmptyString('EngName', 'a security name').max(30, {
    error: issue => `EngName: expected at most 30 characters, got ${describeShape(issue.input)}.`,
  }),
  HebName: nonEmptyString('HebName', 'a security name').max(30, {
    error: issue => `HebName: expected at most 30 characters, got ${describeShape(issue.input)}.`,
  }),
  EngNameFull: nonEmptyString('EngNameFull', 'a security name').max(100, {
    error: issue =>
      `EngNameFull: expected at most 100 characters, got ${describeShape(issue.input)}.`,
  }),
  HebNameFull: nonEmptyString('HebNameFull', 'a security name').max(100, {
    error: issue =>
      `HebNameFull: expected at most 100 characters, got ${describeShape(issue.input)}.`,
  }),
  SecurityGroup: poalimEnum('SecurityGroup', SECURITY_GROUPS, 'SECURITY_GROUPS'),
  SecuritySubGroup: alwaysNull('SecuritySubGroup'),
  IssueCurrency: poalimEnum('IssueCurrency', CURRENCIES, 'CURRENCIES'),
  // Country and exchange names are open-ended (one per market the portfolio
  // reaches), so they are shape-checked rather than enumerated.
  IssuerCountry: nonEmptyString('IssuerCountry', 'a country name in Hebrew'),
  IssuerCountryCode: nonEmptyString('IssuerCountryCode', 'an ISO 3166-1 alpha-2 code').regex(
    /^[A-Z]{2}$/,
    {
      error: issue =>
        `IssuerCountryCode: expected two upper-case letters, got ${describeShape(issue.input)}.`,
    },
  ),
  IssuerExchange: nonEmptyString('IssuerExchange', 'an exchange name'),
  ExchangeCountry: nonEmptyString('ExchangeCountry', 'a country name in Hebrew'),
  IsTradable: poalimEnum('IsTradable', TRADABILITY, 'TRADABILITY'),
  IsUSEquity: poalimEnum('IsUSEquity', HEBREW_YES_NO, 'HEBREW_YES_NO'),
  IsJumbo: z.boolean({
    error: issue => `IsJumbo: expected a boolean, got ${describeShape(issue.input)}.`,
  }),
  /** Units of the underlying per contract; 1 for everything but derivatives. */
  ImpliedAssetMult: poalimNumber('ImpliedAssetMult').positive({
    error: issue =>
      `ImpliedAssetMult: expected a positive multiplier, got ${describeShape(issue.input)}.`,
  }),
  ExpiryDate: alwaysNull('ExpiryDate'),

  // ── values, commissions and taxes ───────────────────────────────────────────
  TradeCurrency: poalimEnum('TradeCurrency', CURRENCIES, 'CURRENCIES'),
  SettlementCurrency: poalimEnum('SettlementCurrency', CURRENCIES, 'CURRENCIES'),
  CommissionsCurrency: poalimEnum('CommissionsCurrency', CURRENCIES, 'CURRENCIES'),
  PaymentCurrency: alwaysNull('PaymentCurrency'),
  TradeGrossValueTradeCurrency: nonNegativeNumber('TradeGrossValueTradeCurrency'),
  TradeGrossValueNIS: nonNegativeNumber('TradeGrossValueNIS'),
  /** Signed — the net cash effect of the execution. */
  NetValueNIS: poalimNumber('NetValueNIS'),
  NetValueSettlementCurrency: poalimNumber('NetValueSettlementCurrency'),
  SettlementPrice: nonNegativeNumber('SettlementPrice'),
  TradeCommissionPercent: percentNumber('TradeCommissionPercent'),
  // Commission values go negative when the bank refunds one.
  TradeCommissionValueNIS: poalimNumber('TradeCommissionValueNIS'),
  TradeCommissionValueTradeCurrency: poalimNumber('TradeCommissionValueTradeCurrency'),
  AgentCommissionValueTradeCurrency: nonNegativeNumber('AgentCommissionValueTradeCurrency'),
  ManagementFeesPercent: percentNumber('ManagementFeesPercent'),
  ManagementFeesValueNIS: nonNegativeNumber('ManagementFeesValueNIS'),
  ManagementFeesValueTradeCurrency: nonNegativeNumber('ManagementFeesValueTradeCurrency'),
  // Tax values are signed: a refund of previously withheld tax is negative.
  IsraeTaxValue: poalimNumber('IsraeTaxValue'),
  IsraelTaxPercent: percentNumber('IsraelTaxPercent'),
  IsraelTaxValueByPaymentsSettlementCurrency: poalimNumber(
    'IsraelTaxValueByPaymentsSettlementCurrency',
  ),
  ForeignTaxPercent: percentNumber('ForeignTaxPercent'),
  ForeignTaxValueSettlementCurrency: poalimNumber('ForeignTaxValueSettlementCurrency'),
  CapitalTaxPercent: percentNumber('CapitalTaxPercent'),
  CapitalTaxValueSettlementCurrency: poalimNumber('CapitalTaxValueSettlementCurrency'),
  PostDeductionTaxValueNIS: nonNegativeNumber('PostDeductionTaxValueNIS'),
  PreviousActionsDeductions: poalimNumber('PreviousActionsDeductions'),
  PostActionDeductionBalance: nonNegativeNumber('PostActionDeductionBalance'),
  NominalProfitLossNIS: poalimNumber('NominalProfitLossNIS'),
  NominalProfitLossLinkage: poalimNumber('NominalProfitLossLinkage'),
  RealProfitLossNIS: poalimNumber('RealProfitLossNIS'),
  AccumulatedInterest: nonNegativeNumber('AccumulatedInterest'),
  FundPlusAccumulatedInerestValue: nonNegativeNumber('FundPlusAccumulatedInerestValue'),
  /** Payment per unit held, not a percentage despite the name. */
  PeymentPecentage: nonNegativeNumber('PeymentPecentage'),
  PaymentLinkingValue: nonNegativeNumber('PaymentLinkingValue'),
  ExDateBalance: nonNegativeNumber('ExDateBalance'),
  IssueCurrencyToTradeCurrencyRate: nonNegativeNumber('IssueCurrencyToTradeCurrencyRate'),
  TradeCurrnecyRate: nonNegativeNumber('TradeCurrnecyRate'),
  /**
   * The customer's own rate, or the sentinel -1 when the bank has none. Any
   * other negative value would be a real rate with the wrong sign.
   */
  PersonalCurrencyRate: poalimNumber('PersonalCurrencyRate').refine(
    value => value === -1 || value > 0,
    {
      error: issue =>
        `PersonalCurrencyRate: expected a positive rate or the sentinel -1, got ${describeShape(issue.input)}.`,
    },
  ),

  // ── order / execution metadata ──────────────────────────────────────────────
  PaymentName: alwaysNull('PaymentName'),
  /** Set only for orders routed from an external trading system. */
  OrderOrigin: nonEmptyString('OrderOrigin', 'an order origin').nullable(),
  OrderType: alwaysNull('OrderType'),
  OrderSubject: alwaysNull('OrderSubject'),
  // The order-side fields are zero throughout this feed: it reports executions,
  // and the originating order lives in a different endpoint.
  OrderedNV: nonNegativeNumber('OrderedNV'),
  ExecutedNV: nonNegativeNumber('ExecutedNV'),
  OrderedValue: nonNegativeNumber('OrderedValue'),
  ExecutionDate: poalimDateTime('ExecutionDate'),
  /**
   * New in December 2026, on a buy: most likely the order's good-till date. Missing from older
   * rows, so optional. Validated but not uploaded: there is no column for it yet.
   */
  ValidityDate: poalimDateTime('ValidityDate').nullable().optional(),
  LastTranactionDate: poalimDateTime('LastTranactionDate').nullable(),
  IsCancelTransaction: poalimEnum('IsCancelTransaction', HEBREW_YES_NO, 'HEBREW_YES_NO'),
});

/**
 * Invariants the bank's own data obeys across fields. They are what makes a
 * half-understood response fail loudly instead of landing in the database as a
 * plausible-looking row.
 */
const PoalimSecurityTransactionSchema = PoalimSecurityTransactionFields.superRefine((row, ctx) => {
  // A buy/sell names its own trade type, in both directions: the pair decides
  // whether a row moves a position, so a mismatch would misread the trade.
  //
  // Nothing stronger is asserted about the other categories. The bank files the
  // same transfer TradeType under `תשלומים ואירועי חברה` on one account and under
  // `העברות` on another, so which non-trading bucket a TradeType belongs to is
  // the bank's presentation choice, not an invariant.
  //
  // The catch-all `אחר` ("other") is exempt: the bank files a plain buy there too.
  const isTradingTransaction = TRADING_TRADE_TYPES.has(row.TransactionType);
  const isTradingTrade = TRADING_TRADE_TYPES.has(row.TradeType);
  const bucketSaysWhetherTrade = row.TransactionType !== OTHER_TRANSACTION_TYPE;
  if (bucketSaysWhetherTrade && isTradingTransaction !== isTradingTrade) {
    ctx.addIssue({
      code: 'custom',
      path: ['TradeType'],
      message: `TradeType "${row.TradeType}" and TransactionType "${row.TransactionType}" disagree on whether this row is a trade — one names a buy/sell and the other does not.`,
    });
  } else if (isTradingTransaction && row.TradeType !== row.TransactionType) {
    ctx.addIssue({
      code: 'custom',
      path: ['TradeType'],
      message: `TradeType "${row.TradeType}" contradicts TransactionType "${row.TransactionType}" — a buy cannot be a sale.`,
    });
  }

  // The payment block travels together — all three set, or all three null. A
  // half-filled block would silently break the ingestion dedup key, which is
  // built from exactly these fields. Which categories carry one is left open:
  // corporate actions always do and trades never do, but transfers vary.
  const paymentFields = ['PaymentType', 'PaymentDate', 'ExDate'] as const;
  const setPaymentFields = paymentFields.filter(field => row[field] !== null);
  if (setPaymentFields.length > 0 && setPaymentFields.length < paymentFields.length) {
    for (const field of paymentFields) {
      if (row[field] === null) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: `${field} is null while ${setPaymentFields.join(' and ')} ${setPaymentFields.length === 1 ? 'is' : 'are'} set — the bank fills PaymentType, PaymentDate and ExDate together.`,
        });
      }
    }
  }
  if (isTradingTrade && setPaymentFields.length > 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['PaymentType'],
      message: `${setPaymentFields.join(', ')} set on a plain "${row.TradeType}" execution, where the bank leaves the payment fields null.`,
    });
  }

  // A cancelled execution must say when it was cancelled (the reverse does not
  // hold: a cancellation date also appears on the rows that supersede one).
  if (row.IsCancelTransaction === 'כן' && row.CancelDate === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['CancelDate'],
      message: 'CancelDate is null although IsCancelTransaction is "כן" (cancelled).',
    });
  }

  // The account is addressed as branch-account; the string copies must agree
  // with the numeric ones, or the ingested row would point at another account.
  if (row.FinancialAccountBranch !== null && Number(row.FinancialAccountBranch) !== row.Branch) {
    ctx.addIssue({
      code: 'custom',
      path: ['FinancialAccountBranch'],
      message: 'FinancialAccountBranch does not match Branch.',
    });
  }
  if (row.FinancialAccountNumber !== null && Number(row.FinancialAccountNumber) !== row.Account) {
    ctx.addIssue({
      code: 'custom',
      path: ['FinancialAccountNumber'],
      message: 'FinancialAccountNumber does not match Account.',
    });
  }

  // One currency per execution: the bank quotes, settles and issues in the same
  // one, and the ingested amounts are only comparable while that holds.
  if (row.TradeCurrency !== row.SettlementCurrency) {
    ctx.addIssue({
      code: 'custom',
      path: ['SettlementCurrency'],
      message: `SettlementCurrency "${row.SettlementCurrency}" differs from TradeCurrency "${row.TradeCurrency}" — a cross-currency settlement needs an explicit conversion in the ingestion pipe.`,
    });
  }
  if (row.IssueCurrency !== row.TradeCurrency) {
    ctx.addIssue({
      code: 'custom',
      path: ['IssueCurrency'],
      message: `IssueCurrency "${row.IssueCurrency}" differs from TradeCurrency "${row.TradeCurrency}" — IssueCurrencyToTradeCurrencyRate would have to be applied.`,
    });
  }

  // Both name fields carry the same text; if they ever diverge the ingestion
  // pipe is storing one language in two columns and losing the other.
  if (row.EngName !== row.HebName) {
    ctx.addIssue({
      code: 'custom',
      path: ['HebName'],
      message:
        'HebName differs from EngName — the bank has started sending genuinely localised names.',
    });
  }

  if ((row.IsUSEquity === 'כן') !== (row.IssuerCountryCode === 'US')) {
    ctx.addIssue({
      code: 'custom',
      path: ['IsUSEquity'],
      message: `IsUSEquity "${row.IsUSEquity}" disagrees with IssuerCountryCode "${row.IssuerCountryCode}".`,
    });
  }
});

/**
 * Only `Account` is modelled. `PageState` is the bank's opaque paging cursor: the
 * scraper follows it round by round until it comes back null (see
 * `hapoalim-securities-paging.ts`), and nulls it on the merged result, which is the
 * whole window rather than a page.
 *
 * The strict schema (see `two-tier.ts`): every field, its exact type and the invariants above.
 */
export const HapoalimSecuritiesTransactionsStrictSchema = z.strictObject({
  Account: z.strictObject({
    PageState: z
      .string({
        error: issue => `Account.PageState: expected a string, got ${describeShape(issue.input)}.`,
      })
      .nullable()
      .optional(),
    // Omitted entirely for a portfolio with no activity in the requested range —
    // that is an empty result, not a malformed response, so normalise it to [].
    Execution: z
      .array(PoalimSecurityTransactionSchema, {
        error: issue => `Account.Execution: expected a list, got ${describeShape(issue.input)}.`,
      })
      .default([]),
  }),
});

// ── The core schema ───────────────────────────────────────────────────────────

const coreText = z.string().nullable();
const coreNumber = z.number().nullable();

/**
 * The fields of an execution that the upload uses, checked; everything else is passed through as
 * sent. `Security`, `TradeDate`, `TradeType` and `TransactionType` are what the server requires
 * (no closed sets: an unknown trade type still uploads, and the strict schema reports it); every
 * other uploaded field may be null, with the type the server takes, but its key must be there:
 * the server overwrites a stored execution's value with what is uploaded (or keys the row on it),
 * so a key the bank renamed would null stored data. A missing key makes the executions unusable. Timestamps are
 * checked in full, as the strict schema checks them (see `poalimDateTime`). Of the strict
 * invariants only the payment block is kept, because the upload's dedup key is built from it.
 */
const PoalimSecurityTransactionCoreSchema = z
  .looseObject({
    Security: z.string().min(1),
    TradeDate: poalimDateTime('TradeDate'),
    TradeType: z.string().min(1),
    TransactionType: z.string().min(1),
    ValueDate: poalimDateTime('ValueDate').nullable(),
    SettlementDate: poalimDateTime('SettlementDate').nullable(),
    PaymentDate: poalimDateTime('PaymentDate').nullable(),
    ExDate: poalimDateTime('ExDate').nullable(),
    CancelDate: poalimDateTime('CancelDate').nullable(),
    ExecutionDate: poalimDateTime('ExecutionDate').nullable(),
    LastTranactionDate: poalimDateTime('LastTranactionDate').nullable(),
    PaymentType: coreText,
    NV: coreNumber,
    TradePrice: coreNumber,
    NetValueTradeCurrency: coreNumber,
    AccountName: coreText,
    ExecutingBranch: coreText,
    FinancialAccountBranch: coreText,
    FinancialAccountNumber: coreText,
    ISIN: coreText,
    Symbol: coreText,
    SymbolOSI: coreText,
    EngName: coreText,
    HebName: coreText,
    EngNameFull: coreText,
    HebNameFull: coreText,
    SecurityGroup: coreText,
    SecuritySubGroup: coreText,
    IssueCurrency: coreText,
    IssuerCountry: coreText,
    IssuerCountryCode: coreText,
    IssuerExchange: coreText,
    ExchangeCountry: coreText,
    IsTradable: coreText,
    IsUSEquity: coreText,
    IsJumbo: z.boolean().nullable(),
    ImpliedAssetMult: coreNumber,
    ExpiryDate: coreText,
    TradeCurrency: coreText,
    SettlementCurrency: coreText,
    CommissionsCurrency: coreText,
    PaymentCurrency: coreText,
    TradeGrossValueTradeCurrency: coreNumber,
    TradeGrossValueNIS: coreNumber,
    NetValueNIS: coreNumber,
    NetValueSettlementCurrency: coreNumber,
    SettlementPrice: coreNumber,
    TradeCommissionPercent: coreNumber,
    TradeCommissionValueNIS: coreNumber,
    TradeCommissionValueTradeCurrency: coreNumber,
    AgentCommissionValueTradeCurrency: coreNumber,
    ManagementFeesPercent: coreNumber,
    ManagementFeesValueNIS: coreNumber,
    ManagementFeesValueTradeCurrency: coreNumber,
    IsraeTaxValue: coreNumber,
    IsraelTaxPercent: coreNumber,
    IsraelTaxValueByPaymentsSettlementCurrency: coreNumber,
    ForeignTaxPercent: coreNumber,
    ForeignTaxValueSettlementCurrency: coreNumber,
    CapitalTaxPercent: coreNumber,
    CapitalTaxValueSettlementCurrency: coreNumber,
    PostDeductionTaxValueNIS: coreNumber,
    PreviousActionsDeductions: coreNumber,
    PostActionDeductionBalance: coreNumber,
    NominalProfitLossNIS: coreNumber,
    NominalProfitLossLinkage: coreNumber,
    RealProfitLossNIS: coreNumber,
    AccumulatedInterest: coreNumber,
    FundPlusAccumulatedInerestValue: coreNumber,
    PeymentPecentage: coreNumber,
    PaymentLinkingValue: coreNumber,
    ExDateBalance: coreNumber,
    IssueCurrencyToTradeCurrencyRate: coreNumber,
    TradeCurrnecyRate: coreNumber,
    PersonalCurrencyRate: coreNumber,
    PaymentName: coreText,
    OrderOrigin: coreText,
    OrderType: coreText,
    OrderSubject: coreText,
    OrderedNV: coreNumber,
    ExecutedNV: coreNumber,
    OrderedValue: coreNumber,
    IsCancelTransaction: coreText,
  })
  .superRefine((row, ctx) => {
    // The upload's dedup key is built from the payment block: a half-filled one would key the
    // row wrongly, so it is unusable, not just changed.
    const paymentFields = ['PaymentType', 'PaymentDate', 'ExDate'] as const;
    const setPaymentFields = paymentFields.filter(field => row[field] != null);
    if (setPaymentFields.length > 0 && setPaymentFields.length < paymentFields.length) {
      for (const field of paymentFields) {
        if (row[field] == null) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} is null while ${setPaymentFields.join(' and ')} ${setPaymentFields.length === 1 ? 'is' : 'are'} set — the bank fills PaymentType, PaymentDate and ExDate together.`,
          });
        }
      }
    }
  });

/**
 * The keys of an `Account` other than `Execution` that the bank sends, which an account with no
 * executions in the range may carry on their own.
 */
const EXECUTIONS_SIBLING_KEYS: ReadonlySet<string> = new Set(['PageState']);

/**
 * The keys of an `Account` with no `Execution` list that are not ones it may carry on its own.
 * Empty for an account with no activity in the range; otherwise the list was most likely renamed,
 * and the executions cannot be read: an empty list would pass for "no activity".
 */
export function unexpectedExecutionsSiblings(account: object): string[] {
  return Object.keys(account).filter(
    key => key !== 'Execution' && !EXECUTIONS_SIBLING_KEYS.has(key),
  );
}

/**
 * Whether a raw `Account`'s execution list can be read: a list, or missing from an account that
 * carries nothing else (no activity in the range). The scraper checks the first page with this
 * before merging the pages, so a list it could not read is not merged into an empty one.
 */
export function executionsListReadable(account: unknown): boolean {
  if (account === null || typeof account !== 'object') return false;
  const executions = (account as { Execution?: unknown }).Execution;
  if (executions === undefined) return unexpectedExecutionsSiblings(account).length === 0;
  return Array.isArray(executions);
}

/**
 * The core schema of the executions history (see `two-tier.ts`). A missing `Execution` list is
 * an empty one only when the `Account` carries nothing else.
 */
export const HapoalimSecuritiesTransactionsCoreSchema = z.looseObject({
  Account: z
    .looseObject({
      Execution: z.array(PoalimSecurityTransactionCoreSchema).optional(),
    })
    .superRefine((account, ctx) => {
      if (account.Execution !== undefined) return;
      const others = unexpectedExecutionsSiblings(account);
      if (others.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['Execution'],
          message: `missing while the account has ${others.join(', ')}: the list may have been renamed, so the executions cannot be read.`,
        });
      }
    })
    .transform(account => ({ ...account, Execution: account.Execution ?? [] })),
});

/** The executions as `getSecuritiesTransactions` returns them: core fields typed, the rest as sent. */
export type HapoalimSecuritiesTransactions = z.infer<
  typeof HapoalimSecuritiesTransactionsCoreSchema
>;
export type PoalimSecurityTransaction = z.infer<typeof PoalimSecurityTransactionCoreSchema>;
/** The executions when they passed the strict schema (`isValid: true`). */
export type HapoalimSecuritiesTransactionsStrict = z.infer<
  typeof HapoalimSecuritiesTransactionsStrictSchema
>;
export type PoalimSecurityTransactionStrict = z.infer<typeof PoalimSecurityTransactionSchema>;

/**
 * The field-level messages of the strict schema name their own field, which the issue path already
 * names: `Account.Execution[3].TradeType: TradeType: unexpected value …` becomes
 * `Account.Execution[3].TradeType: unexpected value …`.
 */
export function dropRepeatedFieldName(line: string): string {
  return line.replace(/^(.*?([A-Za-z_]\w*)(?:\[[^\]]*\])*): \2: /, '$1: ');
}
