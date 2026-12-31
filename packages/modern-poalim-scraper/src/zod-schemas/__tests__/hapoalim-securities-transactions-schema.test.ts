import { describe, expect, it } from 'vitest';
import {
  dropRepeatedFieldName,
  HapoalimSecuritiesTransactionsCoreSchema,
  HapoalimSecuritiesTransactionsStrictSchema,
} from '../hapoalim-securities-transactions-schema.js';
import { validateTwoTier } from '../two-tier.js';

/** The getter's validation: both tiers, with the lines as the getter returns them. */
function validate(payload: unknown) {
  const result = validateTwoTier(
    payload,
    HapoalimSecuritiesTransactionsStrictSchema,
    HapoalimSecuritiesTransactionsCoreSchema,
  );
  return { ...result, errors: result.errors?.map(dropRepeatedFieldName) ?? null };
}

// Synthetic fixtures only — never lifted from a real bank capture.
const buy = {
  Security: '1234567',
  ValueDate: '2024-01-16T00:00:00.0000000+02:00',
  TradeCommissionPercent: 0.1,
  TradeGrossValueTradeCurrency: 1000,
  IsraeTaxValue: 0,
  PaymentType: null,
  TransactionType: 'קניה',
  TradeGrossValueNIS: 3700,
  TradeDate: '2024-01-15T00:00:00.0000000+02:00',
  TradeCommissionValueNIS: 3.7,
  CapitalTaxValueSettlementCurrency: 0,
  HebNameFull: 'EXAMPLE CORP',
  EngNameFull: 'EXAMPLE CORP',
  IssueCurrency: 'דולר ארה"ב',
  Branch: 615,
  Account: 100_000,
  HebName: 'EXAMPLE CORP',
  EngName: 'EXAMPLE CORP',
  NominalProfitLossNIS: 0,
  TradeCommissionValueTradeCurrency: 1,
  SettlementDate: '2024-01-17T00:00:00.0000000+02:00',
  NetValueNIS: -3.7,
  PaymentName: null,
  PaymentDate: null,
  NetValueTradeCurrency: -1000,
  ManagementFeesPercent: 0,
  TradeCurrency: 'דולר ארה"ב',
  NominalProfitLossLinkage: 0,
  TradeType: 'קניה',
  AccountName: 'לקוח לדוגמה',
  ExDate: null,
  PeymentPecentage: 0,
  ManagementFeesValueNIS: 0,
  RealProfitLossNIS: 0,
  IssueCurrencyToTradeCurrencyRate: 1,
  SecurityGroup: 'מניות ניע"ז',
  CancelDate: null,
  PostDeductionTaxValueNIS: 0,
  ExDateBalance: 0,
  ManagementFeesValueTradeCurrency: 0,
  Symbol: 'EXMP',
  NV: 10,
  ExecutingBranch: '615',
  AgentCommissionValueTradeCurrency: 0,
  CapitalTaxPercent: 0,
  SettlementCurrency: 'דולר ארה"ב',
  NetValueSettlementCurrency: -1000,
  SymbolOSI: 'EXMP US',
  ExpiryDate: null,
  PaymentLinkingValue: 0,
  FinancialAccountBranch: '615',
  PreviousActionsDeductions: 0,
  TradePrice: 100,
  TradeCurrnecyRate: 1,
  ISIN: 'US0000000001',
  LastTranactionDate: '2024-01-15T00:00:00.0000000+02:00',
  PersonalCurrencyRate: 3.7,
  PostActionDeductionBalance: 0,
  FinancialAccountNumber: '100000',
  IssuerCountryCode: 'US',
  AccumulatedInterest: 0,
  OrderOrigin: null,
  FundPlusAccumulatedInerestValue: 1000,
  IssuerCountry: 'ארצות הברית',
  IsraelTaxPercent: 0,
  CommissionsCurrency: 'שקל חדש',
  IsraelTaxValueByPaymentsSettlementCurrency: 0,
  IsCancelTransaction: 'לא',
  IssuerExchange: 'NYSE',
  PaymentCurrency: null,
  ForeignTaxPercent: 0,
  ForeignTaxValueSettlementCurrency: 0,
  ExchangeCountry: 'ארצות הברית',
  SettlementPrice: 0,
  ImpliedAssetMult: 1,
  IsTradable: 'סחיר',
  IsUSEquity: 'כן',
  OrderedNV: 0,
  ExecutedNV: 0,
  OrderType: null,
  OrderedValue: 0,
  ExecutionDate: '0001-01-01T00:00:00.0000000',
  IsJumbo: false,
  SecuritySubGroup: null,
  OrderSubject: null,
};

