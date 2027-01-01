import type { GraphQLResolveInfo } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { BankDepositsProvider } from '../../../bank-deposits/providers/bank-deposits.provider.js';
import type { FinancialChargeKind } from '../../../charges/helpers/financial-charge-lookup.helper.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { ExchangeRateNotAvailableError } from '../../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { FiatExchangeProvider } from '../../../exchange-rates/providers/fiat-exchange.provider.js';
import { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { EmployeeFactsProvider } from '../../../payroll/providers/employee-facts.provider.js';
import { EmployeesProvider } from '../../../salaries/providers/employees.provider.js';
import { LeaveBalancesProvider } from '../../../salaries/providers/leave-balances.provider.js';
import { RecoveryProvider } from '../../../salaries/providers/recovery.provider.js';
import { SalariesProvider } from '../../../salaries/providers/salaries.provider.js';
import { LedgerProvider } from '../../providers/ledger.provider.js';
import { loadSecuritiesFairValueInputs } from '../securities-fair-value-inputs.helper.js';
import type { SecurityFairValueInput } from '../securities-fair-value-ledger.helper.js';
import {
  missingRequiredInputs,
  YEAR_END_INPUTS_MISSING_CODE,
  yearEndInputs,
  yearEndInputsMissingError,
  type YearEndInput,
} from '../year-end-inputs.helper.js';

/* The inputs of the year-end entries. All names, IDs and amounts are made up. */

vi.mock('../securities-fair-value-inputs.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../securities-fair-value-inputs.helper.js')>()),
  loadSecuritiesFairValueInputs: vi.fn(),
}));
vi.mock(
  '../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js',
  () => ({ businessTransactionsSumFromLedgerRecords: vi.fn() }),
);

const OWNER = 'owner';
const YEAR_END = '2024-12-31' as TimelessDateString;
const info = {} as GraphQLResolveInfo;

const ADMIN_CONTEXT = {
  ownerId: OWNER,
  defaultLocalCurrency: Currency.Ils,
  defaultCryptoConversionFiatCurrency: Currency.Usd,
  general: { taxCategories: { exchangeRevaluationTaxCategoryId: 'revaluation' } },
  authorities: { taxExpensesTaxCategoryId: 'tax' },
  bankDeposits: { bankDepositInterestIncomeTaxCategoryId: 'deposit-interest' },
  depreciation: { accumulatedDepreciationTaxCategoryId: 'accumulated-depreciation' },
  salaries: {
    recoveryReserveTaxCategoryId: 'recovery-reserve',
    recoveryReserveExpensesTaxCategoryId: 'recovery-expenses',
    vacationReserveTaxCategoryId: 'vacation-reserve',
    vacationReserveExpensesTaxCategoryId: 'vacation-expenses',
  },
  foreignSecurities: {
    taxCategories: {
      FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: 'fair-value',
      FOREIGN_SECURITIES_FAIR_VALUE_GAIN: 'fair-value-gain',
      FOREIGN_SECURITIES_FAIR_VALUE_LOSS: 'fair-value-loss',
    },
  },
} as unknown as AdminContext;

type Row = Record<string, unknown>;

/** The data the inputs are read from; each test sets what it is about */
let data: {
  /** Stored fiat rates, any order */
  rates: { exchange_date: string; usd?: string; eur?: string }[];
  cryptoRates: Partial<Record<Currency, number>>;
  accountTaxCategories: Row[];
  revaluedTaxCategories: Row[];
  deposits: Row[];
  employees: Row[];
  salaries: Row[];
  openings: Row[];
  recoveryDayValues: Row[];
  taxRate: Row | undefined;
  registered: { kind: string; period: string; charge_id: string }[];
};

