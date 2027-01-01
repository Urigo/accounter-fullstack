import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { SecuritiesTaxCategoryKey } from '../../../../__generated__/types.js';
import { Currency } from '../../../../shared/enums.js';
import type { LedgerRecordsProto, TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { getChargeBusinesses } from '../../../charges/helpers/common.helper.js';
import { ChargePriorPeriodProvider } from '../../../charges/providers/charge-prior-period.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { securityExecutionEventDate } from '../../../foreign-securities/helpers/security-event-date.helper.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityEventDatesProvider } from '../../../foreign-securities/providers/security-event-dates.provider.js';
import type { SecurityExecutionRow } from '../../../foreign-securities/types.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import {
  buildTransaction,
  expectGeneratedRecords,
  makeExchangeProvider,
  makeFinancialEntitiesProvider,
  makeInjector,
} from '../../../ledger/resolvers/ledger-generation/__tests__/helpers/ledger-generation-mocks.js';
import { generateLedgerRecordsForTaxExpenses } from '../../../ledger/resolvers/ledger-generation/financial-ledger-generation/tax-expenses-ledger-generation.resolver.js';
import { generateLedgerRecordsForForeignSecurities } from '../../../ledger/resolvers/ledger-generation/foreign-securities-ledger-generation.resolver.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../ledger/types.js';
import { MiscExpensesProvider } from '../../../misc-expenses/providers/misc-expenses.provider.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import type { IGetTransactionsByChargeIdsResult } from '../../../transactions/types.js';
import { decorateLedgerRecords } from '../profit-and-loss.helper.js';
import { calculateYearTax, FOREIGN_TAX_CREDIT_REFERENCE } from '../tax.helper.js';

vi.mock('../../../charges/helpers/common.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../charges/helpers/common.helper.js')>()),
  getChargeBusinesses: vi.fn(),
}));

/*
 * Tax withheld on foreign securities, from the bank's executions to the year's tax: the real ledger
 * generator books the payments, the real tax computation reads those records, and the real tax
 * expenses charge books the year's tax. Only foreign tax withheld on dividends and interest is a
 * foreign tax credit; Israeli tax the bank withheld is a payment on account.
 *
 * All ids, amounts, rates and dates are made up. USD is 3.5 ILS throughout.
 */

const OWNER = 'owner-business';
const CHARGE = 'charge-foreign-securities';
const YEAR = 2025;
const DAY: TimelessDateString = '2025-03-12';
const PURCHASE_DAY: TimelessDateString = '2025-01-10';
const USD_LABEL = 'דולר ארה"ב';

const TAX_BUSINESS = 'tax-authority';
const TAX_EXPENSES = 'tax-category-tax-expenses';
const DEFERRED_ASSET = 'tax-category-deferred-tax-asset';
const DEFERRED_EXPENSES = 'tax-category-deferred-tax-expenses';
const BANK = 'account-bank';
const SECURITIES = 'account-foreign-securities';
const REVENUE = 'tax-category-revenue';

const CATEGORIES = {
  FOREIGN_DIVIDEND_INCOME: 'tax-category-dividend-income',
  FOREIGN_BOND_INTEREST_INCOME: 'tax-category-interest-income',
  FOREIGN_DIVIDEND_WITHHOLDING_TAX: 'tax-category-dividend-withholding',
  FOREIGN_BOND_WITHHOLDING_TAX: 'tax-category-bond-withholding',
  FOREIGN_SECURITIES_SALE_GAIN: 'tax-category-sale-gain',
  FOREIGN_SECURITIES_SALE_LOSS: 'tax-category-sale-loss',
} as const satisfies Partial<Record<SecuritiesTaxCategoryKey, string>>;
const BOND_WITHHOLDING = CATEGORIES.FOREIGN_BOND_WITHHOLDING_TAX;
const DIVIDEND_WITHHOLDING = CATEGORIES.FOREIGN_DIVIDEND_WITHHOLDING_TAX;

/** The regular-rate income of the standard chart */
const REGULAR_RATE_SORT_CODE = 991;
const SORT_CODES: Record<string, number> = {
  [CATEGORIES.FOREIGN_DIVIDEND_INCOME]: REGULAR_RATE_SORT_CODE,
  [CATEGORIES.FOREIGN_BOND_INTEREST_INCOME]: REGULAR_RATE_SORT_CODE,
  [CATEGORIES.FOREIGN_SECURITIES_SALE_GAIN]: REGULAR_RATE_SORT_CODE,
  [CATEGORIES.FOREIGN_SECURITIES_SALE_LOSS]: REGULAR_RATE_SORT_CODE,
  [REVENUE]: 800,
  [TAX_EXPENSES]: 999,
  [DEFERRED_EXPENSES]: 999,
};
const BALANCE_SHEET_SORT_CODE = 100;

const ONE_RATE = { tax_rate: '23', original_tax_rate: '23' };
/** A business under a tax incentive regime: its business income and its securities income apart */
const PREFERRED_RATE = { tax_rate: '7.5', original_tax_rate: '23' };

type Payment = { execution: SecurityExecutionRow; transaction: IGetTransactionsByChargeIdsResult };

