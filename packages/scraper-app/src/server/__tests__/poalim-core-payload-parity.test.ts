import type { z } from 'zod';
import { describe, expect, it } from 'vitest';
import {
  HapoalimDepositsTaxCollectionCoreSchema,
  HapoalimForeignTransactionsCoreSchema,
  HapoalimForeignTransferBeneficiariesCoreSchema,
  HapoalimForeignTransferOrdersCoreSchema,
  HapoalimILSTransactionsCoreSchema,
  HapoalimSecuritiesTransactionsCoreSchema,
  SwiftTransactionsCoreSchema,
} from '@accounter/modern-poalim-scraper';
import { PayloadValidationError, validatePayload, type PayloadType } from '../validate-payload.js';
import { makePoalimIlsTransaction } from './fixtures/poalim.js';

/**
 * Each payload schema is a copy of a scraper core schema: the scraper decides with the core
 * whether a response is usable, and the upload checks the same data with the copy. The two must
 * give the same verdict on the same data, or usable data would be refused on upload (or unusable
 * data let through). Synthetic fixtures only — never lifted from a real bank capture.
 */

const RETRIEVAL = { accountNumber: 100_000, branchNumber: 600, bankNumber: 12 };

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
  executingDate: 20_260_101,
  formattedExecutingDate: '2026-01-01T00:00:00.000Z',
  originalSystemId: 1,
  rateFixingCode: 0,
  rateFixingShortDescription: 'Placeholder',
  referenceCatenatedNumber: 0,
  referenceNumber: 10_000,
  transactionType: 'REGULAR',
  validityDate: 20_260_101,
  valueDate: 20_260_101,
};

const SWIFT_ITEM = {
  startDate: 20_260_101,
  swiftStatusCode: '0Y',
  amount: 100,
  currencyCodeCatenatedKey: '19',
  chargePartyName: 'EXAMPLE PAYER',
  referenceNumber: 'REF0000000001',
  transferCatenatedId: '0000000000000001',
  dataOriginCode: 1,
  documentTypeCode: 1,
};

const ORDER = {
  orderNumber: 101,
  beneficiaryEnglishName: 'Example Supplier GmbH',
  referenceNumber: 'EXAMPLE SUPPLIER 1',
  eventAmount: 1000,
  currencySwiftCode: 'EUR',
  foreignTradeEventStatusCode: '06',
  foreignTradeEventStatusDesc: null,
  foreignTradeTransferEssenceDescription: null,
  foreignTradeBankId: 'EXMPDEFF',
  formattedLastUpdatingDateTime: null,
};

const BENEFICIARY = {
  foreignTradeBeneficiaryId: '000123',
  beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
  foreignTradeBeneficiaryExtensionId: null,
  beneficiaryTypeCode: null,
  beneficiaryTypeDescription: null,
  beneficiaryCorporationRelationshipTypeCode: null,
  beneficiaryCorporationRelationshipTypeDesc: null,
  beneficiaryEnglishCountryDescription: null,
  accountNumber: 'DE00000000000000000000',
  englishBankName: null,
  catenatedSwiftBankCode: null,
  foreignTradeBankId: null,
  bankEnglishCountryDescription: null,
  lastTransferDate: null,
};

const TAX_EVENT = {
  eventSerialNumber: 1,
  executingDate: 20_260_101,
  actionTypeDescription: 'משיכה',
  taxEventAmount: 10,
  debitAmount: 2.5,
  crditAmount: 0,
  formattedExecutingDate: null,
  shortProductName: 'PLACEHOLDER',
  taxActionTypeDescription: null,
  debitCurrencyShortedDescription: null,
  additionalInformationExistenceSwitch: null,
};

