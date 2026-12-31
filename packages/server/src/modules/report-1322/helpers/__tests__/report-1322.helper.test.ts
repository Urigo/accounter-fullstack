import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency, SecurityTradeType } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ExchangeRateNotAvailableError } from '../../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { securityExecutionEventDate } from '../../../foreign-securities/helpers/security-event-date.helper.js';
import { tradeTypeToRaw } from '../../../foreign-securities/helpers/security-execution-enums.helper.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityAccountCoverageProvider } from '../../../foreign-securities/providers/security-account-coverage.provider.js';
import { SecurityBusinessesProvider } from '../../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityEventDatesProvider } from '../../../foreign-securities/providers/security-event-dates.provider.js';
import type { SecurityExecutionRow } from '../../../foreign-securities/types.js';
import { PriceIndexesProvider } from '../../../price-indexes/providers/price-indexes.provider.js';
import { PriceIndexNotAvailableError } from '../../../price-indexes/helpers/price-index.helper.js';
import { loadReport1322Input } from '../report-1322-input.helper.js';
import { applyReport1322Change } from '../report-1322-settings.helper.js';
import {
  buildReport1322,
  DEFAULT_REPORT_1322_SETTINGS,
  type Report1322Settings,
} from '../report-1322.helper.js';

/* From the bank's executions to the forms. Every provider is mocked and all values are made up. */

const OWNER_ID = 'owner-business';
const USD_LABEL = 'דולר ארה"ב';
const ILS_LABEL = 'שקל חדש';
const RATES: Record<string, number> = {
  '2024-01-10': 3.5,
  '2024-06-10': 3.6,
  '2025-03-12': 3.8,
  '2025-08-12': 3.4,
};

const execution = (
  id: string,
  type: SecurityTradeType,
  tradeDate: TimelessDateString,
  units: number,
  dollars: number,
  overrides: Partial<SecurityExecutionRow> = {},
) =>
  ({
    id,
    trade_type: tradeTypeToRaw[type],
    trade_date: tradeDate,
    owner_id: OWNER_ID,
    security: '7654321',
    symbol: 'MOCK',
    isin: 'US0000000001',
    issuer_country_code: 'US',
    bank_number: 12,
    branch_number: 600,
    account_number: 111_111,
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    commissions_currency: null,
    trade_commission_value_nis: null,
    trade_commission_value_trade_currency: null,
    nv: String(units),
    trade_gross_value_trade_currency: String(dollars),
    net_value_trade_currency: String(dollars),
    net_value_settlement_currency: String(dollars),
    net_value_nis: '0',
    payment_type: null,
    is_cancel_transaction: 'לא',
    foreign_tax_value_settlement_currency: null,
    israel_tax_value_by_payments_settlement_currency: null,
    capital_tax_value_settlement_currency: null,
    trade_gross_value_nis: null,
    security_business_id: 'security-business',
    ...overrides,
  }) as SecurityExecutionRow & { security_business_id: string | null };

const commission = (shekels: number): Partial<SecurityExecutionRow> => ({
  commissions_currency: ILS_LABEL,
  trade_commission_value_nis: String(shekels),
});

type World = {
  ratio?: number;
  /** The first day the index table has an index for */
  indexFrom?: TimelessDateString;
  /** The month whose index is missing on a day, YYYY-MM-01 */
  missingIndexAt?: (date: TimelessDateString) => string | null;
  isTradable?: (security: string) => boolean | null;
};