function context(): GraphQLModules.Context {
  const providers = new Map<unknown, unknown>([
    [
      FiatExchangeProvider,
      {
        getExchangeRatesByDatesLoader: {
          load: async (date: string) => {
            const row = data.rates
              .filter(rate => rate.exchange_date <= date)
              .sort((a, b) => b.exchange_date.localeCompare(a.exchange_date))[0];
            if (!row) {
              return null;
            }
            const { exchange_date, ...byCurrency } = row;
            return {
              exchange_date,
              rates: new Map(
                Object.entries(byCurrency).map(([currency, rate]) => [
                  currency.toUpperCase(),
                  Number(rate),
                ]),
              ),
            };
          },
        },
      },
    ],
    [
      ExchangeProvider,
      {
        getExchangeRates: async (currency: Currency) => {
          const rate = data.cryptoRates[currency];
          if (!rate) {
            throw new ExchangeRateNotAvailableError('none');
          }
          return rate;
        },
      },
    ],
    [
      TaxCategoriesProvider,
      {
        taxCategoryByFinancialAccountOwnerIdsLoader: { load: async () => data.accountTaxCategories },
        revaluedTaxCategoriesByOwnerIdLoader: { load: async () => data.revaluedTaxCategories },
      },
    ],
    [FinancialAccountsProvider, { getFinancialAccountsByOwnerIdLoader: { load: async () => [] } }],
    [BankDepositsProvider, { getAllBankDeposits: async () => data.deposits }],
    [EmployeesProvider, { getEmployeesByEmployerLoader: { load: async () => data.employees } }],
    [SalariesProvider, { getSalaryRecordsByDates: async () => data.salaries }],
    [LeaveBalancesProvider, { getLeaveBalancesByOwner: async () => data.openings }],
    [
      EmployeeFactsProvider,
      {
        termsByWorkerLoader: () => ({ load: async () => [] }),
        fundAccountsByWorkerLoader: () => ({ load: async () => [] }),
      },
    ],
    [LedgerProvider, { getLedgerRecordsByFinancialEntityIdLoader: { load: async () => [] } }],
    [RecoveryProvider, { getRecoveryData: async () => data.recoveryDayValues }],
    [
      CorporateTaxesProvider,
      { getCorporateTaxByCorporateIdAndDate: async () => data.taxRate },
    ],
    [
      ChargesProvider,
      {
        getYearEndFinancialCharges: async () => data.registered,
        getFinancialChargesByTaxCategories: async () => [],
        getYearEndFinancialChargesByChargeIds: async () => [],
        getChargesByFilters: async ({ IDs }: { IDs: string[] }) => IDs.map(id => ({ id })),
      },
    ],
  ]);
  return {
    injector: {
      get: (token: unknown) => {
        if (!providers.has(token)) {
          throw new Error('unexpected provider requested');
        }
        return providers.get(token);
      },
    },
  } as never;
}

const read = (
  kind: FinancialChargeKind,
  period: TimelessDateString = YEAR_END,
  adminContext = ADMIN_CONTEXT,
) => yearEndInputs({ ownerId: OWNER, kind, period }, adminContext, context(), info);

const byId = (inputs: YearEndInput[], id: string) => {
  const input = inputs.find(candidate => candidate.id === id);
  if (!input) {
    throw new Error(`No input ${id}`);
  }
  return input;
};
const missingIds = (inputs: YearEndInput[]) => missingRequiredInputs(inputs).map(({ id }) => id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2025-03-10T10:00:00Z') });
  data = {
    rates: [
      { exchange_date: '2024-12-31', usd: '3.6', eur: '3.8' },
      { exchange_date: '2025-03-10', usd: '3.7', eur: '3.9' },
    ],
    cryptoRates: {},
    accountTaxCategories: [],
    revaluedTaxCategories: [],
    deposits: [],
    employees: [],
    salaries: [],
    openings: [],
    recoveryDayValues: [],
    taxRate: { tax_rate: '0.23' },
    registered: [],
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(loadSecuritiesFairValueInputs).mockReset();
  vi.mocked(businessTransactionsSumFromLedgerRecords).mockReset();
});

