import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { SecurityExecutionRow } from '../../types.js';
import {
  calculateCpiCapitalGain,
  calculateDisposalPnL,
  compareWithBankProfitLoss,
  costBasisProblem,
  getDisposalProceeds,
  getExecutionBankRate,
  isDisposalExecution,
  lowerOfTwo,
} from '../security-disposal.helper.js';

/*
 * The arithmetic of a disposal out of FIFO lots. All values are made up.
 */

const USD_LABEL = 'דולר ארה"ב';

describe('calculateDisposalPnL', () => {
  it('splits the local PnL of a single lot into price and rate PnL', () => {
    // 400 units bought at 1.00 when the dollar was 3.80, sold at 1.02 when it was 3.60
    const pnl = calculateDisposalPnL({
      proceedsForeign: 408,
      saleRate: 3.6,
      lots: [{ units: 400, costForeign: 400, rate: 3.8 }],
    });

    expect(pnl.originCurrencyPnL).toBeCloseTo(8, 6);
    expect(pnl.pricePnL).toBeCloseTo(28.8, 6);
    expect(pnl.ratePnL).toBeCloseTo(-80, 6);
    expect(pnl.localPnL).toBeCloseTo(-51.2, 6);
    expect(pnl.pricePnL + pnl.ratePnL).toBeCloseTo(pnl.localPnL, 6);
    expect(pnl.costLocal).toBeCloseTo(1520, 6);
    expect(pnl.proceedsLocal).toBeCloseTo(1468.8, 6);
  });

  it('breaks the PnL down by lot, sharing the proceeds by units', () => {
    const pnl = calculateDisposalPnL({
      proceedsForeign: 480,
      saleRate: 3.6,
      lots: [
        { units: 10, costForeign: 100, rate: 3.5 },
        { units: 30, costForeign: 330, rate: 3.7 },
      ],
    });

    expect(pnl.lots.map(lot => lot.proceedsForeign)).toEqual([120, 360]);
    expect(pnl.lots[0]!.ratePnL).toBeCloseTo(10, 6);
    expect(pnl.lots[0]!.localPnL).toBeCloseTo(82, 6);
    expect(pnl.lots[1]!.ratePnL).toBeCloseTo(-33, 6);
    expect(pnl.lots[1]!.localPnL).toBeCloseTo(75, 6);
    expect(pnl.originCurrencyPnL).toBeCloseTo(50, 6);
    expect(pnl.pricePnL).toBeCloseTo(180, 6);
    expect(pnl.ratePnL).toBeCloseTo(-23, 6);
    expect(pnl.localPnL).toBeCloseTo(157, 6);
  });

  it('has no rate PnL in the local currency', () => {
    const pnl = calculateDisposalPnL({
      proceedsForeign: 1100,
      saleRate: 1,
      lots: [{ units: 10, costForeign: 1000, rate: 1 }],
    });

    expect(pnl.ratePnL).toBe(0);
    expect(pnl.localPnL).toBeCloseTo(100, 6);
  });
});

describe('getExecutionBankRate', () => {
  it("reads the bank's own rate when it reports one", () => {
    expect(
      getExecutionBankRate({
        personal_currency_rate: '3.7',
        trade_gross_value_trade_currency: '100',
        trade_gross_value_nis: '380',
      }),
    ).toEqual({ rate: 3.7, derived: false });
  });

  it('derives it from the gross values otherwise', () => {
    expect(
      getExecutionBankRate({
        personal_currency_rate: '-1',
        trade_gross_value_trade_currency: '-100',
        trade_gross_value_nis: '-370',
      }),
    ).toEqual({ rate: 3.7, derived: true });
  });

  it('is null when there is neither', () => {
    expect(
      getExecutionBankRate({
        personal_currency_rate: '-1',
        trade_gross_value_trade_currency: '0',
        trade_gross_value_nis: '0',
      }),
    ).toBeNull();
  });
});

describe('lowerOfTwo', () => {
  it('takes the smaller of two gains', () => {
    expect(lowerOfTwo(50, 80)).toBe(50);
    expect(lowerOfTwo(80, 50)).toBe(50);
  });

  it('takes the smaller of two losses', () => {
    expect(lowerOfTwo(-50, -80)).toBe(-50);
  });

  it('is nothing when one is a gain and the other a loss', () => {
    expect(lowerOfTwo(28.8, -51.2)).toBe(0);
    expect(lowerOfTwo(-10, 40)).toBe(0);
  });
});