function buildExecution(
  overrides: Partial<SecurityExecutionRow> & Pick<SecurityExecutionRow, 'id' | 'trade_type'>,
): SecurityExecutionRow {
  return {
    owner_id: OWNER,
    security: '7654321',
    bank_number: 12,
    branch_number: 600,
    account_number: 123456,
    trade_date: DAY,
    value_date: overrides.trade_date ?? DAY,
    settlement_date: overrides.trade_date ?? DAY,
    payment_date: null,
    transaction_type: 'תשלומים ואירועי חברה',
    nv: '0',
    trade_price: '0',
    net_value_nis: '0',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    trade_commission_value_trade_currency: '0',
    management_fees_value_trade_currency: '0',
    israe_tax_value: '0',
    nominal_profit_loss_nis: '0',
    real_profit_loss_nis: '0',
    payment_type: null,
    symbol: 'MOCK',
    isin: 'US0000000001',
    issuer_country_code: 'US',
    foreign_tax_value_settlement_currency: '0',
    israel_tax_value_by_payments_settlement_currency: '0',
    capital_tax_value_settlement_currency: '0',
    is_cancel_transaction: 'לא',
    ...overrides,
  } as SecurityExecutionRow;
}

const TRADE_TYPES = {
  dividend: 'דבידנד תשלום',
  interest: 'ריבית תשלום',
  redemption: 'פדיון',
  sale: 'מכירה',
} as const;

let paymentId = 0;
/** A payment of the bank in dollars: `gross` less the tax withheld from it */
function payment(
  kind: keyof typeof TRADE_TYPES,
  gross: number,
  { foreign = 0, israeli = 0 }: { foreign?: number; israeli?: number } = {},
  overrides: Partial<SecurityExecutionRow> = {},
): Payment {
  const id = `${kind}-${++paymentId}`;
  const net = String(gross - foreign - israeli);
  return {
    execution: buildExecution({
      id: `execution-${id}`,
      security: id,
      trade_type: TRADE_TYPES[kind],
      trade_gross_value_trade_currency: String(gross),
      net_value_trade_currency: net,
      net_value_settlement_currency: net,
      foreign_tax_value_settlement_currency: String(foreign),
      israel_tax_value_by_payments_settlement_currency: String(israeli),
      ...overrides,
    }),
    transaction: buildTransaction({
      id: `transaction-${id}`,
      chargeId: CHARGE,
      ownerId: OWNER,
      accountId: BANK,
      businessId: 'business-security',
      currency: Currency.Usd,
      debitDate: DAY,
      amount: net,
    }),
  };
}

const DISPOSED_UNITS = 10;
/** A sale or a redemption of units that cost `cost` dollars */
function disposal(
  kind: 'sale' | 'redemption',
  gross: number,
  cost: number,
  tax?: { foreign?: number; israeli?: number },
): Payment & { purchase: SecurityExecutionRow } {
  const sold = payment(kind, gross, tax, { nv: String(DISPOSED_UNITS) });
  return {
    ...sold,
    purchase: buildExecution({
      id: `purchase-of-${sold.execution.id}`,
      security: sold.execution.security,
      trade_type: 'קניה',
      transaction_type: 'קניה',
      trade_date: PURCHASE_DAY,
      nv: String(DISPOSED_UNITS),
      trade_gross_value_trade_currency: String(cost),
      net_value_trade_currency: String(-cost),
      net_value_settlement_currency: String(-cost),
    }),
  };
}

type Books = {
  payments: (Payment & { purchase?: SecurityExecutionRow })[];
  /** Business income in shekels, outside the securities */
  revenue?: number;
  rates?: typeof ONE_RATE;
  /** Records booked by hand, as [debit, credit, shekels, reference] */
  manual?: [debit: string, credit: string, amount: number, reference?: string][];
  taxCategories?: Partial<Record<SecuritiesTaxCategoryKey, string>>;
  /** A correction made by hand in the withholding line of the first payment, in shekels */
  firstWithholding?: number;
  ledgerLock?: TimelessDateString;
  /** The executions are no longer matched to the bank's rows when the tax is computed */
  untraceable?: boolean;
  /** The tax year the books are of; the one of `DAY` by default */
  year?: number;
  /** Other sort codes than the standard ones, by entity */
  sortCodes?: Record<string, number>;
};

function handBooked(
  debit: string,
  credit: string,
  amount: number,
  index: number,
  reference: string | null = null,
): IGetLedgerRecordsByDatesResult {
  return {
    id: `manual-${index}`,
    charge_id: 'charge-manual',
    owner_id: OWNER,
    reference1: reference,
    invoice_date: DAY,
    value_date: DAY,
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    credit_entity2: null,
    credit_local_amount2: null,
    currency: Currency.Ils,
  } as unknown as IGetLedgerRecordsByDatesResult;
}

