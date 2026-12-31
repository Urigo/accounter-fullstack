import { describe, expect, it, afterEach } from 'vitest';
import { PayloadValidationError, validatePayload } from '../validate-payload.js';
import { makePoalimIlsPayload, makePoalimIlsTransaction } from './fixtures/poalim.js';
import { _resetRunState, startRun, type ScrapeTask } from '../scrape-runner.js';
import type { ServerMessage } from '../../shared/ws-protocol.js';

// Synthetic values only — never lifted from a real bank capture. Every key the
// executions payload schema asserts, so a test can delete one at a time.
const MINIMAL_EXECUTION: Record<string, unknown> = {
  Security: '1234567',
  TradeDate: '2024-01-15T00:00:00.0000000+02:00',
  ValueDate: '2024-01-16T00:00:00.0000000+02:00',
  SettlementDate: '2024-01-17T00:00:00.0000000+02:00',
  TradeType: 'קניה',
  TransactionType: 'קניה',
  NV: 10,
  TradePrice: 100,
  NetValueTradeCurrency: -1000,
  PaymentType: null,
  PaymentDate: null,
  ExDate: null,
  CancelDate: null,
  Branch: 615,
  Account: 100000,
  AccountName: 'לקוח לדוגמה',
  ExecutingBranch: '615',
  FinancialAccountBranch: '615',
  FinancialAccountNumber: '100000',
  ISIN: 'US0000000001',
  Symbol: 'EXMP',
  SymbolOSI: 'EXMP US',
  EngName: 'EXAMPLE CORP',
  HebName: 'EXAMPLE CORP',
  EngNameFull: 'EXAMPLE CORP',
  HebNameFull: 'EXAMPLE CORP',
  SecurityGroup: 'מניות ניע"ז',
  SecuritySubGroup: null,
  IssueCurrency: 'דולר ארה"ב',
  IssuerCountry: 'ארצות הברית',
  IssuerCountryCode: 'US',
  IssuerExchange: 'NYSE',
  ExchangeCountry: 'ארצות הברית',
  IsTradable: 'סחיר',
  IsUSEquity: 'כן',
  IsJumbo: false,
  ImpliedAssetMult: 1,
  ExpiryDate: null,
  TradeCurrency: 'דולר ארה"ב',
  SettlementCurrency: 'דולר ארה"ב',
  CommissionsCurrency: 'שקל חדש',
  PaymentCurrency: null,
  TradeGrossValueTradeCurrency: 1000,
  TradeGrossValueNIS: 3700,
  NetValueNIS: -3.7,
  NetValueSettlementCurrency: -1000,
  SettlementPrice: 0,
  TradeCommissionPercent: 0.1,
  TradeCommissionValueNIS: 3.7,
  TradeCommissionValueTradeCurrency: 1,
  AgentCommissionValueTradeCurrency: 0,
  ManagementFeesPercent: 0,
  ManagementFeesValueNIS: 0,
  ManagementFeesValueTradeCurrency: 0,
  IsraeTaxValue: 0,
  IsraelTaxPercent: 0,
  IsraelTaxValueByPaymentsSettlementCurrency: 0,
  ForeignTaxPercent: 0,
  ForeignTaxValueSettlementCurrency: 0,
  CapitalTaxPercent: 0,
  CapitalTaxValueSettlementCurrency: 0,
  PostDeductionTaxValueNIS: 0,
  PreviousActionsDeductions: 0,
  PostActionDeductionBalance: 0,
  NominalProfitLossNIS: 0,
  NominalProfitLossLinkage: 0,
  RealProfitLossNIS: 0,
  AccumulatedInterest: 0,
  FundPlusAccumulatedInerestValue: 1000,
  PeymentPecentage: 0,
  PaymentLinkingValue: 0,
  ExDateBalance: 0,
  IssueCurrencyToTradeCurrencyRate: 1,
  TradeCurrnecyRate: 1,
  PersonalCurrencyRate: 3.7,
  PaymentName: null,
  OrderOrigin: null,
  OrderType: null,
  OrderSubject: null,
  OrderedNV: 0,
  ExecutedNV: 0,
  OrderedValue: 0,
  ExecutionDate: '0001-01-01T00:00:00.0000000',
  LastTranactionDate: '2024-01-15T00:00:00.0000000+02:00',
  IsCancelTransaction: 'לא',
};