describe('a kind the business has not set up', () => {
  it.each([
    'revaluation',
    'bankDepositsRevaluation',
    'taxExpenses',
    'depreciation',
    'recoveryReserve',
    'vacationReserve',
    'securitiesFairValue',
  ] as const)('has no inputs: %s', async kind => {
    const unset = {
      ...ADMIN_CONTEXT,
      general: { taxCategories: {} },
      authorities: {},
      bankDeposits: {},
      depreciation: {},
      salaries: {},
      foreignSecurities: { taxCategories: {} },
    } as unknown as AdminContext;
    expect(await read(kind, YEAR_END, unset)).toEqual([]);
  });
});

describe('securities fair value', () => {
  function security(id: string, overrides: Partial<SecurityFairValueInput> = {}) {
    return {
      securityBusinessId: id,
      name: `Security ${id}`,
      currencyCode: Currency.Usd,
      price: null,
      history: [
        {
          id: `buy-${id}`,
          trade_date: '2024-01-10',
          trade_type: 'קניה',
          security: '1111111',
          nv: '10',
          transaction_type: 'קניה',
          trade_price: '100',
          trade_currency: 'דולר ארה"ב',
          settlement_currency: 'דולר ארה"ב',
          net_value_trade_currency: '-1000.00',
          net_value_settlement_currency: '-1000.00',
          net_value_nis: '-3700.00',
          is_cancel_transaction: 'לא',
          payment_type: null,
          trade_gross_value_trade_currency: null,
          bank_number: 12,
          branch_number: 600,
          account_number: 111_111,
        },
      ],
      ...overrides,
    } as unknown as SecurityFairValueInput;
  }
  const holds = (...inputs: SecurityFairValueInput[]) =>
    vi.mocked(loadSecuritiesFairValueInputs).mockResolvedValue(inputs);

  it('misses the price of the one holding that has none, by name; entering it completes the list', async () => {
    const priced = security('a', { price: { price: 110, currency: Currency.Usd } });
    holds(priced, security('b'));

    const before = await read('securitiesFairValue');
    expect(missingIds(before)).toEqual(['price-b']);
    expect(byId(before, 'price-b')).toMatchObject({
      kind: 'SECURITY_PRICE',
      subject: 'Security b',
      subjectId: 'b',
      issue: expect.stringContaining('No price is set for 2024-12-31'),
    });

    holds(priced, security('b', { price: { price: 90, currency: Currency.Usd } }));
    const after = await read('securitiesFairValue');
    expect(after.map(({ id, issue }) => [id, issue])).toEqual([
      ['price-a', null],
      ['cost-a', null],
      ['price-b', null],
      ['cost-b', null],
      ['rate-USD', null],
    ]);
  });

  it('misses a price in another currency than the holding', async () => {
    holds(security('a', { price: { price: 110, currency: Currency.Eur } }));
    expect(byId(await read('securitiesFairValue'), 'price-a').issue).toContain(
      'is in EUR, but the holding is in USD',
    );
  });

  it('takes the latest price as an estimate until the date has passed, however old', async () => {
    const marketPrice = {
      price: 110,
      currency: Currency.Usd,
      date: '2024-12-30' as TimelessDateString,
      splitAdjustmentConfirmed: true,
    };
    holds(security('a', { marketPrice }));
    expect(missingIds(await read('securitiesFairValue'))).toEqual([]);

    // months old: no price of the year end, on either side of it
    holds(security('a', { marketPrice: { ...marketPrice, date: '2024-08-15' as never } }));
    expect(missingIds(await read('securitiesFairValue'))).toEqual(['price-a']);

    vi.setSystemTime(new Date('2024-12-30T10:00:00Z'));
    const inputs = await read('securitiesFairValue');
    expect(byId(inputs, 'price-a')).toMatchObject({
      required: true,
      estimated: true,
      issue: 'There is no price for 2024-12-31 yet: the one of 2024-08-15 is used',
    });
    expect(missingIds(inputs)).not.toContain('price-a');
    expect(vi.mocked(loadSecuritiesFairValueInputs)).toHaveBeenLastCalledWith(
      expect.anything(),
      OWNER,
      YEAR_END,
      { estimate: true },
    );
  });

  it('does not require a price of a holding left out of the entry for its cost', async () => {
    const [bought] = security('a').history;
    // transferred in: the cost of the units is not known
    const transferredIn = {
      ...bought!,
      trade_type: 'העברה לזכות הפקדון',
      transaction_type: 'העברה לזכות הפקדון',
      net_value_trade_currency: '0',
      net_value_settlement_currency: '0',
    };
    holds(security('a', { history: [transferredIn] }));
    const inputs = await read('securitiesFairValue');
    expect(byId(inputs, 'cost-a').issue).toContain('left out of the entry');
    expect(byId(inputs, 'price-a')).toMatchObject({
      required: false,
      issue: expect.stringContaining('No price is set'),
    });
    expect(missingIds(inputs)).toEqual([]);
  });

  it('still needs a price before the date when none is known at all', async () => {
    vi.setSystemTime(new Date('2024-08-30T10:00:00Z'));
    holds(security('a'));
    expect(missingIds(await read('securitiesFairValue'))).toContain('price-a');
  });

  it('points out a holding whose currency is unknown, without requiring it', async () => {
    const [bought] = security('a').history;
    holds(
      security('a', {
        currencyCode: null,
        history: [{ ...bought!, trade_currency: null, settlement_currency: null } as never],
      }),
    );
    const inputs = await read('securitiesFairValue');
    expect(inputs.map(({ id, required }) => [id, required])).toEqual([['cost-a', false]]);
    expect(inputs[0]!.issue).toContain('It is left out of the entry');
  });
});