/** Every key the upload reads off an execution: the four the server requires, the rest null. */
const EXECUTION: Record<string, unknown> = {
  Security: '99000001',
  TradeDate: '2026-01-05T00:00:00.0000000+02:00',
  TradeType: 'קניה',
  TransactionType: 'קניה',
  ...Object.fromEntries(
    [
      'ValueDate',
      'SettlementDate',
      'PaymentDate',
      'ExDate',
      'CancelDate',
      'ExecutionDate',
      'LastTranactionDate',
      'PaymentType',
      'NV',
      'TradePrice',
      'NetValueTradeCurrency',
      'AccountName',
      'ExecutingBranch',
      'FinancialAccountBranch',
      'FinancialAccountNumber',
      'ISIN',
      'Symbol',
      'SymbolOSI',
      'EngName',
      'HebName',
      'EngNameFull',
      'HebNameFull',
      'SecurityGroup',
      'SecuritySubGroup',
      'IssueCurrency',
      'IssuerCountry',
      'IssuerCountryCode',
      'IssuerExchange',
      'ExchangeCountry',
      'IsTradable',
      'IsUSEquity',
      'IsJumbo',
      'ImpliedAssetMult',
      'ExpiryDate',
      'TradeCurrency',
      'SettlementCurrency',
      'CommissionsCurrency',
      'PaymentCurrency',
      'TradeGrossValueTradeCurrency',
      'TradeGrossValueNIS',
      'NetValueNIS',
      'NetValueSettlementCurrency',
      'SettlementPrice',
      'TradeCommissionPercent',
      'TradeCommissionValueNIS',
      'TradeCommissionValueTradeCurrency',
      'AgentCommissionValueTradeCurrency',
      'ManagementFeesPercent',
      'ManagementFeesValueNIS',
      'ManagementFeesValueTradeCurrency',
      'IsraeTaxValue',
      'IsraelTaxPercent',
      'IsraelTaxValueByPaymentsSettlementCurrency',
      'ForeignTaxPercent',
      'ForeignTaxValueSettlementCurrency',
      'CapitalTaxPercent',
      'CapitalTaxValueSettlementCurrency',
      'PostDeductionTaxValueNIS',
      'PreviousActionsDeductions',
      'PostActionDeductionBalance',
      'NominalProfitLossNIS',
      'NominalProfitLossLinkage',
      'RealProfitLossNIS',
      'AccumulatedInterest',
      'FundPlusAccumulatedInerestValue',
      'PeymentPecentage',
      'PaymentLinkingValue',
      'ExDateBalance',
      'IssueCurrencyToTradeCurrencyRate',
      'TradeCurrnecyRate',
      'PersonalCurrencyRate',
      'PaymentName',
      'OrderOrigin',
      'OrderType',
      'OrderSubject',
      'OrderedNV',
      'ExecutedNV',
      'OrderedValue',
      'IsCancelTransaction',
    ].map(key => [key, null]),
  ),
};

/** An execution with every key the upload reads filled, so a wrong value is checked by type. */
const FILLED_EXECUTION: Record<string, unknown> = {
  ...EXECUTION,
  ValueDate: '2026-01-07T00:00:00.0000000+02:00',
  SettlementDate: '2026-01-07T00:00:00.0000000+02:00',
  ExecutionDate: '0001-01-01T00:00:00.0000000',
  LastTranactionDate: '2026-01-05T00:00:00.0000000+02:00',
  NV: 10,
  TradePrice: 100,
  NetValueTradeCurrency: -1000,
  ISIN: 'XX0000000001',
  Symbol: 'EXMP',
  EngName: 'EXAMPLE CORP',
  HebName: 'דוגמה',
  TradeCurrency: 'דולר',
  IsJumbo: false,
  TradeGrossValueNIS: 3500,
  NetValueNIS: -3500,
  PersonalCurrencyRate: -1,
};

/** A copy of `row` with `key` taken out: a field the bank renamed or dropped. */
function without(row: Record<string, unknown>, key: string): Record<string, unknown> {
  const { [key]: _removed, ...rest } = row;
  return rest;
}

const ilsRow = makePoalimIlsTransaction() as unknown as Record<string, unknown>;

/** One object of a fixture, and how to build a response around a changed copy of it. */
type Part = {
  name: string;
  row: Record<string, unknown>;
  place: (row: Record<string, unknown>) => unknown;
};

type Case = {
  type: PayloadType;
  core: z.ZodType;
  valid: unknown;
  changed: unknown;
  unreadable: Record<string, unknown>;
  /** Every object of the valid response whose keys are changed one at a time. */
  parts: Part[];
};