describe('validatePayload — valid fixtures', () => {
  it('accepts a full poalim-ils payload', () => {
    const result = validatePayload('poalim-ils', makePoalimIlsPayload(100000, 600));
    expect(result.transactions).toHaveLength(1);
  });

  it('accepts a poalim-ils row without the optional uploaded fields', () => {
    const { formattedValueDate: _a, comment: _b, pfmDetails: _c, ...row } = makePoalimIlsTransaction();
    const result = validatePayload('poalim-ils', {
      transactions: [row],
      retrievalTransactionData: { accountNumber: 100000, branchNumber: 600, bankNumber: 12 },
    });
    expect(result.transactions).toHaveLength(1);
  });

  it('rejects a poalim-ils row without a field the server requires', () => {
    const { textCode: _omitted, ...row } = makePoalimIlsTransaction();
    expect(() =>
      validatePayload('poalim-ils', {
        transactions: [row],
        retrievalTransactionData: { accountNumber: 100000, branchNumber: 600, bankNumber: 12 },
      }),
    ).toThrow(PayloadValidationError);
  });

  it('accepts a poalim-ils payload with extra fields (passthrough)', () => {
    const result = validatePayload('poalim-ils', {
      transactions: [],
      retrievalTransactionData: { accountNumber: 1, branchNumber: 2, bankNumber: 12 },
      unknownField: 'should be kept',
    });
    expect((result as Record<string, unknown>)['unknownField']).toBe('should be kept');
  });

  it('accepts a minimal poalim-foreign payload', () => {
    const result = validatePayload('poalim-foreign', {
      balancesAndLimitsDataList: [
        {
          currencySwiftCode: 'USD',
          currencyCode: 1,
          transactions: [],
        },
      ],
    });
    expect(result.balancesAndLimitsDataList).toHaveLength(1);
  });

  // Synthetic: a personal-view row, without the fields only the business view sends.
  const FOREIGN_ROW = {
    activityDescription: 'Placeholder transfer',
    activityTypeCode: 1,
    contraCurrencyCode: 19,
    currencyLongDescription: 'Placeholder dollar',
    currencyRate: 3.5,
    currencySwiftCode: 'USD',
    currentBalance: 1000,
    eventActivityTypeCode: 1,
    eventAmount: 100,
    eventNumber: 1,
    executingDate: 20260101,
    formattedExecutingDate: '2026-01-01T00:00:00.000Z',
    originalSystemId: 1,
    rateFixingCode: 0,
    rateFixingShortDescription: 'Placeholder',
    referenceCatenatedNumber: 0,
    referenceNumber: 10000,
    transactionType: 'REGULAR',
    validityDate: 20260101,
    valueDate: 20260101,
  };

  it('accepts a poalim-foreign row without the business-only fields', () => {
    const result = validatePayload('poalim-foreign', {
      balancesAndLimitsDataList: [{ currencyCode: 19, transactions: [FOREIGN_ROW] }],
    });
    expect(result.balancesAndLimitsDataList[0]!.transactions).toHaveLength(1);
  });

  it('rejects a poalim-foreign row without a field the server requires', () => {
    const { eventNumber: _omitted, ...row } = FOREIGN_ROW;
    expect(() =>
      validatePayload('poalim-foreign', {
        balancesAndLimitsDataList: [{ currencyCode: 19, transactions: [row] }],
      }),
    ).toThrow(PayloadValidationError);
  });

  it('accepts a minimal poalim-swift payload', () => {
    const result = validatePayload('poalim-swift', { swiftsList: [] });
    expect(result.swiftsList).toHaveLength(0);
  });

  const SWIFT_ITEM = {
    startDate: 20260101,
    swiftStatusCode: '0Y',
    amount: 100,
    currencyCodeCatenatedKey: '19',
    chargePartyName: 'EXAMPLE PAYER',
    referenceNumber: 'REF0000000001',
    transferCatenatedId: '0000000000000001',
    dataOriginCode: 1,
    documentTypeCode: 1,
  };

  it('accepts a poalim-swift row without the optional uploaded fields', () => {
    const result = validatePayload('poalim-swift', { swiftsList: [SWIFT_ITEM] });
    expect(result.swiftsList).toHaveLength(1);
  });

  it('rejects a poalim-swift row that cannot address its details', () => {
    const { dataOriginCode: _omitted, ...row } = SWIFT_ITEM;
    expect(() => validatePayload('poalim-swift', { swiftsList: [row] })).toThrow(
      PayloadValidationError,
    );
  });

  const TRANSFER_ORDER = {
    orderNumber: 101,
    beneficiaryEnglishName: 'Example Supplier GmbH',
    referenceNumber: 'EXAMPLE SUPPLIER 1',
    eventAmount: 1000,
    currencySwiftCode: 'EUR',
    foreignTradeEventStatusCode: '06',
  };

  // The server overwrites a stored order with these: they may be null, but must be there.
  const NULL_ORDER_FIELDS = {
    foreignTradeEventStatusDesc: null,
    foreignTradeTransferEssenceDescription: null,
    foreignTradeBankId: null,
    formattedLastUpdatingDateTime: null,
  };

  it('accepts a poalim-transfer-orders row whose overwritten fields are null', () => {
    const result = validatePayload('poalim-transfer-orders', {
      transfersStatus: [{ ...TRANSFER_ORDER, ...NULL_ORDER_FIELDS }],
    });
    expect(result.transfersStatus).toHaveLength(1);
  });

  it.each(Object.keys(NULL_ORDER_FIELDS))(
    'rejects a poalim-transfer-orders row whose overwritten %s is missing (renamed)',
    field => {
      const row: Record<string, unknown> = { ...TRANSFER_ORDER, ...NULL_ORDER_FIELDS };
      delete row[field];
      expect(() => validatePayload('poalim-transfer-orders', { transfersStatus: [row] })).toThrow(
        PayloadValidationError,
      );
    },
  );

  it('rejects a poalim-transfer-orders row without its order number', () => {
    const { orderNumber: _omitted, ...row } = { ...TRANSFER_ORDER, ...NULL_ORDER_FIELDS };
    expect(() => validatePayload('poalim-transfer-orders', { transfersStatus: [row] })).toThrow(
      PayloadValidationError,
    );
  });

  // The server overwrites a stored beneficiary with these: they may be null, but must be there.
  const NULL_BENEFICIARY_FIELDS = {
    foreignTradeBeneficiaryExtensionId: null,
    beneficiaryTypeCode: null,
    beneficiaryTypeDescription: null,
    beneficiaryCorporationRelationshipTypeCode: null,
    beneficiaryCorporationRelationshipTypeDesc: null,
    beneficiaryEnglishCountryDescription: null,
    accountNumber: null,
    englishBankName: null,
    catenatedSwiftBankCode: null,
    foreignTradeBankId: null,
    bankEnglishCountryDescription: null,
    lastTransferDate: null,
  };
  const BENEFICIARY = {
    foreignTradeBeneficiaryId: '000123',
    beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
    ...NULL_BENEFICIARY_FIELDS,
  };

  it('accepts a poalim-transfer-beneficiaries row with only its id and name set', () => {
    const result = validatePayload('poalim-transfer-beneficiaries', {
      beneficiariesData: [BENEFICIARY],
    });
    expect(result.beneficiariesData).toHaveLength(1);
  });

  it.each(Object.keys(NULL_BENEFICIARY_FIELDS))(
    'rejects a poalim-transfer-beneficiaries row whose overwritten %s is missing (renamed)',
    field => {
      const row: Record<string, unknown> = { ...BENEFICIARY };
      delete row[field];
      expect(() =>
        validatePayload('poalim-transfer-beneficiaries', { beneficiariesData: [row] }),
      ).toThrow(PayloadValidationError);
    },
  );

  it('rejects a poalim-transfer-beneficiaries row with an empty id', () => {
    expect(() =>
      validatePayload('poalim-transfer-beneficiaries', {
        beneficiariesData: [{ ...BENEFICIARY, foreignTradeBeneficiaryId: '' }],
      }),
    ).toThrow(PayloadValidationError);
  });

  // The server overwrites a stored event with these: they may be null, but must be there.
  const NULL_TAX_EVENT_FIELDS = {
    formattedExecutingDate: null,
    shortProductName: null,
    taxActionTypeDescription: null,
    debitCurrencyShortedDescription: null,
    additionalInformationExistenceSwitch: null,
  };
  const TAX_EVENT = {
    eventSerialNumber: 1,
    executingDate: 20260101,
    actionTypeDescription: 'משיכה',
    taxEventAmount: 10,
    debitAmount: 2.5,
    crditAmount: 0,
    ...NULL_TAX_EVENT_FIELDS,
  };

  it('accepts a poalim-deposits-tax-events row whose overwritten fields are null', () => {
    const result = validatePayload('poalim-deposits-tax-events', {
      savingsAndCurrentProductsTaxEvents: [TAX_EVENT],
    });
    expect(result.savingsAndCurrentProductsTaxEvents).toHaveLength(1);
  });

  it.each(Object.keys(NULL_TAX_EVENT_FIELDS))(
    'rejects a poalim-deposits-tax-events row whose overwritten %s is missing (renamed)',
    field => {
      const row: Record<string, unknown> = { ...TAX_EVENT };
      delete row[field];
      expect(() =>
        validatePayload('poalim-deposits-tax-events', { savingsAndCurrentProductsTaxEvents: [row] }),
      ).toThrow(PayloadValidationError);
    },
  );

  it('rejects a poalim-deposits-tax-events row without its amount', () => {
    const { taxEventAmount: _omitted, ...row } = TAX_EVENT;
    expect(() =>
      validatePayload('poalim-deposits-tax-events', { savingsAndCurrentProductsTaxEvents: [row] }),
    ).toThrow(PayloadValidationError);
  });

  it('accepts a minimal poalim-securities-info payload', () => {
    const result = validatePayload('poalim-securities-info', {
      View: { Meta: { '-AsOfDate': '2024-01-15T10:00:00.000+02:00', Security: [] } },
    });
    expect(result.View.Meta.Security).toHaveLength(0);
  });

  it('accepts a poalim-securities-info payload alongside unmodelled View siblings', () => {
    const result = validatePayload('poalim-securities-info', {
      View: {
        Account: { OnlineValue: 1 },
        Orders: { Rezef: { Order: [] } },
        Meta: {
          '-AsOfDate': '2024-01-15T10:00:00.000+02:00',
          Security: [
            {
              '-Key': '1234567',
              EngName: 'Example Corp',
              HebName: 'אקזמפל',
              ItemType: 'Equity',
              IsEtf: false,
              IsForeign: true,
              CurrencyCode: 'USD',
              Exchange: 'NYQ',
              EquityType: 1,
              AllowedOrderDirection: 'BuyAndSell',
              EquitySubType: 1,
              EngSymbol: 'EXMP',
              HebSymbol: 'EXMP',
              Symbol: 'EXMP',
              ExpirationDate: null,
              StockType: 'Equity',
              CreationEquityNum: null,
              ContractType: null,
            },
          ],
        },
      },
    });
    expect(result.View.Meta.Security[0]?.['-Key']).toBe('1234567');
  });

  it('defaults a missing Security array to [] (account with no portfolio)', () => {
    const result = validatePayload('poalim-securities-info', {
      View: { Meta: { '-AsOfDate': '2024-01-15T10:00:00.000+02:00' } },
    });
    expect(result.View.Meta.Security).toEqual([]);
  });

  it('rejects a poalim-securities-info payload with no Meta', () => {
    expect(() => validatePayload('poalim-securities-info', { View: { Account: {} } })).toThrow();
  });

  // Every field the vars mapper reads must be asserted; a `.loose()` gap would
  // type it `unknown` and ship it to the mutation unchecked.
  it.each([
    'IsEtf',
    'AllowedOrderDirection',
    'EngSymbol',
    'HebSymbol',
    'Symbol',
    'ExpirationDate',
    'StockType',
    'CreationEquityNum',
    'ContractType',
  ])('rejects a poalim-securities-info security missing %s', field => {
    const security: Record<string, unknown> = {
      '-Key': '1234567',
      EngName: 'Example Corp',
      HebName: 'אקזמפל',
      ItemType: 'Equity',
      IsEtf: false,
      IsForeign: true,
      CurrencyCode: 'USD',
      Exchange: 'NYQ',
      EquityType: 1,
      AllowedOrderDirection: 'BuyAndSell',
      EquitySubType: 1,
      EngSymbol: 'EXMP',
      HebSymbol: 'EXMP',
      Symbol: 'EXMP',
      ExpirationDate: null,
      StockType: 'Equity',
      CreationEquityNum: null,
      ContractType: null,
    };
    delete security[field];
    expect(() =>
      validatePayload('poalim-securities-info', {
        View: { Meta: { '-AsOfDate': '2024-01-15T10:00:00.000+02:00', Security: [security] } },
      }),
    ).toThrow();
  });

  it('accepts a minimal poalim-securities-transactions payload', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: { PageState: 'ZXhhbXBsZQ==', Execution: [] },
    });
    expect(result.Account.Execution).toHaveLength(0);
  });

  it('defaults a missing Execution array to [] (no activity in range)', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: { PageState: 'ZXhhbXBsZQ==' },
    });
    expect(result.Account.Execution).toEqual([]);
  });

  it('rejects a poalim-securities-transactions payload whose Execution list was renamed', () => {
    expect(() =>
      validatePayload('poalim-securities-transactions', {
        Account: { PageState: null, Executions: [] },
      }),
    ).toThrow(PayloadValidationError);
  });

  it('rejects a poalim-deposits-tax-events payload whose events list was renamed', () => {
    expect(() =>
      validatePayload('poalim-deposits-tax-events', { messages: [], savingsTaxEvents: [] }),
    ).toThrow(PayloadValidationError);
  });

  it('defaults a poalim-deposits-tax-events payload with only messages to no events', () => {
    const result = validatePayload('poalim-deposits-tax-events', { messages: [] });
    expect(result.savingsAndCurrentProductsTaxEvents).toEqual([]);
  });

  it('rejects a poalim-securities-transactions payload with no Account', () => {
    expect(() => validatePayload('poalim-securities-transactions', { View: {} })).toThrow();
  });

  it('accepts a well-formed execution', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: { Execution: [MINIMAL_EXECUTION] },
    });
    expect(result.Account.Execution).toHaveLength(1);
  });

  it('accepts an execution carrying ValidityDate', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: {
        Execution: [{ ...MINIMAL_EXECUTION, ValidityDate: '2024-01-31T00:00:00.0000000+02:00' }],
      },
    });
    expect(result.Account.Execution).toHaveLength(1);
  });

  // The fields the server requires must be set. Every other uploaded field may be null, but must
  // be there: the server overwrites a stored execution with it (or keys the row on it), so a key
  // the bank renamed would null stored data. `Branch` and `Account` are not uploaded.
  const REQUIRED_EXECUTION_FIELDS = ['Security', 'TradeDate', 'TradeType', 'TransactionType'];
  const UNUPLOADED_EXECUTION_FIELDS = ['Branch', 'Account'];
  const OVERWRITTEN_EXECUTION_FIELDS = Object.keys(MINIMAL_EXECUTION).filter(
    field =>
      !REQUIRED_EXECUTION_FIELDS.includes(field) && !UNUPLOADED_EXECUTION_FIELDS.includes(field),
  );

  it.each(REQUIRED_EXECUTION_FIELDS)(
    'rejects a poalim-securities-transactions execution missing %s',
    field => {
      const execution: Record<string, unknown> = { ...MINIMAL_EXECUTION };
      delete execution[field];
      expect(() =>
        validatePayload('poalim-securities-transactions', { Account: { Execution: [execution] } }),
      ).toThrow(PayloadValidationError);
    },
  );

  it.each(OVERWRITTEN_EXECUTION_FIELDS)(
    'rejects a poalim-securities-transactions execution whose %s is missing (renamed)',
    field => {
      const execution: Record<string, unknown> = { ...MINIMAL_EXECUTION };
      delete execution[field];
      expect(() =>
        validatePayload('poalim-securities-transactions', { Account: { Execution: [execution] } }),
      ).toThrow(PayloadValidationError);
    },
  );

  it.each(OVERWRITTEN_EXECUTION_FIELDS)(
    'accepts a poalim-securities-transactions execution whose %s is null',
    field => {
      const execution: Record<string, unknown> = { ...MINIMAL_EXECUTION, [field]: null };
      // The payment block is checked as a whole: null it whole
      if (['PaymentType', 'PaymentDate', 'ExDate'].includes(field)) {
        execution['PaymentType'] = null;
        execution['PaymentDate'] = null;
        execution['ExDate'] = null;
      }
      const result = validatePayload('poalim-securities-transactions', {
        Account: { Execution: [execution] },
      });
      expect(result.Account.Execution).toHaveLength(1);
    },
  );

  it.each(UNUPLOADED_EXECUTION_FIELDS)(
    'accepts a poalim-securities-transactions execution missing %s, which is not uploaded',
    field => {
      const execution: Record<string, unknown> = { ...MINIMAL_EXECUTION };
      delete execution[field];
      const result = validatePayload('poalim-securities-transactions', {
        Account: { Execution: [execution] },
      });
      expect(result.Account.Execution).toHaveLength(1);
    },
  );

  // The scraper reports these against its strict schema; the upload still takes them.
  it.each([
    ['an unmodelled field', { SomeNewBankField: 1 }],
    [
      'an unknown currency',
      { TradeCurrency: 'פרנק שוויצרי', SettlementCurrency: 'פרנק שוויצרי' },
    ],
    ['an unknown transaction type', { TransactionType: 'העברה' }],
    ['a malformed ISIN', { ISIN: 'US123' }],
    ['a negative quantity', { NV: -1 }],
    ['a value the bank only ever sends as null', { OrderType: 'LIMIT' }],
    ['a trade type contradicting the transaction type', { TradeType: 'מכירה' }],
    ['a cancelled flag with no cancel date', { IsCancelTransaction: 'כן' }],
  ])('accepts %s', (_label, overrides) => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: { Execution: [{ ...MINIMAL_EXECUTION, ...overrides }] },
    });
    expect(result.Account.Execution).toHaveLength(1);
  });

  it.each([
    ['a timestamp without its time', { TradeDate: '2024-01-15' }],
    ['a timestamp on no calendar day', { ValueDate: '2024-02-30T00:00:00.0000000+02:00' }],
    ['a number sent as text', { NV: '10' }],
    ['a half-filled payment block', { PaymentType: 'דיבידנד', PaymentDate: null }],
    ['an empty security number', { Security: '' }],
  ])('rejects %s', (_label, overrides) => {
    expect(() =>
      validatePayload('poalim-securities-transactions', {
        Account: { Execution: [{ ...MINIMAL_EXECUTION, ...overrides }] },
      }),
    ).toThrow(PayloadValidationError);
  });

  // Non-US listings are quoted in their own currency, spelled out in Hebrew.
  it.each(['אירו', 'לירה שטרלינג', 'ין יפני'])('accepts an execution priced in %s', currency => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: {
        Execution: [
          {
            ...MINIMAL_EXECUTION,
            IssueCurrency: currency,
            TradeCurrency: currency,
            SettlementCurrency: currency,
            ISIN: 'GB0000000001',
            SymbolOSI: 'EXMP LN',
            IssuerCountry: 'אנגליה',
            IssuerCountryCode: 'GB',
            IssuerExchange: 'LSE',
            ExchangeCountry: 'אנגליה',
            IsUSEquity: 'לא',
          },
        ],
      },
    });
    expect(result.Account.Execution[0]?.TradeCurrency).toBe(currency);
  });

  it('accepts a TASE-listed share with a 6-digit security number', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: {
        Execution: [{ ...MINIMAL_EXECUTION, Security: '123456', SecurityGroup: 'מניות' }],
      },
    });
    expect(result.Account.Execution[0]?.SecurityGroup).toBe('מניות');
  });

  it('accepts a buy filed under the catch-all "אחר" on a non-tradable equity ETF', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: {
        Execution: [
          {
            ...MINIMAL_EXECUTION,
            TransactionType: 'אחר',
            TradeType: 'קניה',
            SecurityGroup: 'תעודות סל מניתיות',
            IsTradable: 'לא סחיר',
          },
        ],
      },
    });
    expect(result.Account.Execution[0]?.TransactionType).toBe('אחר');
  });

  it('accepts a consolidation / capital reduction corporate action', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: {
        Execution: [
          {
            ...MINIMAL_EXECUTION,
            TransactionType: 'תשלומים ואירועי חברה',
            TradeType: 'הטבה חלוקת מניות',
            PaymentType: 'איחוד/הפחתת הון',
            PaymentDate: '2026-10-12T00:00:00.0000000+03:00',
            ExDate: '2026-10-12T00:00:00.0000000+03:00',
            NV: 0,
            TradePrice: 0,
          },
        ],
      },
    });
    expect(result.Account.Execution[0]?.PaymentType).toBe('איחוד/הפחתת הון');
  });

  it('accepts a two-sided deposit transfer under the העברות category', () => {
    const result = validatePayload('poalim-securities-transactions', {
      Account: {
        Execution: [
          {
            ...MINIMAL_EXECUTION,
            TransactionType: 'העברות',
            TradeType: 'העברה לחובת הפקדון (דו צדדית)',
            NV: 0,
            TradePrice: 0,
          },
        ],
      },
    });
    expect(result.Account.Execution).toHaveLength(1);
  });

  it('reports the failing field', () => {
    try {
      validatePayload('poalim-securities-transactions', {
        Account: { Execution: [{ ...MINIMAL_EXECUTION, TradeDate: '2024-01-15' }] },
      });
      expect.unreachable('expected the payload to be rejected');
    } catch (error) {
      const { message } = error as PayloadValidationError;
      expect(message).toContain('poalim-securities-transactions');
      expect(message).toContain('TradeDate');
      expect(message).toContain('not a Poalim timestamp');
    }
  });

  it('caps a long issue list instead of dumping every row', () => {
    const executions = Array.from({ length: 15 }, () => ({ ...MINIMAL_EXECUTION, NV: '1' }));
    try {
      validatePayload('poalim-securities-transactions', { Account: { Execution: executions } });
      expect.unreachable('expected the payload to be rejected');
    } catch (error) {
      const { message } = error as PayloadValidationError;
      expect(message).toContain('15 issues');
      expect(message).toContain('…and 5 more.');
    }
  });

  it('accepts a minimal isracard payload', () => {
    const result = validatePayload('isracard', {
      Header: { Status: '1', Message: null },
      CardsTransactionsListBean: {
        cardNumberList: ['012345'],
        Index0: { '@AllCards': 'AllCards', CurrentCardTransactions: [] },
      },
    });
    expect(result.Header.Status).toBe('1');
  });

  it('accepts amex with the same shape as isracard', () => {
    const result = validatePayload('amex', {
      Header: { Status: '1', Message: null },
      CardsTransactionsListBean: {
        cardNumberList: ['343434'],
        Index0: { '@AllCards': 'AllCards', CurrentCardTransactions: [] },
      },
    });
    expect(result.Header.Status).toBe('1');
  });

  it('accepts a minimal cal payload', () => {
    const result = validatePayload('cal', [
      { card: '1234', month: '2024-01', transactions: [] },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]!.card).toBe('1234');
  });

  it('accepts a minimal discount payload', () => {
    const result = validatePayload('discount', [
      { accountNumber: 'ACC-001', month: '2024-01', balance: 5000, transactions: [] },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]!.accountNumber).toBe('ACC-001');
    expect(result[0]!.balance).toBe(5000);
  });

  it('accepts a minimal max payload', () => {
    const result = validatePayload('max', [{ accountNumber: '1234', txns: [] }]);
    expect(result).toHaveLength(1);
    expect(result[0]!.accountNumber).toBe('1234');
  });

  it('accepts an empty max payload', () => {
    const result = validatePayload('max', []);
    expect(result).toEqual([]);
  });
});