describe('exchange rates', () => {
  const rateOf = async (period = YEAR_END) =>
    byId(await read('bankDepositsRevaluation', period), 'rate-USD').issue;

  beforeEach(() => {
    data.deposits = [{ owner_id: OWNER, currency: 'USD', open_date: '2024-02-01', close_date: null }];
  });

  it('is there with the date’s own rate', async () => {
    expect(await rateOf()).toBeNull();
  });

  it('is there with the last rate before a weekend, once a later one is stored', async () => {
    data.rates[0]!.exchange_date = '2024-12-29';
    expect(await rateOf()).toBeNull();
  });

  it('is missing while no later rate says that the last one before the date is final', async () => {
    data.rates = [{ exchange_date: '2024-12-29', usd: '3.6' }];
    expect(await rateOf()).toContain('are of 2024-12-29');
  });

  it('is missing when the stored rates have a gap around the date', async () => {
    data.rates[0]!.exchange_date = '2024-12-01';
    expect(await rateOf()).toContain('are of 2024-12-01');
  });

  it('is missing with no rate stored, or none of the currency', async () => {
    data.rates = [data.rates[1]!];
    expect(await rateOf()).toBe('No USD exchange rate is stored for 2024-12-31');
    data.rates.push({ exchange_date: '2024-12-31', eur: '3.8' });
    expect(await rateOf()).toBe('No USD exchange rate is stored for 2024-12-31');
  });

  it('is estimated from the latest one through the date itself, and needed the day after', async () => {
    data.rates = [{ exchange_date: '2024-08-15', usd: '3.6' }];
    for (const now of ['2024-08-30T10:00:00Z', '2024-12-31T10:00:00Z']) {
      vi.setSystemTime(new Date(now));
      const inputs = await read('bankDepositsRevaluation');
      expect(byId(inputs, 'rate-USD')).toMatchObject({
        estimated: true,
        issue: 'There is no USD exchange rate for 2024-12-31 yet: the one of 2024-08-15 is used',
      });
      expect(missingIds(inputs)).toEqual([]);
    }
    vi.setSystemTime(new Date('2025-01-01T10:00:00Z'));
    const inputs = await read('bankDepositsRevaluation');
    expect(byId(inputs, 'rate-USD').estimated).toBe(false);
    expect(missingIds(inputs)).toEqual(['rate-USD']);
  });

  it('is missing before the date too when no rate can stand in', async () => {
    vi.setSystemTime(new Date('2024-08-30T10:00:00Z'));
    data.rates = [{ exchange_date: '2024-08-15', eur: '3.8' }];
    expect(missingIds(await read('bankDepositsRevaluation'))).toEqual(['rate-USD']);
  });

  it('is estimated for a crypto currency at today’s rate', async () => {
    vi.setSystemTime(new Date('2024-08-30T10:00:00Z'));
    data.deposits[0]!.currency = 'ETH';
    data.cryptoRates = { [Currency.Eth]: 2500 };
    data.rates = [{ exchange_date: '2024-08-29', usd: '3.6' }];
    expect(byId(await read('bankDepositsRevaluation'), 'rate-ETH')).toMatchObject({
      estimated: true,
      issue: 'There is no ETH exchange rate for 2024-12-31 yet: the one of 2024-08-30 is used',
    });
  });
});