// An Israeli mutual fund: the bank sends the same string in all four name
// fields, and its language follows the security — Hebrew here, Latin for the
// foreign holdings above. Hence EngName carrying Hebrew text is correct, and
// the schema's EngName === HebName invariant holds either way.
const israeliFund = {
  ...buy,
  Security: '7654321',
  ISIN: 'IL0001234567',
  Symbol: 'YL MONEY K',
  SymbolOSI: null,
  EngName: 'י.ל. כספית כשרה',
  HebName: 'י.ל. כספית כשרה',
  EngNameFull: 'י.ל. כספית כשרה',
  HebNameFull: 'י.ל. כספית כשרה',
  SecurityGroup: 'קרן נאמנות',
  IssueCurrency: 'שקל חדש',
  TradeCurrency: 'שקל חדש',
  SettlementCurrency: 'שקל חדש',
  IssuerCountry: 'ישראל',
  IssuerCountryCode: 'IL',
  IssuerExchange: 'ישראל',
  ExchangeCountry: 'ישראל',
  IsUSEquity: 'לא',
};

// A corporate action: the payment-related keys the bank leaves null on a trade
// are populated here, and the trade-related ones go to zero.
const dividend = {
  ...buy,
  TransactionType: 'תשלומים ואירועי חברה',
  TradeType: 'דבידנד תשלום',
  PaymentType: 'דיבידנד',
  PaymentDate: '2024-02-05T00:00:00.0000000+02:00',
  ExDate: '2024-01-30T00:00:00.0000000+02:00',
  ExDateBalance: 10,
  PeymentPecentage: 2.25,
  NV: 0,
  TradePrice: 0,
  ForeignTaxPercent: 30,
  ForeignTaxValueSettlementCurrency: 6.75,
};

// A two-sided deposit transfer. One account files these under the
// `העברות` transaction type, while another account files the one-sided variants
// under `תשלומים ואירועי חברה` — which is why the schema no longer ties a
// non-trading TradeType to one particular TransactionType.
const transfer = {
  ...buy,
  TransactionType: 'העברות',
  TradeType: 'העברה לחובת הפקדון (דו צדדית)',
  NV: 0,
  TradePrice: 0,
};

function response(executions: unknown[], extra: Record<string, unknown> = {}) {
  return {
    Account: {
      PageState: 'ZXhhbXBsZQ==',
      Execution: executions,
      ...extra,
    },
  };
}