/** What the forms are computed from: the given executions, and the made-up rates and index */
async function load(
  all: SecurityExecutionRow[],
  {
    ratio = 1.02,
    indexFrom = '1951-10-01',
    missingIndexAt = () => null,
    isTradable = () => true,
  }: World = {},
) {
  const providers = new Map<unknown, unknown>([
    [
      SecurityEventDatesProvider,
      { getEventDate: async (row: SecurityExecutionRow) => securityExecutionEventDate(row) },
    ],
    [
      AdminContextProvider,
      { getVerifiedAdminContext: async () => ({ defaultLocalCurrency: Currency.Ils }) },
    ],
    [
      ForeignSecuritiesProvider,
      {
        getOwnerExecutionsByTradeDates: async (params: {
          fromDate: TimelessDateString;
          toDate: TimelessDateString;
          tradeTypes: SecurityTradeType[];
        }) =>
          all.filter(
            row =>
              row.trade_date >= params.fromDate &&
              row.trade_date <= params.toDate &&
              params.tradeTypes.map(type => tradeTypeToRaw[type]).includes(row.trade_type),
          ),
        getSecurityOwnerHistory: async () => all,
      },
    ],
    [
      ExchangeProvider,
      {
        getExchangeRates: async (_from: Currency, _to: Currency, date: TimelessDateString) => {
          const rate = RATES[date];
          if (rate == null) {
            throw new ExchangeRateNotAvailableError(`No mock rate for ${date}`);
          }
          return rate;
        },
      },
    ],
    [SecurityAccountCoverageProvider, { getAccountsLastReadDates: async () => [] }],
    [
      SecurityBusinessesProvider,
      {
        getSecurityBusinessOfExecution: async (_ownerId: string, row: SecurityExecutionRow) => {
          const marking = isTradable(row.security);
          return marking == null ? null : { is_tradable: marking };
        },
      },
    ],
    [
      PriceIndexesProvider,
      {
        getMissingKnownPeriod: async (date: TimelessDateString) => missingIndexAt(date),
        linkAmount: async (amount: number, from: { date: TimelessDateString }) => {
          if (from.date < indexFrom) {
            throw new PriceIndexNotAvailableError(120_010, from);
          }
          return {
          linkedAmount: amount * ratio,
          linkageDifference: amount * (ratio - 1),
          ratio,
          changePercent: (ratio - 1) * 100,
          fromIndex: { period: '2024-01-01' },
          toIndex: { period: '2025-02-01' },
        };
        },
      },
    ],
  ]);
  return loadReport1322Input(
    { get: (token: unknown) => providers.get(token) } as unknown as Injector,
    { ownerId: OWNER_ID, year: 2025, localCurrency: Currency.Ils, locality: 'ISR' },
  );
}

type Typed = Record<string, string>;

/** The settings after a person types values while the forms are computed from these executions */
async function typeOver(all: SecurityExecutionRow[], values: Typed): Promise<Report1322Settings> {
  return applyReport1322Change(
    DEFAULT_REPORT_1322_SETTINGS,
    { cells: Object.entries(values).map(([cellId, value]) => ({ cellId, value })) },
    await load(all),
  );
}

async function report(
  all: SecurityExecutionRow[],
  { typed = {}, settings, ...world }: World & { typed?: Typed; settings?: Report1322Settings } = {},
) {
  const input = await load(all, world);
  return buildReport1322({
    ownerId: OWNER_ID,
    year: 2025,
    company: { name: 'Mock Ltd', taxFileNumber: '000000000' },
    taxRate: 23,
    settings: settings ?? (await typeOver(all, typed)),
    input,
  });
}

const { Buy, Sell, DividendPayment } = SecurityTradeType;
const firstBuy = execution('buy-1', Buy, '2024-01-10', 100, 1000, commission(50));
const secondBuy = execution('buy-2', Buy, '2024-06-10', 100, 1200, commission(30));
const marchSale = execution('sale', Sell, '2025-03-12', 150, 2400, commission(60));

type Report = Awaited<ReturnType<typeof report>>;
const failing = ({ checks }: Report) =>
  checks.filter(check => check.status === 'FAIL').map(check => check.key);
const check = ({ checks }: Report, key: string) => checks.find(item => item.key === key)!;