function booksInjector(books: Books, ledger: IGetLedgerRecordsByDatesResult[]): Injector {
  const { payments, rates = ONE_RATE } = books;
  const portfolio = payments.flatMap(({ execution, purchase }) =>
    purchase ? [purchase, execution] : [execution],
  );
  const adminContext = {
    ownerId: OWNER,
    defaultLocalCurrency: Currency.Ils,
    locality: 'ISR',
    ledgerLock: books.ledgerLock,
    authorities: {
      taxBusinessId: TAX_BUSINESS,
      taxExpensesTaxCategoryId: TAX_EXPENSES,
      deferredTaxAssetTaxCategoryId: DEFERRED_ASSET,
      deferredTaxExpensesTaxCategoryId: DEFERRED_EXPENSES,
    },
    general: { taxCategories: { exchangeRateTaxCategoryId: 'tax-category-exchange-rate' } },
    foreignSecurities: { taxCategories: books.taxCategories ?? CATEGORIES },
    financialAccounts: { internalWalletsIds: ['business-security'], swiftBusinessId: null },
  };
  const executionOf = new Map(payments.map(row => [row.transaction.id, row.execution]));
  const accountCategory = async (key: { financialAccountId: string }) => ({
    id: key.financialAccountId,
  });
  const entityIds = new Set(
    ledger.flatMap(record =>
      [
        record.debit_entity1,
        record.debit_entity2,
        record.credit_entity1,
        record.credit_entity2,
      ].filter(id => id !== null),
    ),
  );
  for (const id of [TAX_EXPENSES, DEFERRED_EXPENSES]) {
    entityIds.add(id);
  }

  return makeInjector(
    new Map<unknown, unknown>([
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => adminContext,
          adminContextByOwnerIdLoader: { load: async () => adminContext },
        },
      ],
      [
        TransactionsProvider,
        {
          transactionsByChargeIDLoader: {
            load: async (chargeId: string) =>
              chargeId === CHARGE ? payments.map(({ transaction }) => transaction) : [],
          },
        },
      ],
      [
        ForeignSecuritiesProvider,
        {
          getChargeExecutionsByTransactionId: async () =>
            books.untraceable && ledger.length > 0 ? new Map() : executionOf,
          getSecurityOwnerHistory: async ({ security }: SecurityExecutionRow) =>
            portfolio.filter(row => row.security === security),
          getOwnerExecutionsByTradeDates: async () => portfolio,
          executionsByChargeIdLoader: { load: async () => [] },
        },
      ],
      [
        SecurityEventDatesProvider,
        {
          getEventDate: async (execution: SecurityExecutionRow) =>
            securityExecutionEventDate(execution),
          getEventDateProblems: async () => [],
        },
      ],
      [
        SecurityBusinessesProvider,
        { getSecurityBusinessOfExecution: async () => ({ is_tradable: true }) },
      ],
      [
        FinancialAccountsProvider,
        {
          getFinancialAccountsByOwnerIdLoader: {
            load: async () => [
              { id: BANK, type: 'BANK_ACCOUNT' },
              { id: SECURITIES, type: 'FOREIGN_SECURITIES' },
            ],
          },
          getFinancialAccountByAccountIDLoader: {
            load: async (id: string) => ({ id, account_number: 'foreign_securities' }),
          },
          getFinancialAccountByAccountNumberLoader: { load: async () => ({ id: SECURITIES }) },
        },
      ],
      [
        ExchangeProvider,
        makeExchangeProvider([
          [Currency.Usd, DAY, 3.5],
          [Currency.Usd, PURCHASE_DAY, 3.5],
        ]),
      ],
      [
        TaxCategoriesProvider,
        {
          taxCategoryByFinancialAccountIdsAndCurrenciesLoader: { load: accountCategory },
          getAllTaxCategories: async () => [],
        },
      ],
      [MiscExpensesProvider, { getExpensesByChargeIdLoader: { load: async () => [] } }],
      [
        FinancialEntitiesProvider,
        {
          ...makeFinancialEntitiesProvider(),
          getAllFinancialEntities: async () =>
            [...entityIds].map(id => ({
              id,
              sort_code: books.sortCodes?.[id] ?? SORT_CODES[id] ?? BALANCE_SHEET_SORT_CODE,
            })),
        },
      ],
      [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
      [ChargePriorPeriodProvider, { getYearsByOwnerIdLoader: { load: async () => new Map<string, number>() } }],
      [
        SortCodesProvider,
        {
          getSortCodesByOwnerIdLoader: {
            load: async () => [
              { key: REGULAR_RATE_SORT_CODE, tax_treatment: 'REGULAR_RATE_INCOME' },
            ],
          },
        },
      ],
      [CorporateTaxesProvider, { getCorporateTaxByCorporateIdAndDate: async () => rates }],
      [
        BusinessTripsProvider,
        {
          getBusinessTripsByDates: async () => [],
          getUndatedBusinessTripsWithLedgerByDates: async () => [],
          getBusinessTripsCrossingDates: async () => [],
        },
      ],
      [
        LedgerProvider,
        {
          getLedgerRecordsByDates: async () => ledger,
          // no deferred tax asset from earlier years
          getLedgerRecordsByFilters: async () => [],
        },
      ],
    ]),
  );
}