const CASES: Case[] = [
  {
    type: 'poalim-ils',
    core: HapoalimILSTransactionsCoreSchema,
    valid: { transactions: [ilsRow], retrievalTransactionData: RETRIEVAL },
    changed: { transactions: [{ ...ilsRow, newField: 1 }], retrievalTransactionData: RETRIEVAL },
    unreadable: {
      'a field the server requires is missing': {
        transactions: [without(ilsRow, 'textCode')],
        retrievalTransactionData: RETRIEVAL,
      },
      'the list is not a list': { transactions: 'x', retrievalTransactionData: RETRIEVAL },
    },
    parts: [
      {
        name: 'transaction',
        row: ilsRow,
        place: row => ({ transactions: [row], retrievalTransactionData: RETRIEVAL }),
      },
      {
        name: 'retrieval data',
        row: RETRIEVAL,
        place: row => ({ transactions: [ilsRow], retrievalTransactionData: row }),
      },
    ],
  },
  {
    type: 'poalim-foreign',
    core: HapoalimForeignTransactionsCoreSchema,
    valid: { balancesAndLimitsDataList: [{ currencyCode: 19, transactions: [FOREIGN_ROW] }] },
    changed: {
      balancesAndLimitsDataList: [
        { currencyCode: 19, transactions: [{ ...FOREIGN_ROW, newField: 1 }], newBlock: {} },
      ],
    },
    unreadable: {
      'a field the server requires is missing': {
        balancesAndLimitsDataList: [
          { currencyCode: 19, transactions: [without(FOREIGN_ROW, 'eventNumber')] },
        ],
      },
    },
    parts: [
      {
        name: 'transaction',
        row: FOREIGN_ROW,
        place: row => ({ balancesAndLimitsDataList: [{ currencyCode: 19, transactions: [row] }] }),
      },
      {
        name: 'currency',
        row: { currencyCode: 19, transactions: [FOREIGN_ROW] },
        place: row => ({ balancesAndLimitsDataList: [row] }),
      },
    ],
  },
  {
    type: 'poalim-swift',
    core: SwiftTransactionsCoreSchema,
    valid: { swiftsList: [SWIFT_ITEM] },
    changed: { swiftsList: [{ ...SWIFT_ITEM, swiftStatusCode: '9Z', newField: 1 }] },
    unreadable: {
      'a transfer cannot address its details': {
        swiftsList: [without(SWIFT_ITEM, 'dataOriginCode')],
      },
    },
    parts: [{ name: 'transfer', row: SWIFT_ITEM, place: row => ({ swiftsList: [row] }) }],
  },
  {
    type: 'poalim-transfer-orders',
    core: HapoalimForeignTransferOrdersCoreSchema,
    valid: { transfersStatus: [ORDER] },
    changed: { transfersStatus: [{ ...ORDER, newField: 1 }] },
    unreadable: {
      'a field the server requires is missing': {
        transfersStatus: [without(ORDER, 'orderNumber')],
      },
      'a field the server overwrites is renamed': {
        transfersStatus: [without(ORDER, 'foreignTradeBankId')],
      },
    },
    parts: [{ name: 'order', row: ORDER, place: row => ({ transfersStatus: [row] }) }],
  },
  {
    type: 'poalim-transfer-beneficiaries',
    core: HapoalimForeignTransferBeneficiariesCoreSchema,
    valid: { beneficiariesData: [BENEFICIARY] },
    changed: { beneficiariesData: [{ ...BENEFICIARY, newField: 1 }] },
    unreadable: {
      'the id is empty': { beneficiariesData: [{ ...BENEFICIARY, foreignTradeBeneficiaryId: '' }] },
      'a field the server overwrites is renamed': {
        beneficiariesData: [without(BENEFICIARY, 'accountNumber')],
      },
    },
    parts: [
      { name: 'beneficiary', row: BENEFICIARY, place: row => ({ beneficiariesData: [row] }) },
    ],
  },
  {
    type: 'poalim-deposits-tax-events',
    core: HapoalimDepositsTaxCollectionCoreSchema,
    valid: { savingsAndCurrentProductsTaxEvents: [TAX_EVENT] },
    changed: { savingsAndCurrentProductsTaxEvents: [{ ...TAX_EVENT, newField: 1 }], messages: [] },
    unreadable: {
      'a field the server requires is missing': {
        savingsAndCurrentProductsTaxEvents: [without(TAX_EVENT, 'taxEventAmount')],
      },
      'a field the server overwrites is renamed': {
        savingsAndCurrentProductsTaxEvents: [without(TAX_EVENT, 'shortProductName')],
      },
      'the list is renamed': { messages: [], savingsTaxEvents: [TAX_EVENT] },
    },
    parts: [
      {
        name: 'tax event',
        row: TAX_EVENT,
        place: row => ({ savingsAndCurrentProductsTaxEvents: [row] }),
      },
    ],
  },
  {
    type: 'poalim-securities-transactions',
    core: HapoalimSecuritiesTransactionsCoreSchema,
    valid: { Account: { Execution: [EXECUTION], PageState: null } },
    changed: {
      Account: { Execution: [{ ...EXECUTION, TradeType: 'סוג חדש', newField: 1 }], PageState: null },
    },
    unreadable: {
      'a field the server requires is missing': {
        Account: { Execution: [without(EXECUTION, 'TradeType')] },
      },
      'a field the server overwrites is renamed': {
        Account: { Execution: [without(EXECUTION, 'ISIN')] },
      },
      'a timestamp is not a calendar date': {
        Account: { Execution: [{ ...EXECUTION, TradeDate: '2026-02-30T00:00:00.0000000+02:00' }] },
      },
      'the list is renamed': { Account: { Executions: [EXECUTION], PageState: null } },
    },
    parts: [
      {
        name: 'execution',
        row: EXECUTION,
        place: row => ({ Account: { Execution: [row], PageState: null } }),
      },
      {
        name: 'filled execution',
        row: FILLED_EXECUTION,
        place: row => ({ Account: { Execution: [row], PageState: null } }),
      },
      {
        name: 'account',
        row: { Execution: [EXECUTION], PageState: null },
        place: row => ({ Account: row }),
      },
    ],
  },
];