describe('compareWithBankProfitLoss', () => {
  // the single-lot sale above: price 28.8, rate −80, local −51.2
  const pnl = calculateDisposalPnL({
    proceedsForeign: 408,
    saleRate: 3.6,
    lots: [{ units: 400, costForeign: 400, rate: 3.8 }],
  });
  const bank = {
    nominal_profit_loss_nis: '-51.2',
    nominal_profit_loss_linkage: '80',
    real_profit_loss_nis: '0',
  };

  it('agrees with a bank that reports a fall in the rate as a positive linkage and the lower of two', () => {
    expect(compareWithBankProfitLoss({ execution: bank, pnl, isForeign: true })).toEqual([]);
  });

  it('agrees with a bank that reports a rise in the rate as a positive linkage', () => {
    // 1,000 bought at 3.50, sold for 1,100 at 3.70: rate 1,000 × 0.20 = 200, local 4,070 − 3,500
    // = 570, price 100 × 3.70 = 370 — and the bank's real PnL is its nominal one less the linkage
    expect(
      compareWithBankProfitLoss({
        execution: {
          nominal_profit_loss_nis: '570',
          nominal_profit_loss_linkage: '200',
          real_profit_loss_nis: '370',
        },
        pnl: calculateDisposalPnL({
          proceedsForeign: 1100,
          saleRate: 3.7,
          lots: [{ units: 10, costForeign: 1000, rate: 3.5 }],
        }),
        isForeign: true,
      }),
    ).toEqual([]);
  });

  it('allows for rounding', () => {
    expect(
      compareWithBankProfitLoss({
        execution: { ...bank, nominal_profit_loss_nis: '-52.5' },
        pnl,
        isForeign: true,
      }),
    ).toEqual([]);
  });

  it('reports each figure that disagrees, in our sign convention', () => {
    expect(
      compareWithBankProfitLoss({
        execution: {
          nominal_profit_loss_nis: '-60',
          nominal_profit_loss_linkage: '95',
          real_profit_loss_nis: '28.8',
        },
        pnl,
        isForeign: true,
      }),
    ).toEqual([
      { field: 'NOMINAL', ours: expect.closeTo(-51.2, 6), bank: -60 },
      { field: 'RATE', ours: expect.closeTo(-80, 6), bank: 95 },
      { field: 'REAL', ours: 0, bank: 28.8 },
    ]);
  });

  it("accepts a nominal PnL with the trade's commissions deducted", () => {
    expect(
      compareWithBankProfitLoss({
        execution: { ...bank, nominal_profit_loss_nis: '-61.2' },
        pnl,
        commissions: { disposalLocal: 10, lots: [{ local: 0, foreign: 0 }] },
        isForeign: true,
      }),
    ).toEqual([]);
  });

  it('only checks the nominal PnL of a security in the local currency', () => {
    expect(
      compareWithBankProfitLoss({
        execution: {
          nominal_profit_loss_nis: '100',
          nominal_profit_loss_linkage: '12',
          real_profit_loss_nis: '88',
        },
        pnl: calculateDisposalPnL({
          proceedsForeign: 1100,
          saleRate: 1,
          lots: [{ units: 10, costForeign: 1000, rate: 1 }],
        }),
        isForeign: false,
      }),
    ).toEqual([]);
  });

  it('checks nothing when the bank reports no PnL', () => {
    expect(
      compareWithBankProfitLoss({
        execution: {
          nominal_profit_loss_nis: '0',
          nominal_profit_loss_linkage: null,
          real_profit_loss_nis: '0',
        },
        pnl,
        isForeign: true,
      }),
    ).toEqual([]);
  });

  describe('a bond whose purchase commission the bank adds to its cost', () => {
    // bought at par for $150,000 at 3.20 with a $150 commission (₪480), redeemed at par for $150,000
    // at 3.10 with a $150 commission (₪465). The bank:
    // - nominal: 149,850 × 3.10 − 150,150 × 3.20 = −15,945
    // - linkage: 150,150 × (3.20 − 3.10) = 15,015
    // - real: −15,945 + 15,015 = −930, the commissions ($300 × 3.10)
    const bond = calculateDisposalPnL({
      proceedsForeign: 150_000,
      saleRate: 3.1,
      lots: [{ units: 150_000, costForeign: 150_000, rate: 3.2 }],
    });
    const commissions = { disposalLocal: 465, lots: [{ local: 480, foreign: 150 }] };
    const bondBank = {
      nominal_profit_loss_nis: '-15945',
      nominal_profit_loss_linkage: '15015',
      real_profit_loss_nis: '-930',
    };

    it('agrees on all three figures', () => {
      expect(
        compareWithBankProfitLoss({ execution: bondBank, pnl: bond, commissions, isForeign: true }),
      ).toEqual([]);
    });

    it('disagrees on the linkage and the real PnL without the commissions', () => {
      expect(
        compareWithBankProfitLoss({ execution: bondBank, pnl: bond, isForeign: true }).map(
          ({ field }) => field,
        ),
      ).toEqual(['NOMINAL', 'RATE', 'REAL']);
    });

    it('reports a difference beyond the tolerance, with our figures both with and without the commissions', () => {
      expect(
        compareWithBankProfitLoss({
          execution: {
            ...bondBank,
            nominal_profit_loss_linkage: '15100',
            real_profit_loss_nis: '-1000',
          },
          pnl: bond,
          commissions,
          isForeign: true,
        }),
      ).toEqual([
        {
          field: 'RATE',
          ours: expect.closeTo(-15_000, 6),
          oursWithCommissions: expect.closeTo(-15_015, 6),
          bank: 15_100,
        },
        { field: 'REAL', ours: 0, oursWithCommissions: expect.closeTo(-930, 6), bank: -1000 },
      ]);
    });

    it('agrees with a real PnL of the commissions when the rate rose', () => {
      // the same bond bought at 3.00 (commission ₪450): nominal 149,850 × 3.10 − 150,000 × 3.00
      // − 450 = 14,085, linkage 150,150 × 0.10 = 15,015, real 14,085 − 15,015 = −930
      expect(
        compareWithBankProfitLoss({
          execution: {
            nominal_profit_loss_nis: '14085',
            nominal_profit_loss_linkage: '15015',
            real_profit_loss_nis: '-930',
          },
          pnl: calculateDisposalPnL({
            proceedsForeign: 150_000,
            saleRate: 3.1,
            lots: [{ units: 150_000, costForeign: 150_000, rate: 3 }],
          }),
          commissions: { disposalLocal: 465, lots: [{ local: 450, foreign: 150 }] },
          isForeign: true,
        }),
      ).toEqual([]);
    });

    it('reports the nearer reading with the commissions when the rate rose and the real PnL is off', () => {
      // as above, the bank's real PnL a little beyond the tolerance from −930: lot by lot gives 0
      // (a price loss against a nominal gain), nominal less signed linkage gives −930
      expect(
        compareWithBankProfitLoss({
          execution: {
            nominal_profit_loss_nis: '14085',
            nominal_profit_loss_linkage: '15015',
            real_profit_loss_nis: '-935',
          },
          pnl: calculateDisposalPnL({
            proceedsForeign: 150_000,
            saleRate: 3.1,
            lots: [{ units: 150_000, costForeign: 150_000, rate: 3 }],
          }),
          commissions: { disposalLocal: 465, lots: [{ local: 450, foreign: 150 }] },
          isForeign: true,
        }),
      ).toEqual([
        { field: 'REAL', ours: 0, oursWithCommissions: expect.closeTo(-930, 6), bank: -935 },
      ]);
    });
  });

  describe('a single lot whose rate PnL goes the other way from its local PnL', () => {
    // 10 units bought for $1,000 at 3.70, sold for $1,100 at 3.60: price 100 × 3.60 = 360, rate
    // 1,000 × (3.60 − 3.70) = −100, local 3,960 − 3,700 = 260. The rate loss is outweighed by the
    // price gain, so lot by lot the lot adds no linkage (0), where the total comes to 100.
    const sale = calculateDisposalPnL({
      proceedsForeign: 1100,
      saleRate: 3.6,
      lots: [{ units: 10, costForeign: 1000, rate: 3.7 }],
    });
    const bank = {
      nominal_profit_loss_nis: '260',
      nominal_profit_loss_linkage: '0',
      real_profit_loss_nis: '260',
    };

    it('agrees with a bank that reports no linkage, as the per-lot rule predicts', () => {
      expect(compareWithBankProfitLoss({ execution: bank, pnl: sale, isForeign: true })).toEqual(
        [],
      );
    });

    it('still agrees with the linkage of the total rate PnL', () => {
      expect(
        compareWithBankProfitLoss({
          execution: { ...bank, nominal_profit_loss_linkage: '100' },
          pnl: sale,
          isForeign: true,
        }),
      ).toEqual([]);
    });

    it('disagrees with a linkage that is neither', () => {
      expect(
        compareWithBankProfitLoss({
          execution: { ...bank, nominal_profit_loss_linkage: '50' },
          pnl: sale,
          isForeign: true,
        }).map(({ field }) => field),
      ).toEqual(['RATE']);
    });
  });

  describe('a sale whose lots go different ways, which the bank works out lot by lot', () => {
    // 3,000 units sold for $3,600 at 3.20, out of three lots of 1,000:
    // | lot | cost   | rate | price | rate PnL | local | real | linkage |
    // | 1   | $1,000 | 3.90 |   640 |     −700 |   −60 |    0 |     700 |
    // | 2   | $1,100 | 3.25 |   320 |      −55 |   265 |  265 |       0 | (rate against local)
    // | 3   | $1,000 | 3.00 |   640 |      200 |   840 |  640 |     200 |
    // The bank: nominal 1,045, linkage 900, real 905. On the totals: linkage 555, real 1,045.
    const sale = calculateDisposalPnL({
      proceedsForeign: 3600,
      saleRate: 3.2,
      lots: [
        { units: 1000, costForeign: 1000, rate: 3.9 },
        { units: 1000, costForeign: 1100, rate: 3.25 },
        { units: 1000, costForeign: 1000, rate: 3 },
      ],
    });

    it('agrees with the per-lot linkage and real PnL', () => {
      expect(
        compareWithBankProfitLoss({
          execution: {
            nominal_profit_loss_nis: '1045',
            nominal_profit_loss_linkage: '900',
            real_profit_loss_nis: '905',
          },
          pnl: sale,
          isForeign: true,
        }),
      ).toEqual([]);
    });

    it('still agrees with figures worked out on the totals', () => {
      expect(
        compareWithBankProfitLoss({
          execution: {
            nominal_profit_loss_nis: '1045',
            nominal_profit_loss_linkage: '555',
            real_profit_loss_nis: '1045',
          },
          pnl: sale,
          isForeign: true,
        }),
      ).toEqual([]);
    });

    it('applies the capitalised commissions lot by lot', () => {
      // $10 of commission on each lot, at its own rate; nothing on the sale. The lots' rate PnL
      // becomes −707, −55.5 and 202, their local PnL −99, 232.5 and 810, so the linkage is
      // 707 + 202 = 909 and the real PnL 0 + 232.5 (the local, below the price 288) + 608 = 840.5
      expect(
        compareWithBankProfitLoss({
          execution: {
            nominal_profit_loss_nis: '943.5',
            nominal_profit_loss_linkage: '909',
            real_profit_loss_nis: '840.5',
          },
          pnl: sale,
          commissions: {
            disposalLocal: 0,
            lots: [
              { local: 39, foreign: 10 },
              { local: 32.5, foreign: 10 },
              { local: 30, foreign: 10 },
            ],
          },
          isForeign: true,
        }),
      ).toEqual([]);
    });
  });
});