describe('HapoalimSecuritiesTransactionsStrictSchema', () => {
  it('accepts a trade execution', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([buy]));
    expect(result.success).toBe(true);
  });

  it('accepts ValidityDate as a timestamp or null, and rejects another shape', () => {
    for (const ValidityDate of ['2024-01-31T00:00:00.0000000+02:00', null]) {
      const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...buy, ValidityDate }]),
      );
      expect(result.success).toBe(true);
    }
    const bad = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, ValidityDate: '2024-01-31' }]),
    );
    expect(bad.success).toBe(false);
  });

  it('accepts a Hebrew-named local security', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([israeliFund]));
    expect(result.success).toBe(true);
  });

  // TASE-listed shares carry their TASE number, 6 digits for older listings,
  // and a plain "מניות" group rather than the foreign "מניות ניע\"ז".
  it('accepts a TASE-listed share with a 6-digit security number', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...israeliFund, Security: '123456', SecurityGroup: 'מניות' }]),
    );
    expect(result.success).toBe(true);
  });

  it('accepts a full fund name longer than 30 characters', () => {
    const name = 'קרן כספית שקלית ללא קונצרני ארוכה';
    expect(name.length).toBeGreaterThan(30);
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...israeliFund, EngNameFull: name, HebNameFull: name }]),
    );
    expect(result.success).toBe(true);
  });

  it('accepts a plain buy filed under the catch-all "אחר"', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, TransactionType: 'אחר' }]),
    );
    expect(result.success).toBe(true);
  });

  it('accepts a non-tradable TASE equity ETF', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...israeliFund, SecurityGroup: 'תעודות סל מניתיות', IsTradable: 'לא סחיר' }]),
    );
    expect(result.success).toBe(true);
  });

  it('accepts the catch-all "אחר" transaction type on a non-trade', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...transfer, TransactionType: 'אחר' }]),
    );
    expect(result.success).toBe(true);
  });

  it('accepts a corporate-action execution', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([dividend]));
    expect(result.success).toBe(true);
  });

  it.each([
    'דיבידנד',
    'דיבידנד בעין',
    'ריבית',
    'פידיון',
    'פקיעה',
    'איחוד מניות',
    'הצעת רכש כפויה',
    'איחוד/הפחתת הון',
  ])('accepts a corporate action with PaymentType %s', PaymentType => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...dividend, PaymentType }]),
    );
    expect(result.success).toBe(true);
  });

  it('accepts a two-sided deposit transfer', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([transfer]));
    expect(result.success).toBe(true);
  });

  // The same transfer TradeType shows up under two different TransactionTypes
  // across accounts, so the pairing is not asserted beyond buys and sells.
  it('accepts a transfer TradeType under either non-trading TransactionType', () => {
    for (const TransactionType of ['העברות', 'תשלומים ואירועי חברה']) {
      const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...transfer, TransactionType }]),
      );
      expect(result.success).toBe(true);
    }
  });

  it('accepts an empty execution list', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([]));
    expect(result.success).toBe(true);
  });

  // A portfolio with no activity in the requested range omits Execution entirely.
  it('defaults a missing Execution list to an empty array', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse({
      Account: { PageState: 'ZXhhbXBsZQ==' },
    });
    expect(result.success).toBe(true);
    expect(result.data?.Account.Execution).toEqual([]);
  });

  it('accepts a response with no PageState', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse({
      Account: { Execution: [buy] },
    });
    expect(result.success).toBe(true);
  });

  it('rejects a response with no Account', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse({ Foo: {} });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown field on an execution, naming the key', () => {
    const payload = response([{ ...buy, SomeNewBankField: 'whatever' }]);
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(payload);
    expect(result.success).toBe(false);
    expect(validate(payload).errors?.join('\n')).toContain('SomeNewBankField');
  });

  it('rejects an execution missing a required identity field', () => {
    const { TradeDate: _omitted, ...withoutTradeDate } = buy;
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([withoutTradeDate]),
    );
    expect(result.success).toBe(false);
  });

  it('accepts nulls in the payment and corporate-action fields', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([buy]));
    expect(result.data?.Account.Execution[0]).toMatchObject({
      PaymentType: null,
      PaymentDate: null,
      ExDate: null,
      CancelDate: null,
      OrderType: null,
    });
  });

  it('rejects a numeric field sent as a string', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, TradePrice: '100' }]),
    );
    expect(result.success).toBe(false);
  });

  // ── formats ────────────────────────────────────────────────────────────────

  it.each([
    ['a date-only string', '2024-01-15'],
    ['an ISO string without the 7-digit fraction', '2024-01-15T00:00:00+02:00'],
    ['a millisecond-precision string', '2024-01-15T00:00:00.000+02:00'],
  ])('rejects TradeDate sent as %s', (_label, tradeDate) => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, TradeDate: tradeDate }]),
    );
    expect(result.success).toBe(false);
  });

  // ExecutionDate carries the 0001-01-01 sentinel, which has no offset.
  it('accepts a timestamp with no UTC offset', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([buy]));
    expect(result.success).toBe(true);
  });

  it.each([
    ['too short', 'US123'],
    ['not starting with two letters', '1S0000000001'],
    ['ending in a letter', 'US000000000A'],
  ])('rejects an ISIN that is %s', (_label, isin) => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, ISIN: isin }]),
    );
    expect(result.success).toBe(false);
  });

  it.each([['12345'], ['123456789'], ['ABC1234']])('rejects the security number %s', security => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, Security: security }]),
    );
    expect(result.success).toBe(false);
  });

  it('rejects an empty security name', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, EngName: '', HebName: '' }]),
    );
    expect(result.success).toBe(false);
  });

  // ── closed vocabularies ────────────────────────────────────────────────────

  it.each([
    ['TradeCurrency', 'פרנק שוויצרי'],
    ['TransactionType', 'העברה'],
    ['TradeType', 'שינוי'],
    ['PaymentType', 'בונוס'],
    ['SecurityGroup', 'אופציות'],
    ['IsCancelTransaction', 'yes'],
    ['IsUSEquity', 'true'],
    ['IsTradable', 'סחיר חלקית'],
  ])('rejects an unknown %s and points at the constant to extend', (field, value) => {
    const payload = response([{ ...buy, [field]: value }]);
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(payload);
    expect(result.success).toBe(false);
    expect(validate(payload).errors?.join('\n')).toContain('Known values are');
  });

  // ── ranges ─────────────────────────────────────────────────────────────────

  it.each(['NV', 'TradePrice', 'TradeGrossValueNIS', 'AccumulatedInterest'])(
    'rejects a negative %s',
    field => {
      const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...buy, [field]: -1 }]),
      );
      expect(result.success).toBe(false);
    },
  );

  it('accepts a negative net value — a buy costs money', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([buy]));
    expect(result.success).toBe(true);
    expect(result.data?.Account.Execution[0]?.NetValueTradeCurrency).toBe(-1000);
  });

  it('accepts a refunded (negative) commission', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, TradeCommissionValueNIS: -3.7 }]),
    );
    expect(result.success).toBe(true);
  });

  // 23% arrives as 23; 0.23 would mean the bank switched to fractions and every
  // stored tax rate would silently be off by two orders of magnitude.
  it('rejects a percentage above 100', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, IsraelTaxPercent: 101 }]),
    );
    expect(result.success).toBe(false);
  });

  it('accepts the -1 sentinel for PersonalCurrencyRate but not another negative', () => {
    expect(
      HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...buy, PersonalCurrencyRate: -1 }]),
      ).success,
    ).toBe(true);
    expect(
      HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...buy, PersonalCurrencyRate: -3.7 }]),
      ).success,
    ).toBe(false);
  });

  it('rejects a value the bank has only ever sent as null', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, OrderType: 'LIMIT' }]),
    );
    expect(result.success).toBe(false);
  });

  // ── cross-field invariants ─────────────────────────────────────────────────

  it('rejects a TradeType that contradicts its TransactionType', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, TransactionType: 'קניה', TradeType: 'מכירה' }]),
    );
    expect(result.success).toBe(false);
  });

  it.each([
    ['a trade type under a non-trading transaction type', { TransactionType: 'העברות' }],
    ['a non-trading trade type under a buy', { TradeType: 'העברה לחובת הפקדון' }],
  ])('rejects %s', (_label, overrides) => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, ...overrides }]),
    );
    expect(result.success).toBe(false);
  });

  it.each(['PaymentType', 'PaymentDate', 'ExDate'])(
    'rejects a half-filled payment block missing %s',
    field => {
      const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...dividend, [field]: null }]),
      );
      expect(result.success).toBe(false);
    },
  );

  // Whether a transfer carries a payment block is the bank's choice; only
  // consistency within the block is asserted.
  it('accepts a transfer with or without a payment block', () => {
    expect(HapoalimSecuritiesTransactionsStrictSchema.safeParse(response([transfer])).success).toBe(
      true,
    );
    expect(
      HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([
          {
            ...transfer,
            PaymentType: 'פידיון',
            PaymentDate: '2024-02-05T00:00:00.0000000+02:00',
            ExDate: '2024-01-30T00:00:00.0000000+02:00',
          },
        ]),
      ).success,
    ).toBe(true);
  });

  it('rejects a plain trade that carries payment fields', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, PaymentType: 'דיבידנד' }]),
    );
    expect(result.success).toBe(false);
  });

  it('rejects a cancelled execution with no CancelDate', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, IsCancelTransaction: 'כן' }]),
    );
    expect(result.success).toBe(false);
  });

  it('accepts a CancelDate on an execution that is not itself cancelled', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, CancelDate: '2024-02-01T00:00:00.0000000+02:00' }]),
    );
    expect(result.success).toBe(true);
  });

  it('rejects account identifiers that disagree with each other', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, FinancialAccountNumber: '999999' }]),
    );
    expect(result.success).toBe(false);
  });

  it.each([
    [
      'its field checks',
      { Security: '9X9', ISIN: 'XX99', AccountName: 77, Symbol: 'Z'.repeat(31) },
      ['9X9', 'XX99', '77', 'ZZZZ'],
    ],
    [
      'its cross-field checks',
      { FinancialAccountBranch: '991', FinancialAccountNumber: '999999', HebName: 'SECRET NAME' },
      ['991', '999999', 'SECRET NAME'],
    ],
  ])(
    'never shows, in %s, a value that identifies an account, a person or a security',
    (_label, changes, values) => {
      const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...buy, ...changes }]),
      );
      const text = result.error?.issues.map(issue => issue.message).join('\n') ?? '';

      expect(result.success).toBe(false);
      for (const value of values) {
        expect(text).not.toContain(value);
      }
    },
  );

  it.each([
    ['a negative amount', { TradeGrossValueNIS: -4321.5 }, ['4321']],
    ['an amount sent as text', { NetValueNIS: '4321.5' }, ['4321']],
    ['a percentage above 100', { TradeCommissionPercent: 4321.5 }, ['4321']],
    ['a filled field typed as null', { PaymentName: 'PLACEHOLDER PAYEE' }, ['PLACEHOLDER']],
    ['free text in a text field', { IssuerExchange: 77 }, ['77']],
    ['a timestamp in another format', { TradeDate: '2026-12-11' }, ['2026', '12-11']],
    ['a timestamp on no calendar day', { TradeDate: '2026-02-31T00:00:00.0000000' }, ['02-31']],
    ['a timestamp with words in it', { TradeDate: 'PLACEHOLDER PAYEE 2026' }, ['PLACEHOLDER']],
    ['a label with a long number in it', { TradeType: 'קניה 6001000' }, ['6001000']],
    ['a label of more than 40 characters', { TradeType: 'סוג'.repeat(14) }, ['סוגסוג']],
  ])('never shows %s, only its shape', (_label, changes, values) => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, ...changes }]),
    );
    const text = result.error?.issues.map(issue => issue.message).join('\n') ?? '';

    expect(result.success).toBe(false);
    for (const value of values) {
      expect(text).not.toContain(value);
    }
  });

  it('says what a changed value is, by its shape', () => {
    const lines = (changes: Record<string, unknown>) =>
      HapoalimSecuritiesTransactionsStrictSchema.safeParse(
        response([{ ...buy, ...changes }]),
      ).error?.issues.map(issue => issue.message);

    expect(lines({ TradeGrossValueNIS: -4321.5 })).toContain(
      'TradeGrossValueNIS: expected a value of 0 or more, got a negative number.',
    );
    expect(lines({ PaymentName: 'PLACEHOLDER PAYEE' })).toEqual(
      expect.arrayContaining([
        expect.stringContaining('PaymentName: was null in every observed response'),
      ]),
    );
    expect(lines({ PaymentName: 'PLACEHOLDER PAYEE' })?.join('\n')).toContain(
      'carries a string of 17 characters',
    );
    expect(lines({ TradeType: 'קניה 6001000' })?.join('\n')).toContain(
      'TradeType: unexpected value a string of 12 characters.',
    );
    expect(lines({ TradeType: 'סוג חדש' })?.join('\n')).toContain(
      'TradeType: unexpected value "סוג חדש".',
    );
    expect(lines({ TradeDate: 'PLACEHOLDER PAYEE 2026' })?.join('\n')).toContain(
      'TradeDate: a string of 22 characters is not a Poalim timestamp',
    );
    expect(lines({ TradeDate: '2026-12-11' })).toContain(
      'TradeDate: a string shaped "dddd-dd-dd" is not a Poalim timestamp (expected yyyy-MM-ddTHH:mm:ss.fffffff with an optional ±hh:mm offset).',
    );
  });

  it('says what differs in the cross-field checks, without the values', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, FinancialAccountBranch: '991', FinancialAccountNumber: '999999' }]),
    );
    expect(result.error?.issues.map(issue => issue.message)).toEqual(
      expect.arrayContaining([
        'FinancialAccountBranch does not match Branch.',
        'FinancialAccountNumber does not match Account.',
      ]),
    );
  });

  // The portfolio holds non-US listings; the bank quotes those in their own
  // currency, spelled out in Hebrew.
  it.each(['אירו', 'לירה שטרלינג', 'ין יפני'])('accepts an execution priced in %s', currency => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([
        {
          ...buy,
          IssueCurrency: currency,
          TradeCurrency: currency,
          SettlementCurrency: currency,
          ISIN: 'GB0000000001',
          SymbolOSI: 'EXMP LN',
          IssuerCountryCode: 'GB',
          IssuerCountry: 'אנגליה',
          ExchangeCountry: 'אנגליה',
          IssuerExchange: 'LSE',
          IsUSEquity: 'לא',
        },
      ]),
    );
    expect(result.success).toBe(true);
  });

  it('rejects a cross-currency settlement', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, SettlementCurrency: 'שקל חדש' }]),
    );
    expect(result.success).toBe(false);
  });

  it('rejects diverging Hebrew and English names', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, HebName: 'אקזמפל' }]),
    );
    expect(result.success).toBe(false);
  });

  it('rejects IsUSEquity that disagrees with the issuer country', () => {
    const result = HapoalimSecuritiesTransactionsStrictSchema.safeParse(
      response([{ ...buy, IssuerCountryCode: 'IL' }]),
    );
    expect(result.success).toBe(false);
  });
});