/** A value of another type than `value`: one no field of the payload takes in its place. */
function wrongType(value: unknown): unknown {
  if (typeof value === 'string') return 12_345;
  if (value === null || Array.isArray(value) || typeof value === 'object') return 'not an object';
  return 'not a number';
}

/** Every key of `row` dropped, set to null and set to a value of the wrong type, one at a time. */
function mutations(row: Record<string, unknown>): [string, Record<string, unknown>][] {
  return Object.keys(row).flatMap(key => [
    [`${key} is missing`, without(row, key)] as [string, Record<string, unknown>],
    ...(row[key] === null
      ? []
      : [[`${key} is null`, { ...row, [key]: null }] as [string, Record<string, unknown>]]),
    [`${key} has the wrong type`, { ...row, [key]: wrongType(row[key]) }] as [
      string,
      Record<string, unknown>,
    ],
  ]);
}

/** Whether the upload's payload check takes the data. */
function payloadAccepts(type: PayloadType, data: unknown): boolean {
  try {
    validatePayload(type, data);
    return true;
  } catch (error) {
    if (error instanceof PayloadValidationError) return false;
    throw error;
  }
}

describe('Poalim core schemas and their payload copies agree', () => {
  describe.each(CASES)('$type', ({ type, core, valid, changed, unreadable, parts }) => {
    it('both take a valid response', () => {
      expect(core.safeParse(valid).success).toBe(true);
      expect(payloadAccepts(type, valid)).toBe(true);
    });

    it('both take a response whose shape changed where the upload does not read', () => {
      expect(core.safeParse(changed).success).toBe(true);
      expect(payloadAccepts(type, changed)).toBe(true);
    });

    it.each(Object.entries(unreadable))('both refuse a response where %s', (_label, data) => {
      expect(core.safeParse(data).success).toBe(false);
      expect(payloadAccepts(type, data)).toBe(false);
    });

    // Not hand-picked: every key of every object of the fixture, so a field the copy reads
    // differently (optional in one, required in the other; a type it takes that the other does
    // not) shows up whichever field it is.
    for (const { name, row, place } of parts) {
      it(`both take the ${name} as the fixture has it`, () => {
        expect(core.safeParse(place(row)).success).toBe(true);
        expect(payloadAccepts(type, place(row))).toBe(true);
      });

      it.each(mutations(row))(`give the same verdict when the ${name}'s %s`, (_label, changed) => {
        const data = place(changed);
        expect(payloadAccepts(type, data)).toBe(core.safeParse(data).success);
      });
    }
  });
});