describe('calculateCpiCapitalGain', () => {
  it('exempts the CPI rise of the original price from a gain above it', () => {
    const result = calculateCpiCapitalGain([
      { originalLocal: 1000, considerationLocal: 1100, indexRatio: 1.03 },
    ]);

    expect(result.gain).toBeCloseTo(100, 6);
    expect(result.inflationaryAmount).toBeCloseTo(30, 6);
    expect(result.realGain).toBeCloseTo(70, 6);
    expect(result.lots[0]!.adjustedLocal).toBeCloseTo(1030, 6);
  });

  it('caps the inflationary amount at the gain, leaving no real gain or loss', () => {
    const result = calculateCpiCapitalGain([
      { originalLocal: 1000, considerationLocal: 1020, indexRatio: 1.03 },
    ]);

    expect(result.inflationaryAmount).toBeCloseTo(20, 6);
    expect(result.realGain).toBeCloseTo(0, 6);
  });

  it('does not index a loss', () => {
    const result = calculateCpiCapitalGain([
      { originalLocal: 1520, considerationLocal: 1468.8, indexRatio: 1.02 },
    ]);

    expect(result.gain).toBeCloseTo(-51.2, 6);
    expect(result.inflationaryAmount).toBe(0);
    expect(result.realGain).toBeCloseTo(-51.2, 6);
  });

  it('has no inflationary amount when the CPI fell', () => {
    const result = calculateCpiCapitalGain([
      { originalLocal: 1000, considerationLocal: 1100, indexRatio: 0.99 },
    ]);

    expect(result.inflationaryAmount).toBe(0);
    expect(result.realGain).toBeCloseTo(100, 6);
  });

  it('works each lot out on its own and adds them up', () => {
    const result = calculateCpiCapitalGain([
      { originalLocal: 1000, considerationLocal: 1100, indexRatio: 1.03 },
      { originalLocal: 500, considerationLocal: 450, indexRatio: 1.01 },
    ]);

    expect(result.gain).toBeCloseTo(50, 6);
    expect(result.inflationaryAmount).toBeCloseTo(30, 6);
    expect(result.realGain).toBeCloseTo(20, 6);
  });
});