describe('report 1322 from executions', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-02-01T12:00:00Z'), toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives a line to each purchase a sale drew on, with its part of the commissions', async () => {
    const result = await report([firstBuy, secondBuy, marchSale]);

    expect(result.forms).toHaveLength(1);
    const [form] = result.forms;
    expect(form!.key).toBe('FOREIGN-H1');
    expect(form!.rows).toMatchObject([
      {
        id: 'sale/buy-1',
        security: 'MOCK (US0000000001)',
        quantity: 100,
        purchaseDate: '2024-01-10',
        originalPrice: 3550, // $1,000 × 3.5 + ₪50
        adjustedPrice: 3621, // × 1.02
        saleDate: '2025-03-12',
        consideration: 6040, // $1,600 × 3.8 − two thirds of ₪60
        realGain: 2419,
        loss: 0,
      },
      {
        id: 'sale/buy-2',
        quantity: 50,
        purchaseDate: '2024-06-10',
        originalPrice: 2175, // $600 × 3.6 + half of ₪30
        adjustedPrice: 2219, // 2,218.5
        consideration: 3020, // $800 × 3.8 − a third of ₪60
        realGain: 801,
        loss: 0,
      },
    ]);
    // the turnover is before commissions, as code 029: $2,400 × 3.8
    expect(form).toMatchObject({ gain: 3220, currentLossOffset: 0, salesTotal: 9120 });
    expect(result).toMatchObject({ salesTotal: 9120, annualTurnover: 9120, taxRate: 23 });
    expect(failing(result)).toEqual([]);
  });

  it('counts a purchase commission once when its units are sold in two sales', async () => {
    const result = await report([
      firstBuy,
      execution('first', Sell, '2025-03-12', 25, 400),
      execution('second', Sell, '2025-08-12', 75, 1200),
    ]);
    expect(
      result.forms.flatMap(form => form.rows).map(row => [row.saleId, row.purchaseCommission]),
    ).toEqual([
      ['first', 12.5],
      ['second', 37.5],
    ]);
  });

  it('keeps a sale with no known purchase in the turnover, on a line to fill in', async () => {
    const result = await report([marchSale]);
    expect(result.salesTotal).toBe(9120);
    expect(result.forms[0]!.rows).toMatchObject([
      { id: 'sale/unknown', originalPrice: null, consideration: 9060, realGain: null, loss: null },
    ]);
    expect(failing(result)).toEqual(['rows-complete']);

    const filledIn = await report([marchSale], {
      typed: {
          'row:sale/unknown:purchaseDate': '2023-05-01',
          'row:sale/unknown:originalPrice': '10000',
          'row:sale/unknown:indexRatio': '1.05',
        },
    });
    expect(filledIn.forms[0]).toMatchObject({ gain: 0, totalLoss: 940, lossesCarriedForward: 940 });
    expect(failing(filledIn)).toEqual([]);
  });

  it('puts a sale the bank took Israeli tax on on the withheld form, and asks for its 867', async () => {
    const taxed = { ...marchSale, israel_tax_value_by_payments_settlement_currency: '10' };
    const result = await report([firstBuy, secondBuy, taxed]);
    expect(result.forms[0]).toMatchObject({
      key: 'FOREIGN-WITHHELD',
      transactionSymbol: 60,
      withholdingAccounts: [{ bank: 12, branch: 600, account: 111_111 }],
    });
    expect(failing(result)).toEqual(['withholding-forms']);
    expect(
      failing(
        await report([firstBuy, secondBuy, taxed], {
          typed: { 'form:FOREIGN-WITHHELD:forms867Count': '1' },
        }),
      ),
    ).toEqual([]);
  });

  it('flags a loss after a dividend of the 24 months before it, until the loss is typed', async () => {
    const dividend = execution('dividend', DividendPayment, '2024-06-10', 0, 20);
    const lossSale = execution('sale', Sell, '2025-08-12', 100, 800);
    const result = await report([firstBuy, dividend, lossSale]);
    // ₪2,720 for what cost ₪3,550; the index plays no part
    expect(result.forms[0]!.rows).toMatchObject([{ realGain: 0, loss: 830 }]);
    expect(failing(result)).toEqual(['dividends-before-loss']);

    const reduced = await report([firstBuy, dividend, lossSale], {
      typed: { 'row:sale/buy-1:loss': '758' },
    });
    expect(reduced.lossesCarriedForward).toBe(758);
    expect(failing(reduced)).toEqual([]);
  });

  it('flags values nothing uses', async () => {
    const result = await report([firstBuy, secondBuy, marchSale], {
      typed: { 'row:gone:loss': '5' },
    });
    expect(check(result, 'unused-values').details).toEqual(['row:gone:loss']);
  });

  it('leaves out sales of securities marked as not traded, and lists them', async () => {
    const result = await report([firstBuy, secondBuy, marchSale], { isTradable: () => false });
    // $2,400 × 3.8, less $1,000 × 3.5 and $600 × 3.6
    expect(result).toMatchObject({
      forms: [],
      salesTotal: 0,
      annualTurnover: 0,
      nonTraded: { saleCount: 1, turnover: 9120, result: 3460 },
    });
    expect(check(result, 'not-traded')).toMatchObject({
      status: 'INFO',
      details: ['MOCK (US0000000001), 2025-03-12: 9120'],
    });
    // it is a choice of the owner, not something to fix
    expect(failing(result)).toEqual([]);
  });

  it('keeps sales of securities with no marking, and says so', async () => {
    const result = await report([firstBuy, secondBuy, marchSale], { isTradable: () => null });
    expect(result).toMatchObject({ salesTotal: 9120, annualTurnover: 9120 });
    expect(failing(result)).toEqual(['tradability-known']);
  });

  it('takes a security of unknown origin as Israeli, and says so', async () => {
    const unknown = { issuer_country_code: null, isin: null };
    const result = await report([
      { ...firstBuy, ...unknown },
      { ...secondBuy, ...unknown },
      { ...marchSale, ...unknown },
    ]);
    expect(result.forms[0]!.key).toBe('LOCAL-H1');
    expect(failing(result)).toEqual(['issuer-country']);
  });

  it('flags typed totals that do not add up', async () => {
    const result = await report([firstBuy, secondBuy, marchSale], {
      typed: { 'form:FOREIGN-H1:56': '5000', 'form:FOREIGN-H1:63': '4000' },
    });
    expect(failing(result)).toEqual(['turnover', 'losses']);
  });

  describe('typed values whose figure changes under them', () => {
    const wholeSale = execution('sale', Sell, '2025-03-12', 100, 1600);
    const price = 'row:sale/buy-2:originalPrice';

    it('flags a typed price when an older purchase takes part of its units', async () => {
      const settings = await typeOver([secondBuy, wholeSale], { [price]: '5000' });
      expect(failing(await report([secondBuy, wholeSale], { settings }))).toEqual([]);

      // 60 units of an older purchase are read later: only 40 are now of the second one
      const older = execution('buy-1', Buy, '2024-01-10', 60, 600);
      const result = await report([older, secondBuy, wholeSale], { settings });
      expect(failing(result)).toEqual(['changed-values']);
      expect(check(result, 'changed-values').details).toEqual([
        'MOCK (US0000000001), bought 2024-06-10, sold 2025-03-12: the original price was typed as 5000 over 4350 for 100 units, and now comes to 1740 for 40 units',
      ]);
      expect(result.changedCells).toEqual([{ cellId: price, value: '5000' }]);

      // typing it again confirms it
      const again = await typeOver([older, secondBuy, wholeSale], { [price]: '5000' });
      expect(failing(await report([older, secondBuy, wholeSale], { settings: again }))).toEqual([]);
    });

    it('flags a typed form total when its lines change, and what the bank said of a sale', async () => {
      const settings = await typeOver([firstBuy, wholeSale], {
        'form:FOREIGN-H1:13': '2509',
        'sale:sale:withheld': 'false',
      });
      const corrected = {
        ...wholeSale,
        net_value_settlement_currency: '1700',
        trade_gross_value_trade_currency: '1700',
        israel_tax_value_by_payments_settlement_currency: '10',
      };
      expect(check(await report([firstBuy, corrected], { settings }), 'changed-values').details)
        .toEqual([
          'Form 1322 of assets abroad, January to June: field 13 was typed as 2509 over 2459, and now comes to 2839',
          'MOCK (US0000000001), 2025-03-12: whether tax was withheld was typed as no over no, and now comes to yes',
        ]);
    });

    it('does not take a change of the rules for a change of the sale', async () => {
      const settings = await typeOver([firstBuy, wholeSale], { 'sale:sale:withheld': 'false' });
      const result = await report([firstBuy, wholeSale], {
        settings: { ...settings, withholdingRule: 'ALL_WITHHELD' },
      });
      expect(check(result, 'changed-values').status).toBe('PASS');
    });
  });

  it('flags a typed gain that is not the total of its lines', async () => {
    const result = await report([firstBuy, secondBuy, marchSale], {
      typed: { 'form:FOREIGN-H1:13': '0' },
    });
    expect(failing(result)).toEqual(['gain-total']);
    expect(check(result, 'gain-total').details).toEqual([
      'Form 1322 of assets abroad, January to June: field 13 is 0, and the gains of its lines come to 3220',
    ]);
  });

  it('comes to code 029 to the shekel when several forms round', async () => {
    const shekelSale = (id: string, country: string) =>
      execution(id, Sell, '2025-03-12', 1, 100.5, {
        issuer_country_code: country,
        trade_currency: ILS_LABEL,
        settlement_currency: ILS_LABEL,
      });
    const shekelBuy = execution('buy', Buy, '2024-01-10', 2, 100, {
      trade_currency: ILS_LABEL,
      settlement_currency: ILS_LABEL,
    });
    const result = await report([shekelBuy, shekelSale('one', 'IL'), shekelSale('two', 'US')]);
    expect(result.forms.map(form => [form.key, form.salesTotal])).toEqual([
      ['LOCAL-H1', 101],
      ['FOREIGN-H1', 100],
    ]);
    expect(result).toMatchObject({ salesTotal: 201, annualTurnover: 201 });
    expect(check(result, 'turnover').status).toBe('PASS');
  });

  it('does not let a typed field 56 pass for code 029, by a shekel either', async () => {
    const result = await report([firstBuy, secondBuy, marchSale], {
      typed: { 'form:FOREIGN-H1:56': '9121' },
    });
    expect(result).toMatchObject({ salesTotal: 9121, annualTurnover: 9120 });
    expect(failing(result)).toEqual(['turnover']);
  });

  it('flags lines linked by an index older than the one of their days', async () => {
    const missingIndexAt = (date: TimelessDateString) =>
      date === '2025-03-12' ? '2025-01-01' : null;
    const result = await report([firstBuy, marchSale, secondBuy], { missingIndexAt });
    expect(failing(result)).toEqual(['index-known']);
    expect(check(result, 'index-known').details).toEqual([
      'MOCK (US0000000001), bought 2024-01-10, sold 2025-03-12: the index of 2025-01 is missing',
      'MOCK (US0000000001), bought 2024-06-10, sold 2025-03-12: the index of 2025-01 is missing',
    ]);

    const typed = { 'row:sale/buy-1:indexRatio': '1.03', 'row:sale/buy-2:indexRatio': '1.01' };
    expect(failing(await report([firstBuy, marchSale, secondBuy], { missingIndexAt, typed })))
      .toEqual([]);
  });

  it('keeps the purchases of a sale when one of them is older than the index table', async () => {
    const oldBuy = execution('buy-1', Buy, '2005-01-10', 100, 1000, commission(50));
    RATES['2005-01-10'] = 4.4;
    const result = await report([oldBuy, secondBuy, marchSale], { indexFrom: '2006-01-01' });
    expect(result.forms[0]!.rows).toMatchObject([
      {
        id: 'sale/buy-1',
        purchaseDate: '2005-01-10',
        originalPrice: 4450,
        indexRatio: null,
        realGain: null,
      },
      { id: 'sale/buy-2', originalPrice: 2175, indexRatio: 1.02, realGain: 801 },
    ]);
    expect(failing(result)).toEqual(['rows-complete', 'bought-before-2006']);
    expect(check(result, 'rows-complete').details).toEqual([
      'MOCK (US0000000001), bought 2005-01-10, sold 2025-03-12: Accounter has no price index for the purchase or the sale',
    ]);
  });

  it('has no forms for a year without sales', async () => {
    const result = await report([firstBuy]);
    expect(result).toMatchObject({ forms: [], salesTotal: 0, lossesCarriedForward: 0 });
    expect(failing(result)).toEqual([]);
  });
});