describe('validatePayload — invalid fixtures', () => {
  it('throws PayloadValidationError for wrong transactions type in poalim-ils', () => {
    expect(() =>
      validatePayload('poalim-ils', {
        transactions: 'not-an-array',
        retrievalTransactionData: { accountNumber: 1, branchNumber: 2, bankNumber: 12 },
      }),
    ).toThrow(PayloadValidationError);
  });

  it('error message includes the payload type', () => {
    try {
      validatePayload('poalim-ils', { transactions: 42 });
    } catch (e) {
      expect(e).toBeInstanceOf(PayloadValidationError);
      expect((e as PayloadValidationError).message).toContain('poalim-ils');
      expect((e as PayloadValidationError).payloadType).toBe('poalim-ils');
    }
  });

  it('throws for missing required field in discount payload', () => {
    expect(() =>
      validatePayload('discount', [
        { accountNumber: 'ACC-001', month: '2024-01' }, // missing balance and transactions
      ]),
    ).toThrow(PayloadValidationError);
  });

  it('throws for invalid transaction type in poalim-ils', () => {
    expect(() =>
      validatePayload('poalim-ils', {
        transactions: [
          {
            activityDescription: 'X',
            activityTypeCode: 1,
            eventAmount: 100,
            eventDate: 20240101,
            serialNumber: 1,
            transactionType: 'INVALID_TYPE',
            currentBalance: 5000,
            referenceNumber: 1,
          },
        ],
        retrievalTransactionData: { accountNumber: 1, branchNumber: 2, bankNumber: 12 },
      }),
    ).toThrow(PayloadValidationError);
  });
});

describe('runner integration — task-error on PayloadValidationError', () => {
  afterEach(() => {
    _resetRunState();
  });

  it('emits task-error (not a crash) when validatePayload throws inside run()', async () => {
    const events: ServerMessage[] = [];

    const task: ScrapeTask = {
      sourceId: 'bad-src',
      nickname: 'bad-src',
      type: 'poalim',
      run: async () => {
        // Deliberately pass invalid data to trigger PayloadValidationError
        validatePayload('poalim-ils', { transactions: 'not-an-array' });
        return {
          inserted: 0,
          skipped: 0,
          insertedIds: [],
          insertedTransactions: [],
          changedTransactions: [],
          businesses: [],
        };
      },
    };

    await startRun([task], false, msg => events.push(msg));

    const taskError = events.find(e => e.type === 'task-error');
    expect(taskError).toBeTruthy();
    expect((taskError as { sourceId: string }).sourceId).toBe('bad-src');
    expect(events.at(-1)).toMatchObject({ type: 'run-complete', totalInserted: 0, totalSkipped: 0 });
  });
});