/** The year's ledger, as the securities generator books the payments, with the records by hand */
async function bookLedger(books: Books): Promise<IGetLedgerRecordsByDatesResult[]> {
  const result = await generateLedgerRecordsForForeignSecurities(
    { id: CHARGE, owner_id: OWNER, type: 'FOREIGN_SECURITIES', tax_category_id: null } as never,
    { insertLedgerRecordsIfNotExists: false },
    // booked before the year was locked
    { injector: booksInjector({ ...books, ledgerLock: undefined }, []) } as never,
    {} as never,
  );
  const { records, errors } = expectGeneratedRecords(result as LedgerRecordsProto);
  expect(errors).toEqual([]);
  const day = `${books.year ?? YEAR}${DAY.slice(4)}` as TimelessDateString;
  return [
    ...(records as unknown as IGetLedgerRecordsByDatesResult[]).map((record, index) => ({
      ...record,
      ...(index === 0 && books.firstWithholding != null
        ? { debit_local_amount2: String(books.firstWithholding) }
        : {}),
      id: `generated-${index}`,
      charge_id: CHARGE,
    })),
    ...(books.manual ?? []).map(([debit, credit, amount, reference], index) =>
      handBooked(debit, credit, amount, index, reference),
    ),
    ...(books.revenue ? [handBooked(BANK, REVENUE, books.revenue, -1)] : []),
  ].map(record => ({ ...record, invoice_date: day, value_date: day }));
}

/** The year's tax computation, as the tax report and the tax expenses charge run it */
async function yearTax(books: Books) {
  const { year = YEAR } = books;
  const ledger = await bookLedger(books);
  const injector = booksInjector(books, ledger);
  const entities = await injector.get(FinancialEntitiesProvider).getAllFinancialEntities();
  const decorated = decorateLedgerRecords(
    ledger,
    new Map(entities.map(entity => [entity.id, entity])),
  );
  return calculateYearTax(injector, year, new Map([[year, decorated]]));
}

/** The ledger of the year-end tax expenses charge */
async function yearEndLedger(books: Books) {
  const { year = YEAR } = books;
  const ledger = await bookLedger(books);
  const result = await generateLedgerRecordsForTaxExpenses(
    { id: 'charge-tax', owner_id: OWNER, user_description: `Tax expenses for ${year}` } as never,
    { insertLedgerRecordsIfNotExists: false },
    { injector: booksInjector(books, ledger) } as never,
    {} as never,
  );
  const generated = expectGeneratedRecords(result as LedgerRecordsProto);
  expect(generated.errors).toEqual([]);
  return generated;
}

/** What the year-end tax expenses charge books, as [debit, credit, shekels, description] */
async function yearEndCharge(books: Books) {
  const { records } = await yearEndLedger(books);
  return records.map(record => [
    record.debit_entity1,
    record.credit_entity1,
    Number(record.debit_local_amount1),
    record.description,
  ]);
}

const TAX_LABEL = `Tax expenses for ${YEAR}`;
const CREDIT_LABEL = `Foreign tax credit for ${YEAR}`;

beforeEach(() => {
  vi.mocked(getChargeBusinesses).mockResolvedValue({
    mainBusinessId: 'business-security',
  } as never);
});