describe('bank deposits revaluation', () => {
  it('needs the rates of the business’s own foreign deposits held on the date', async () => {
    data.deposits = [
      { owner_id: OWNER, currency: 'USD', open_date: '2024-02-01', close_date: '2025-02-01' },
      { owner_id: OWNER, currency: 'USD', open_date: null, close_date: null },
      { owner_id: OWNER, currency: 'ILS', open_date: '2024-02-01', close_date: null },
      { owner_id: OWNER, currency: 'EUR', open_date: '2023-02-01', close_date: '2024-06-01' },
      { owner_id: OWNER, currency: 'GBP', open_date: '2025-02-01', close_date: null },
      { owner_id: 'other', currency: 'JPY', open_date: '2024-02-01', close_date: null },
    ];
    expect((await read('bankDepositsRevaluation')).map(({ subject }) => subject)).toEqual(['USD']);
  });
});

describe('exchange revaluation', () => {
  it('needs the rate of every account currency and of those a flagged tax category holds', async () => {
    data.accountTaxCategories = [
      { id: 'usd-account', currency: 'USD' },
      { id: 'ils-account', currency: 'ILS' },
      { id: 'eth-account', currency: 'ETH' },
    ];
    data.revaluedTaxCategories = [{ id: 'loan' }, { id: 'usd-account' }];
    vi.mocked(businessTransactionsSumFromLedgerRecords).mockResolvedValue({
      businessTransactionsSum: [
        { businessId: 'loan', EUR: { total: 100 }, GBP: { total: 0 }, ILS: { total: 380 } },
      ],
    } as never);

    const inputs = await read('revaluation');
    expect(inputs.map(({ subject }) => subject)).toEqual(['ETH', 'EUR', 'USD']);
    expect(missingIds(inputs)).toEqual(['rate-ETH']);

    data.cryptoRates = { [Currency.Eth]: 3000 };
    expect(missingIds(await read('revaluation'))).toEqual([]);
  });

  it('needs nothing without foreign currency, and reads no balances', async () => {
    data.accountTaxCategories = [{ id: 'ils-account', currency: 'ILS' }];
    expect(await read('revaluation')).toEqual([]);
    expect(businessTransactionsSumFromLedgerRecords).not.toHaveBeenCalled();
  });
});

const EMPLOYEE = {
  business_id: 'employee-1',
  first_name: 'Zebulon',
  last_name: 'Quill',
  start_work_date: '2024-01-01',
  end_work_date: null,
};
function salaryYear(overrides: Record<string, Row> = {}): Row[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = `2024-${String(index + 1).padStart(2, '0')}`;
    return {
      employee_id: EMPLOYEE.business_id,
      month,
      job_percentage: '100',
      base_salary: '10000',
      vacation_days_taken: '0',
      vacation_days_balance: null,
      ...overrides[month],
    };
  });
}