describe('securities transactions: two tiers', () => {
  it('reads an account with nothing but its cursor as no activity', () => {
    expect(validate({ Account: { PageState: null } })).toMatchObject({
      data: { Account: { Execution: [] } },
      isValid: true,
    });
  });

  it('gives no data when the execution list is renamed', () => {
    const result = validate({ Account: { PageState: null, Executions: [buy] } });

    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors).toContain('Account.Executions: unrecognized key');
    expect(result.errors).toContain(
      'Account.Execution: missing while the account has Executions: the list may have been renamed, so the executions cannot be read.',
    );
  });

  it('gives no data when the execution list is not a list', () => {
    const result = validate({ Account: { PageState: null, Execution: { Row: buy } } });

    expect(result).toMatchObject({ data: null, isValid: false });
  });

  it('is valid when every execution matches the strict schema', () => {
    const payload = response([buy, dividend]);
    expect(validate(payload)).toEqual({ data: payload, isValid: true, errors: null });
  });

  it('keeps executions whose closed sets or invariants changed, naming every change', () => {
    const payload = response([
      { ...buy, TradeType: 'קניה בהמרה', SomeNewBankField: 'x' },
      { ...buy, HebName: 'OTHER NAME' },
    ]);
    const result = validate(payload);

    expect(result.data).toEqual(payload);
    expect(result.isValid).toBe(false);
    const text = result.errors?.join('\n');
    expect(text).toContain('Account.Execution[0].SomeNewBankField: unrecognized key');
    expect(text).toContain('Account.Execution[0].TradeType: unexpected value "קניה בהמרה"');
    expect(text).toContain('Account.Execution[1].HebName: HebName differs from EngName');
    expect(text).not.toContain('OTHER NAME');
  });

  it('does not repeat the field name after the path', () => {
    const result = validate(response([{ ...buy, NV: -1 }]));
    expect(result.errors).toEqual([
      'Account.Execution[0].NV: expected a value of 0 or more, got a negative number.',
    ]);
  });

  it('keeps executions whose uploaded field is null', () => {
    const result = validate(response([{ ...buy, ISIN: null }]));
    expect(result.data?.Account.Execution).toHaveLength(1);
  });

  it('gives no data when a field the upload overwrites is renamed', () => {
    // The server overwrites a stored execution's fields: a missing key would null the stored value.
    const { ISIN, ...rest } = buy;
    const result = validate(response([{ ...rest, Isin: ISIN }]));
    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors?.join('\n')).toContain('Account.Execution[0].ISIN');
  });

  it('returns no data when a required field is missing', () => {
    const { TradeType: _type, ...withoutType } = buy;
    const result = validate(response([withoutType]));
    expect(result).toMatchObject({ data: null, isValid: false });
  });

  it.each([
    ['a time the server may not parse', '2024-01-15 00:00'],
    ['a day that is not on the calendar', '2024-13-45T00:00:00.0000000+02:00'],
  ])('returns no data for a timestamp with %s', (_case, value) => {
    const result = validate(response([{ ...buy, ValueDate: value }]));
    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors?.join('\n')).toContain('Account.Execution[0].ValueDate');
  });

  it('accepts the year-1 sentinel of ExecutionDate', () => {
    const result = validate(response([{ ...buy, ExecutionDate: '0001-01-01T00:00:00.0000000' }]));
    expect(result.isValid).toBe(true);
  });

  it('returns no data when the payment block is half filled', () => {
    const result = validate(response([buy, { ...dividend, PaymentDate: null }]));
    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors?.join('\n')).toContain('Account.Execution[1].PaymentDate');
  });
});

describe('dropRepeatedFieldName', () => {
  it.each([
    [
      'Account.Execution[3].TradeType: TradeType: unexpected value',
      'Account.Execution[3].TradeType: unexpected value',
    ],
    [
      'Account.Execution[*].NV: NV: expected a value (×2)',
      'Account.Execution[*].NV: expected a value (×2)',
    ],
    ['Account.Execution[0,4].NV: NV: x', 'Account.Execution[0,4].NV: x'],
    [
      'Account.Execution[0].NewField: unrecognized key',
      'Account.Execution[0].NewField: unrecognized key',
    ],
    [
      'Account.Execution[0].HebName: HebName differs from EngName',
      'Account.Execution[0].HebName: HebName differs from EngName',
    ],
  ])('%s', (line, expected) => {
    expect(dropRepeatedFieldName(line)).toBe(expected);
  });
});