describe.each([
  ['one rate', ONE_RATE],
  ['a preferred rate apart from the regular one', PREFERRED_RATE],
])('tax withheld on a foreign dividend, with %s', (_name, rates) => {
  const books = (tax: { foreign?: number; israeli?: number }): Books => ({
    payments: [payment('dividend', 1000, tax)],
    rates,
  });

  it('credits the foreign tax', async () => {
    const result = await yearTax(books({ foreign: 150 }));

    expect(result.currentTaxExpense).toBeCloseTo(805, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
  });

  it('credits the foreign tax only, when the bank withheld Israeli tax too', async () => {
    const result = await yearTax(books({ foreign: 150, israeli: 80 }));

    expect(result.currentTaxExpense).toBeCloseTo(805, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
    expect(result.foreignTaxCreditByTaxCategory).toEqual([
      { taxCategoryId: DIVIDEND_WITHHOLDING, amount: 525 },
    ]);
  });

  it('credits nothing when only Israeli tax was withheld', async () => {
    const result = await yearTax(books({ israeli: 230 }));

    expect(result.currentTaxExpense).toBeCloseTo(805, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(0, 6);
    expect(result.foreignTaxCreditByTaxCategory).toEqual([]);
  });
});

describe('tax withheld on a bond redemption', () => {
  it.each([
    ['Israeli', { israeli: 100 }],
    ['foreign', { foreign: 100 }],
  ])('is not credited against the interest, when it is %s tax', async (_name, tax) => {
    const result = await yearTax({
      payments: [payment('interest', 1000), disposal('redemption', 1500, 1000, tax)],
    });

    // interest of 3,500 and a gain of 1,750, at 23%
    expect(result.currentTaxExpense).toBeCloseTo(1207.5, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(0, 6);
  });

  it('leaves the foreign tax withheld on the interest credited', async () => {
    const result = await yearTax({
      payments: [
        payment('interest', 1000, { foreign: 50 }),
        disposal('redemption', 1500, 1000, { israeli: 100 }),
      ],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(175, 6);
  });
});

describe.each([
  ['one rate', ONE_RATE, 0],
  ['a preferred rate apart from the regular one', PREFERRED_RATE, 750],
])('Israeli tax withheld in a year with a capital loss, with %s', (_name, rates, businessTax) => {
  const books = (tax: { foreign?: number; israeli?: number }): Books => ({
    payments: [payment('dividend', 1000, tax), disposal('sale', 1000, 2000)],
    rates,
    // with one rate the business income would only add its own tax: keep the two rates' case apart
    revenue: rates === PREFERRED_RATE ? 10_000 : 0,
  });

  it('offsets the loss against the dividend, as when nothing was withheld', async () => {
    const withheld = await yearTax(books({ israeli: 230 }));
    const nothingWithheld = await yearTax(books({}));

    for (const result of [withheld, nothingWithheld]) {
      expect(result.currentTaxExpense).toBeCloseTo(businessTax, 6);
      expect(result.capitalLossOffset).toBeCloseTo(3500, 6);
      expect(result.capitalLoss).toBeCloseTo(0, 6);
      expect(result.taxableLoss).toBeCloseTo(0, 6);
      expect(result.foreignTaxCredit).toBeCloseTo(0, 6);
    }
  });

  it('spares only the income the foreign tax covers', async () => {
    // $115 of foreign tax is the tax on $500
    const result = await yearTax(books({ foreign: 115, israeli: 80 }));

    expect(result.capitalLossOffset).toBeCloseTo(1750, 6);
    expect(result.capitalLoss).toBeCloseTo(1750, 6);
    expect(result.currentTaxExpense).toBeCloseTo(businessTax + 402.5, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(402.5, 6);
  });
});

describe('the year-end tax expenses charge', () => {
  it('moves only the foreign tax to the tax authority as a foreign tax credit', async () => {
    expect(
      await yearEndCharge({ payments: [payment('dividend', 1000, { foreign: 150, israeli: 80 })] }),
    ).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 805, TAX_LABEL],
      [TAX_BUSINESS, DIVIDEND_WITHHOLDING, 525, CREDIT_LABEL],
    ]);
  });

  it('leaves the Israeli tax on its withholding category', async () => {
    expect(
      await yearEndCharge({ payments: [payment('dividend', 1000, { israeli: 230 })] }),
    ).toEqual([[TAX_EXPENSES, TAX_BUSINESS, 805, TAX_LABEL]]);
  });

  it('moves no tax withheld on a redemption', async () => {
    expect(
      await yearEndCharge({
        payments: [payment('interest', 1000), disposal('redemption', 1500, 1000, { israeli: 100 })],
      }),
    ).toEqual([[TAX_EXPENSES, TAX_BUSINESS, 1207.5, TAX_LABEL]]);
  });

  it('books no tax and no carried loss when the loss covers the dividend', async () => {
    expect(
      await yearEndCharge({
        payments: [payment('dividend', 1000, { israeli: 230 }), disposal('sale', 1000, 2000)],
      }),
    ).toEqual([]);
  });
});

describe('a year with no tax to tell apart', () => {
  // the figures main computed before Israeli tax was told apart: they must not move
  const figures = (result: Awaited<ReturnType<typeof yearTax>>) => ({
    tax: result.currentTaxExpense,
    credit: result.foreignTaxCredit,
    byCategory: result.foreignTaxCreditByTaxCategory,
    offset: result.capitalLossOffset,
    capitalLoss: result.capitalLoss,
    taxableLoss: result.taxableLoss,
    baskets: result.taxBaskets.map(({ basket, tax, loss }) => [basket, tax, loss]),
    warnings: [...result.foreignTaxCreditWarnings, ...result.foreignTaxCreditNotes],
  });

  it('keeps every figure when all the withheld tax is foreign tax on income', async () => {
    const result = await yearTax({
      payments: [
        payment('dividend', 1000, { foreign: 150 }),
        // above the 23% that can be credited
        payment('interest', 400, { foreign: 120 }),
        disposal('sale', 1000, 1300),
        disposal('redemption', 1100, 1000),
      ],
      revenue: 10_000,
      rates: PREFERRED_RATE,
    });

    expect(figures(result)).toEqual({
      tax: 1716,
      credit: 847,
      byCategory: [
        { taxCategoryId: DIVIDEND_WITHHOLDING, amount: 525 },
        { taxCategoryId: BOND_WITHHOLDING, amount: 322 },
      ],
      offset: 700,
      capitalLoss: 0,
      taxableLoss: 0,
      baskets: [
        ['PREFERRED_RATE', 750, 0],
        ['REGULAR_RATE', 966, 0],
      ],
      warnings: [],
    });
  });

  it('keeps every figure when nothing was withheld', async () => {
    const result = await yearTax({ payments: [payment('dividend', 1000)], revenue: 10_000 });

    expect(figures(result)).toEqual({
      tax: 3105,
      credit: 0,
      byCategory: [],
      offset: 0,
      capitalLoss: 0,
      taxableLoss: 0,
      baskets: [['ALL', 3105, 0]],
      warnings: [],
    });
  });

  it('nets a refund of foreign tax booked by hand', async () => {
    const result = await yearTax({
      payments: [payment('dividend', 1000, { foreign: 150 })],
      manual: [[BANK, DIVIDEND_WITHHOLDING, 105]],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(420, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([]);
  });
});

describe('records that take a part of the withheld tax back', () => {
  it('nets a cancelled dividend, its foreign and its Israeli tax', async () => {
    const paid = payment('dividend', 1000, { foreign: 150, israeli: 80 });
    const cancelled: Payment = {
      execution: buildExecution({
        ...paid.execution,
        id: 'execution-cancellation',
        net_value_trade_currency: '-770',
        net_value_settlement_currency: '-770',
        foreign_tax_value_settlement_currency: '-150',
        israel_tax_value_by_payments_settlement_currency: '-80',
        is_cancel_transaction: 'כן',
      }),
      transaction: { ...paid.transaction, id: 'transaction-cancellation', amount: '-770' },
    };
    cancelled.transaction.origin_key = 'origin-cancellation';

    const result = await yearTax({
      payments: [paid, cancelled, payment('dividend', 500, { foreign: 75, israeli: 40 })],
    });

    expect(result.currentTaxExpense).toBeCloseTo(402.5, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(262.5, 6);
  });

  it('does not take Israeli tax already moved by hand to the tax authority off the credit', async () => {
    const result = await yearTax({
      payments: [payment('dividend', 1000, { foreign: 150, israeli: 80 })],
      manual: [[TAX_BUSINESS, DIVIDEND_WITHHOLDING, 280]],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
  });

  it('keeps the credit once the year-end charge has settled it', async () => {
    const result = await yearTax({
      payments: [payment('dividend', 1000, { foreign: 150, israeli: 80 })],
      manual: [[TAX_BUSINESS, DIVIDEND_WITHHOLDING, 525, FOREIGN_TAX_CREDIT_REFERENCE]],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
  });
});

describe('one withholding category for dividends and interest', () => {
  it('credits each foreign tax against the income it was withheld on, once', async () => {
    const result = await yearTax({
      payments: [
        payment('dividend', 1000, { foreign: 150, israeli: 80 }),
        payment('interest', 1000, { foreign: 50 }),
      ],
      taxCategories: { ...CATEGORIES, FOREIGN_BOND_WITHHOLDING_TAX: DIVIDEND_WITHHOLDING },
    });

    expect(result.foreignTaxCredit).toBeCloseTo(700, 6);
  });
});

describe('the warnings about tax withheld on foreign securities', () => {
  it('names the Israeli tax and the foreign tax on redemptions that are not credited', async () => {
    const { foreignTaxCreditWarnings, foreignTaxCreditNotes } = await yearTax({
      payments: [
        payment('dividend', 1000, { foreign: 150, israeli: 80 }),
        disposal('redemption', 1500, 1000, { foreign: 100 }),
      ],
    });

    expect(foreignTaxCreditNotes).toEqual([
      "The bank withheld 280.00 of Israeli tax on foreign securities in 2025. It is a payment on account of the year's tax (code 010 of form 1214), so it is not part of the foreign tax credit",
    ]);
    expect(foreignTaxCreditWarnings).toEqual([
      'Foreign tax of 350.00 was withheld on bond redemptions in 2025. It is not credited: decide with the accountant whether it can be credited against the tax on the gain',
    ]);
  });

  it('takes tax it cannot trace as foreign tax, as it is booked, and says so', async () => {
    const result = await yearTax({
      payments: [payment('dividend', 1000, { foreign: 150, israeli: 80 })],
      untraceable: true,
    });

    expect(result.foreignTaxCredit).toBeCloseTo(805, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      `Tax of 805.00 withheld on foreign dividends or bond interest (booked on ${DAY}) could not be matched to the tax the bank reports. It is taken as foreign tax: check that none of it is Israeli tax`,
    ]);
  });

  it('does not credit an untraced redemption against the interest', async () => {
    const result = await yearTax({
      payments: [payment('interest', 1000), disposal('redemption', 1500, 1000, { israeli: 100 })],
      untraceable: true,
    });

    expect(result.foreignTaxCredit).toBeCloseTo(0, 6);
  });
});

describe('the foreign tax by kind of income, which form 1323 is compared with', () => {
  const byKind = async (books: Books) =>
    (await yearTax(books)).securitiesIncomeForeignTax.map(({ kind, foreignTax, credited }) => [
      kind,
      Math.round(foreignTax),
      credited,
    ]);

  it('has the credit of each kind, also when both are booked on one category', async () => {
    const payments = [
      payment('dividend', 1000, { foreign: 150 }),
      payment('interest', 1000, { foreign: 50 }),
    ];
    const expected = [
      ['DIVIDEND', 525, 525],
      ['INTEREST', 175, 175],
    ];
    expect(await byKind({ payments })).toEqual(expected);
    expect(
      await byKind({
        payments,
        taxCategories: { ...CATEGORIES, FOREIGN_BOND_WITHHOLDING_TAX: DIVIDEND_WITHHOLDING },
      }),
    ).toEqual(expected);
  });

  it('takes a line edited down to the foreign tax as it is', async () => {
    const payments = [payment('dividend', 1000, { foreign: 150, israeli: 80 })];
    expect(await byKind({ payments, firstWithholding: 525 })).toContainEqual([
      'DIVIDEND',
      525,
      525,
    ]);
  });
});

describe('a year that was reported by the earlier rule, once its ledger is locked', () => {
  const books: Books = {
    year: 2024,
    payments: [payment('dividend', 1000, { israeli: 230 }), disposal('sale', 1000, 2000)],
  };

  it('counts all the withheld tax, and while it is open the foreign tax alone', async () => {
    const counted = async (ledgerLock?: Books['ledgerLock']) => {
      const { securitiesIncomeForeignTax, creditsAllWithheldTax } = await yearTax({
        ...books,
        ...(ledgerLock ? { ledgerLock } : {}),
      });
      const dividends = securitiesIncomeForeignTax.find(({ kind }) => kind === 'DIVIDEND');
      return { tax: Math.round(dividends?.foreignTax ?? NaN), creditsAllWithheldTax };
    };
    expect(await counted()).toEqual({ tax: 0, creditsAllWithheldTax: false });
    expect(await counted('2024-12-31')).toEqual({ tax: 805, creditsAllWithheldTax: true });
  });

  it('stays as it was reported, and says what it would be', async () => {
    const result = await yearTax({ ...books, ledgerLock: '2024-12-31' });

    expect(result.currentTaxExpense).toBeCloseTo(805, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(805, 6);
    expect(result.capitalLoss).toBeCloseTo(3500, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      'The foreign tax credit of 2024, 805.00, is of everything booked on the withholding tax categories of foreign securities. Of the foreign tax on dividends and bond interest alone it is 0.00, the annual tax before it is 0.00 instead of 805.00, and the capital loss to carry forward is 0.00 instead of 3500.00. The ledger of 2024 is locked, so the year stays as it was reported: decide with the accountant whether to amend it',
    ]);
  });

  it('is computed anew when only an earlier year is locked', async () => {
    const result = await yearTax({ ...books, ledgerLock: '2023-12-31' });

    expect(result.currentTaxExpense).toBeCloseTo(0, 6);
  });

  it('says nothing when all the withheld tax is foreign tax on income', async () => {
    const result = await yearTax({
      payments: [payment('dividend', 1000, { foreign: 150 })],
      year: 2024,
      ledgerLock: '2024-12-31',
    });

    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([]);
  });
});

describe('a year reported by the current rule', () => {
  const books: Books = {
    payments: [
      payment('dividend', 1000, { foreign: 150, israeli: 80 }),
      disposal('redemption', 1500, 1000, { foreign: 100 }),
      disposal('sale', 1000, 2000),
    ],
    revenue: 10_000,
    rates: PREFERRED_RATE,
  };

  it.each(['2025-12-31', '2026-06-30'] as const)(
    'does not change when its ledger is locked until %s',
    async ledgerLock => {
      // the records carry the time they were generated at
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-01') });
      onTestFinished(() => void vi.useRealTimers());
      const open = await yearTax(books);
      const locked = await yearTax({ ...books, ledgerLock });

      expect(open.foreignTaxCredit).toBeGreaterThan(0);
      expect(open.foreignTaxCreditNotes).toHaveLength(1);
      expect(locked).toEqual(open);
    },
  );
});

describe('corrections by hand beside Israeli tax', () => {
  const dividend = () => payment('dividend', 1000, { foreign: 150, israeli: 80 });
  const BY_HAND = 'belong to no dividend, interest or redemption';

  it('takes a refund of foreign tax off the credit, and says so', async () => {
    const result = await yearTax({
      payments: [dividend()],
      manual: [[BANK, DIVIDEND_WITHHOLDING, 105]],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(420, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      expect.stringContaining(`Records of 105.00 on the withholding`),
    ]);
    expect(result.foreignTaxCreditWarnings[0]).toContain(BY_HAND);
  });

  it('keeps the credit when exactly the Israeli tax is moved to the tax authority', async () => {
    const result = await yearTax({
      payments: [dividend()],
      manual: [[TAX_BUSINESS, DIVIDEND_WITHHOLDING, 280]],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([]);
  });

  it('does not net the moved Israeli tax with foreign tax booked by hand', async () => {
    const result = await yearTax({
      payments: [dividend()],
      manual: [
        [TAX_BUSINESS, DIVIDEND_WITHHOLDING, 280],
        [DIVIDEND_WITHHOLDING, BANK, 175],
      ],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(700, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([expect.stringContaining(BY_HAND)]);
  });

  it('takes what is moved to the tax authority beyond the Israeli tax off the credit', async () => {
    const result = await yearTax({
      payments: [dividend()],
      manual: [[TAX_BUSINESS, DIVIDEND_WITHHOLDING, 385]],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(420, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      `Records booked on ${DAY} moved 385.00 between the withholding tax categories of foreign securities and the tax authority. Of it, 280.00 is taken as tax that is not credited, and the rest as a change of the foreign tax: check which tax was moved, and of which year`,
    ]);
  });

  it('keeps a line edited down to the foreign tax', async () => {
    const result = await yearTax({ payments: [dividend()], firstWithholding: 525 });

    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([]);
    expect(result.foreignTaxCreditNotes).toEqual([]);
  });

  it('says so when the Israeli tax is both edited out of the line and moved', async () => {
    const result = await yearTax({
      payments: [dividend()],
      firstWithholding: 525,
      manual: [[TAX_BUSINESS, DIVIDEND_WITHHOLDING, 280]],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(245, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      expect.stringContaining('check which tax was moved'),
    ]);
  });

  it("splits a line edited to another amount by the bank's shares, and says so", async () => {
    const result = await yearTax({ payments: [dividend()], firstWithholding: 690 });

    expect(result.foreignTaxCredit).toBeCloseTo(450, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      `Tax of 690.00 withheld on foreign securities (booked on ${DAY}) is not the amount the bank reports. It is split into foreign and Israeli tax by the bank's shares: check how much of it is foreign tax`,
    ]);
  });

  it('says that it cannot tell which of two equal parts was left', async () => {
    const result = await yearTax({
      payments: [payment('dividend', 1000, { foreign: 100, israeli: 100 })],
      firstWithholding: 350,
    });

    expect(result.foreignTaxCredit).toBeCloseTo(175, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      expect.stringContaining('is not the amount the bank reports'),
    ]);
  });

  it('counts a refund once when dividends and interest share a withholding category', async () => {
    const result = await yearTax({
      payments: [
        payment('dividend', 1000, { foreign: 150 }),
        payment('interest', 1000, { foreign: 50 }),
      ],
      manual: [[BANK, DIVIDEND_WITHHOLDING, 175]],
      taxCategories: { ...CATEGORIES, FOREIGN_BOND_WITHHOLDING_TAX: DIVIDEND_WITHHOLDING },
    });

    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([expect.stringContaining(BY_HAND)]);
  });
});

describe('corrections by hand in a year with foreign tax only', () => {
  const books: Books = { payments: [payment('dividend', 1000, { foreign: 150 })] };

  it("says so when an earlier year's Israeli tax is moved to the tax authority", async () => {
    const result = await yearTax({ ...books, manual: [[TAX_BUSINESS, DIVIDEND_WITHHOLDING, 280]] });

    expect(result.foreignTaxCredit).toBeCloseTo(245, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      `Records booked on ${DAY} moved 280.00 between the withholding tax categories of foreign securities and the tax authority. Of it, 0.00 is taken as tax that is not credited, and the rest as a change of the foreign tax: check which tax was moved, and of which year`,
    ]);
  });

  it('says so when tax is added by hand, as it may be Israeli', async () => {
    const result = await yearTax({ ...books, manual: [[DIVIDEND_WITHHOLDING, BANK, 280]] });

    expect(result.foreignTaxCredit).toBeCloseTo(805, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      `Records of 280.00 on the withholding tax categories of foreign securities (booked on ${DAY}) belong to no dividend, interest or redemption. They are taken as changes of the foreign tax on dividends and interest: check that they are not Israeli tax or tax on redemptions`,
    ]);
  });

  it('says nothing about a booking by hand and its reversal', async () => {
    const result = await yearTax({
      ...books,
      manual: [
        [DIVIDEND_WITHHOLDING, BANK, 280],
        [BANK, DIVIDEND_WITHHOLDING, 280],
      ],
    });

    expect(result.foreignTaxCredit).toBeCloseTo(525, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([]);
  });

  it('says so when a line is not the foreign tax the bank reports', async () => {
    const result = await yearTax({ ...books, firstWithholding: 805 });

    expect(result.foreignTaxCredit).toBeCloseTo(805, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      expect.stringContaining('Tax of 805.00 withheld on foreign securities'),
    ]);
  });

  it('says so when a line is not the Israeli tax the bank reports', async () => {
    const result = await yearTax({
      payments: [payment('dividend', 1000, { israeli: 80 })],
      firstWithholding: 805,
    });

    expect(result.foreignTaxCredit).toBeCloseTo(0, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      expect.stringContaining('is not the amount the bank reports'),
    ]);
  });
});

describe('a redemption at cost that cannot be traced', () => {
  it('is not credited against the interest, and is reported', async () => {
    const result = await yearTax({
      payments: [payment('interest', 1000), disposal('redemption', 1000, 1000, { israeli: 100 })],
      untraceable: true,
    });

    expect(result.foreignTaxCredit).toBeCloseTo(0, 6);
    expect(result.foreignTaxCreditWarnings).toEqual([
      `Tax of 350.00 withheld on payments that are neither dividends nor interest (booked on ${DAY}) could not be matched to the tax the bank reports. It is taken as tax on bond redemptions, which is not foreign tax on income: check what it was withheld on`,
    ]);
  });

  it('leaves the credit of the interest when its tax is moved to the tax authority', async () => {
    const result = await yearTax({
      payments: [
        payment('interest', 1000, { foreign: 50 }),
        disposal('redemption', 1000, 1000, { israeli: 100 }),
      ],
      manual: [[TAX_BUSINESS, BOND_WITHHOLDING, 350]],
      untraceable: true,
    });

    expect(result.foreignTaxCredit).toBeCloseTo(175, 6);
  });
});

describe('the warnings of the year-end charge', () => {
  it('carries what the tax report says about the foreign tax credit', async () => {
    const { warnings } = await yearEndLedger({
      payments: [
        payment('dividend', 1000, { foreign: 150, israeli: 80 }),
        disposal('redemption', 1500, 1000, { foreign: 100 }),
      ],
    });

    expect(warnings).toEqual([
      expect.stringContaining('was withheld on bond redemptions in 2025'),
      expect.stringContaining('The bank withheld 280.00 of Israeli tax'),
    ]);
  });

  it('says that a locked year is not corrected', async () => {
    const { warnings } = await yearEndLedger({
      payments: [payment('dividend', 1000, { israeli: 230 })],
      year: 2024,
      ledgerLock: '2024-12-31',
    });

    expect(warnings).toEqual([expect.stringContaining('The ledger of 2024 is locked')]);
  });
});