describe('vacation reserve', () => {
  beforeEach(() => {
    data.employees = [EMPLOYEE];
  });

  it('misses a December balance that would be rebuilt from the start of work', async () => {
    data.salaries = salaryYear();
    const inputs = await read('vacationReserve');
    expect(missingIds(inputs)).toEqual(['vacation-balance-employee-1']);
    expect(inputs[0]).toMatchObject({
      kind: 'VACATION_BALANCE',
      subject: 'Zebulon Quill',
      subjectId: 'employee-1',
      issue: expect.stringContaining('computed from the months since 2024-01'),
    });
  });

  it('has it from the December salary record, or an opening balance as of December', async () => {
    data.salaries = salaryYear({ '2024-12': { vacation_days_balance: '7' } });
    expect(missingIds(await read('vacationReserve'))).toEqual([]);

    data.salaries = salaryYear();
    data.openings = [{ employee_id: 'employee-1', as_of_month: '2024-12', vacation_days: '7' }];
    expect(missingIds(await read('vacationReserve'))).toEqual([]);
  });

  it('does not ask for a recorded balance of an employee hired in December', async () => {
    data.employees = [{ ...EMPLOYEE, start_work_date: '2024-12-01' }];
    data.salaries = salaryYear().slice(-1);
    expect(missingIds(await read('vacationReserve'))).toEqual([]);
  });

  it('misses the balance and the wage without a December salary record', async () => {
    data.salaries = salaryYear().slice(0, -1);
    const inputs = await read('vacationReserve');
    expect(missingIds(inputs)).toEqual(['vacation-balance-employee-1', 'wage-employee-1']);
    expect(byId(inputs, 'wage-employee-1').issue).toContain('no salary record for 2024-12');
  });

  it('is estimated from the latest salary record while the year is running', async () => {
    data.salaries = salaryYear().slice(0, 8);
    vi.setSystemTime(new Date('2024-09-15T10:00:00Z'));
    const running = await read('vacationReserve');
    expect(running.map(({ id, estimated, issue }) => [id, estimated, issue])).toEqual([
      [
        'vacation-balance-employee-1',
        true,
        'There is no vacation balance for 2024-12 yet: the one at the end of 2024-08 is used',
      ],
      [
        'wage-employee-1',
        true,
        'There is no salary record for 2024-12 yet: the wage of 2024-08 is used',
      ],
    ]);
    expect(missingIds(running)).toEqual([]);

    // the same data after the year ended
    vi.setSystemTime(new Date('2025-01-01T10:00:00Z'));
    expect(missingIds(await read('vacationReserve'))).toEqual([
      'vacation-balance-employee-1',
      'wage-employee-1',
    ]);
  });

  it('is missing in a running year with nothing to estimate from', async () => {
    vi.setSystemTime(new Date('2024-09-15T10:00:00Z'));
    expect(missingIds(await read('vacationReserve'))).toEqual([
      'vacation-balance-employee-1',
      'wage-employee-1',
    ]);
  });

  it('leaves out an employee who left by the year end', async () => {
    data.employees = [{ ...EMPLOYEE, end_work_date: '2024-10-31' }];
    expect(await read('vacationReserve')).toEqual([]);
  });
});