describe('getDisposalProceeds', () => {
  const execution = {
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    trade_gross_value_trade_currency: '1020',
    net_value_trade_currency: '1000',
    net_value_settlement_currency: '1000',
    net_value_nis: '0',
  };

  it('is the gross value, before tax', () => {
    expect(getDisposalProceeds(execution, Currency.Usd)).toBe(1020);
  });

  it('falls back to the cash brought in', () => {
    expect(
      getDisposalProceeds({ ...execution, trade_gross_value_trade_currency: '0' }, Currency.Usd),
    ).toBe(1000);
  });

  it('is null in a currency the execution does not report', () => {
    expect(getDisposalProceeds(execution, Currency.Eur)).toBeNull();
  });
});

describe('isDisposalExecution', () => {
  it('is a sale or a redemption', () => {
    expect(isDisposalExecution({ trade_type: 'מכירה' })).toBe(true);
    expect(isDisposalExecution({ trade_type: 'פדיון' })).toBe(true);
    expect(isDisposalExecution({ trade_type: 'קניה' })).toBe(false);
    expect(isDisposalExecution({ trade_type: 'דבידנד תשלום' })).toBe(false);
  });
});

describe('costBasisProblem', () => {
  const sale = {
    security: '1234567',
    symbol: 'ABC',
    isin: 'US0000000001',
    trade_type: 'מכירה',
    trade_date: '2025-03-01',
    nominal_profit_loss_nis: '0',
  } as unknown as SecurityExecutionRow;
  const complete = {
    redeemedUnits: 10,
    costForeign: 1000,
    coveredUnits: 10,
    unknownCostUnits: 0,
    missingUnits: 0,
    historyStartDate: '2024-01-10' as const,
    openingPositionUnknown: false,
    lots: [],
  };

  it('is null when every unit has a known cost', () => {
    expect(costBasisProblem(sale, complete)).toBeNull();
  });

  it('says a sale is missing purchases', () => {
    expect(
      costBasisProblem(sale, { ...complete, coveredUnits: 6, missingUnits: 4, costForeign: 600 }),
    ).toContain('Could not find the purchase of 4 of 10 units of ABC (US0000000001) sold on 2025-03-01');
  });

  it('says a redemption is missing purchases', () => {
    expect(
      costBasisProblem(
        { ...sale, trade_type: 'פדיון' },
        { ...complete, coveredUnits: 6, missingUnits: 4, costForeign: 600 },
      ),
    ).toContain('redeemed on 2025-03-01');
  });
});