describe('recovery reserve', () => {
  beforeEach(() => {
    data.employees = [EMPLOYEE];
    data.salaries = salaryYear();
    data.recoveryDayValues = [
      { year: 2024, day_value: '418' },
      { year: 2025, day_value: '418' },
    ];
  });

  it('has everything with the December record and the day values', async () => {
    const inputs = await read('recoveryReserve');
    expect(inputs.map(({ id, issue }) => [id, issue])).toEqual([
      ['salary-employee-1', null],
      ['recovery-day-value-2024', null],
      ['recovery-day-value-2025', null],
    ]);
  });

  it('misses the December record', async () => {
    data.salaries = salaryYear().slice(0, -1);
    expect(missingIds(await read('recoveryReserve'))).toEqual(['salary-employee-1']);
  });

  it('is estimated from the months so far while the year is running', async () => {
    data.salaries = salaryYear().slice(0, 8);
    // July and August need the value of 2025, which is not published yet
    data.recoveryDayValues = [{ year: 2024, day_value: '418' }];
    vi.setSystemTime(new Date('2024-09-15T10:00:00Z'));
    const running = await read('recoveryReserve');
    expect(byId(running, 'salary-employee-1')).toMatchObject({
      estimated: true,
      issue: 'There is no salary record for 2024-12 yet: the months up to 2024-08 are counted',
    });
    expect(byId(running, 'recovery-day-value-2025').estimated).toBe(true);
    expect(missingIds(running)).toEqual([]);

    data.salaries = [];
    expect(byId(await read('recoveryReserve'), 'salary-employee-1').issue).toContain(
      'nothing is counted',
    );

    vi.setSystemTime(new Date('2025-01-01T10:00:00Z'));
    expect(missingIds(await read('recoveryReserve'))).toEqual(['salary-employee-1']);
  });

  it('only points out a value not published yet, and requires one with no stand-in', async () => {
    data.recoveryDayValues = [{ year: 2024, day_value: '418' }];
    const inputs = await read('recoveryReserve');
    expect(byId(inputs, 'recovery-day-value-2025')).toMatchObject({
      required: false,
      issue: expect.stringContaining('the one of 2024 is used'),
    });
    expect(missingIds(inputs)).toEqual([]);

    data.recoveryDayValues = [{ year: 2025, day_value: '418' }];
    expect(missingIds(await read('recoveryReserve'))).toEqual(['recovery-day-value-2024']);
  });
});

describe('depreciation', () => {
  it('points out the asset register, and requires nothing', async () => {
    const inputs = await read('depreciation');
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ kind: 'ASSET_REGISTER', required: false });
    expect(inputs[0]!.issue).toContain('2024');
  });
});

describe('tax expenses', () => {
  it('requires the year’s tax rate', async () => {
    expect(missingIds(await read('taxExpenses'))).toEqual([]);
    data.taxRate = undefined;
    expect(missingIds(await read('taxExpenses'))).toEqual(['corporate-tax-rate']);
  });

  it('points out the other entries that are not generated yet', async () => {
    data.registered = [{ kind: 'REVALUATION', period: YEAR_END, charge_id: 'charge-1' }];
    const inputs = await read('taxExpenses');
    expect(byId(inputs, 'charge-revaluation').issue).toBeNull();
    expect(byId(inputs, 'charge-depreciation')).toMatchObject({
      required: false,
      subject: 'Depreciation charge for 2024',
      issue: expect.stringContaining('not generated yet'),
    });
  });
});

describe('yearEndInputsMissingError', () => {
  it('names each missing input, an employee by ID only', async () => {
    data.employees = [EMPLOYEE];
    data.salaries = salaryYear();
    const error = yearEndInputsMissingError(
      { ownerId: OWNER, kind: 'vacationReserve', period: YEAR_END },
      missingRequiredInputs(await read('vacationReserve')),
    );
    expect(error.extensions).toEqual({
      code: YEAR_END_INPUTS_MISSING_CODE,
      kind: 'vacationReserve',
      missingInputs: [{ kind: 'VACATION_BALANCE', subjectId: 'employee-1' }],
    });
    expect(error.message.split('\n')).toEqual([
      'Vacation reserves charge for 2024 was not generated, because data it is computed from is missing',
      expect.stringMatching(
        /^Employee employee-1: No vacation balance is recorded for 2024-12/,
      ),
      "Record a missing vacation balance as an opening balance on the employee's leave tab",
    ]);
    expect(error.message).not.toContain('Zebulon');
  });
});
