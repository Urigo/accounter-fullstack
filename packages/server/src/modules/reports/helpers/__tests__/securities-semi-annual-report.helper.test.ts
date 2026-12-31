import { describe, expect, it } from 'vitest';
import {
  computeSemiAnnualDeclaration,
  getSemiAnnualPeriod,
  ledgerEntityAmount,
  ledgerRecordRate,
  splitIncomeWithholding,
  summarizeSemiAnnualSales,
  type SemiAnnualDeclarationParams,
  type SemiAnnualIncomeFigures,
  type SemiAnnualLedgerRecord,
  type SemiAnnualSaleFigures,
  type YearHalf,
} from '../securities-semi-annual-report.helper.js';

/*
 * The arithmetic of a company's semi-annual securities report. All values are made up.
 */

const RATE = 0.23;

const sale = (realGain: number | null, overrides: Partial<SemiAnnualSaleFigures> = {}) =>
  ({
    consideration: 10_000,
    realGain,
    inflationaryAmount: 0,
    israeliTaxWithheld: 0,
    ...overrides,
  }) satisfies SemiAnnualSaleFigures;

const income = (
  kind: SemiAnnualIncomeFigures['kind'],
  locality: SemiAnnualIncomeFigures['locality'],
  gross: number,
  overrides: Partial<SemiAnnualIncomeFigures> = {},
) =>
  ({
    kind,
    locality,
    gross,
    foreignTaxWithheld: 0,
    israeliTaxWithheld: 0,
    ...overrides,
  }) satisfies SemiAnnualIncomeFigures;

const declare = ({
  half = 'H1',
  firstHalfSales = [],
  firstHalfIncome = [],
  ...params
}: Partial<Omit<SemiAnnualDeclarationParams, 'half'>> & {
  half?: YearHalf;
  firstHalfSales?: readonly SemiAnnualSaleFigures[];
  firstHalfIncome?: readonly SemiAnnualIncomeFigures[];
}) => {
  const base = {
    taxRate: RATE,
    priorYearsLosses: 0,
    sales: [],
    income: [],
    expenses: 0,
    ...params,
  };
  return computeSemiAnnualDeclaration(
    half === 'H2'
      ? { ...base, half, firstHalf: { sales: firstHalfSales, income: firstHalfIncome } }
      : { ...base, half },
  );
};

const bucket = (
  declaration: ReturnType<typeof declare>,
  kind: SemiAnnualIncomeFigures['kind'],
  locality: SemiAnnualIncomeFigures['locality'],
) => declaration.incomeSummary.find(b => b.kind === kind && b.locality === locality)!;

describe('getSemiAnnualPeriod', () => {
  it('covers January to June, due on 31 July', () => {
    expect(getSemiAnnualPeriod(2026, 'H1')).toEqual({
      year: 2026,
      half: 'H1',
      fromDate: '2026-01-01',
      toDate: '2026-06-30',
      dueDate: '2026-07-31',
    });
  });

  it('covers July to December, due on 31 January of the next year', () => {
    expect(getSemiAnnualPeriod(2026, 'H2')).toEqual({
      year: 2026,
      half: 'H2',
      fromDate: '2026-07-01',
      toDate: '2026-12-31',
      dueDate: '2027-01-31',
    });
  });
});

describe('summarizeSemiAnnualSales', () => {
  it('counts every sale in the turnover, buys never being among them', () => {
    // bought, sold, re-bought and re-sold: only the two sales reach the report
    const summary = summarizeSemiAnnualSales([
      sale(1000, { consideration: 12_000 }),
      sale(500, { consideration: 8000 }),
    ]);

    expect(summary.salesTurnover).toBe(20_000);
    expect(summary.saleCount).toBe(2);
  });

  it('splits gains from losses, and nets them', () => {
    const summary = summarizeSemiAnnualSales([sale(3000), sale(-1200), sale(500), sale(-300)]);

    expect(summary.totalRealGains).toBe(3500);
    expect(summary.totalLosses).toBe(1500);
    expect(summary.netRealCapitalGain).toBe(2000);
  });

  it('counts a sale whose gain is unknown in the turnover only', () => {
    const summary = summarizeSemiAnnualSales([
      sale(1000, { consideration: 5000 }),
      sale(null, { consideration: 7000 }),
    ]);

    expect(summary.salesTurnover).toBe(12_000);
    expect(summary.totalRealGains).toBe(1000);
    expect(summary.totalLosses).toBe(0);
  });

  it('rounds each total to whole shekels before netting, so the lines add up', () => {
    const summary = summarizeSemiAnnualSales([sale(100.4), sale(100.4), sale(-50.6)]);

    expect(summary.totalRealGains).toBe(201);
    expect(summary.totalLosses).toBe(51);
    expect(summary.netRealCapitalGain).toBe(150);
  });
});

describe('computeSemiAnnualDeclaration', () => {
  it('taxes the net real gain at the corporate rate', () => {
    const declaration = declare({ sales: [sale(10_000), sale(-2000)] });

    expect(declaration.netRealCapitalGainAfterLosses).toBe(8000);
    expect(declaration.capitalGainsTax).toBe(1840);
    expect(declaration.taxLiability).toBe(1840);
    expect(declaration.taxAdvance).toBe(1840);
    expect(declaration.advanceNotes).toEqual([]);
  });

  it('owes nothing on a net loss, and says so', () => {
    const declaration = declare({ sales: [sale(1000), sale(-4000)] });

    expect(declaration.netRealCapitalGain).toBe(-3000);
    expect(declaration.capitalGainsTax).toBe(0);
    expect(declaration.taxAdvance).toBe(0);
    expect(declaration.advanceNotes).toEqual(['CAPITAL_LOSS_IN_PERIOD']);
  });

  it('offsets carried-forward losses that absorb the whole gain', () => {
    const declaration = declare({ sales: [sale(6000)], priorYearsLosses: 10_000 });

    expect(declaration.netRealCapitalGain).toBe(6000);
    expect(declaration.lossesCarriedForward).toBe(10_000);
    expect(declaration.netRealCapitalGainAfterLosses).toBe(-4000);
    expect(declaration.taxLiability).toBe(0);
    expect(declaration.taxAdvance).toBe(0);
    expect(declaration.advanceNotes).toEqual(['CAPITAL_GAINS_OFFSET_BY_CARRIED_FORWARD_LOSSES']);
  });

  it('offsets carried-forward losses that absorb part of the gain', () => {
    const declaration = declare({ sales: [sale(10_000)], priorYearsLosses: 4000 });

    expect(declaration.netRealCapitalGainAfterLosses).toBe(6000);
    expect(declaration.capitalGainsTax).toBe(1380);
    expect(declaration.advanceNotes).toEqual(['CAPITAL_GAINS_OFFSET_BY_CARRIED_FORWARD_LOSSES']);
  });

  describe('second half', () => {
    it("carries the prior years' losses the first half left unused", () => {
      const declaration = declare({
        half: 'H2',
        priorYearsLosses: 10_000,
        firstHalfSales: [sale(6000)],
        sales: [sale(9000)],
      });

      expect(declaration.firstHalfNetRealCapitalGain).toBe(6000);
      expect(declaration.lossesCarriedForward).toBe(4000);
      expect(declaration.netRealCapitalGainAfterLosses).toBe(5000);
      expect(declaration.capitalGainsTax).toBe(1150);
    });

    it("carries the first half's net loss, on top of the prior years' losses", () => {
      const declaration = declare({
        half: 'H2',
        priorYearsLosses: 1000,
        firstHalfSales: [sale(-3000)],
        sales: [sale(9000)],
      });

      expect(declaration.lossesCarriedForward).toBe(4000);
      expect(declaration.netRealCapitalGainAfterLosses).toBe(5000);
    });

    it('carries nothing once the first half used every loss up', () => {
      const declaration = declare({
        half: 'H2',
        priorYearsLosses: 2000,
        firstHalfSales: [sale(5000)],
        sales: [sale(9000)],
      });

      expect(declaration.lossesCarriedForward).toBe(0);
      expect(declaration.capitalGainsTax).toBe(2070);
      expect(declaration.advanceNotes).toEqual([]);
    });

    it('has no first half in the first half', () => {
      const declaration = declare({ priorYearsLosses: 2000, sales: [sale(1000)] });

      expect(declaration.firstHalfNetRealCapitalGain).toBeNull();
      expect(declaration.lossesCarriedForward).toBe(2000);
    });
  });

  describe('capital loss against dividends and interest (s.92(a)(4))', () => {
    it('offsets the whole income, leaving no liability', () => {
      const declaration = declare({
        sales: [sale(-4000)],
        income: [income('INTEREST', 'LOCAL', 3000)],
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(3000);
      expect(declaration.firstHalfCapitalLossOffsetAgainstIncome).toBe(0);
      expect(bucket(declaration, 'INTEREST', 'LOCAL').capitalLossOffset).toBe(3000);
      expect(declaration.interestTax).toBe(0);
      expect(declaration.taxLiability).toBe(0);
      expect(declaration.taxAdvance).toBe(0);
      // the half's own loss: its note says what it offset
      expect(declaration.advanceNotes).toEqual(['CAPITAL_LOSS_IN_PERIOD']);
    });

    it('offsets part of the income, taxing the rest', () => {
      const declaration = declare({
        sales: [sale(-1000)],
        income: [income('INTEREST', 'LOCAL', 3000)],
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(1000);
      expect(declaration.interestTax).toBe(460);
      expect(declaration.taxAdvance).toBe(460);
    });

    it('offsets the income with the least foreign tax first, keeping the foreign tax credit', () => {
      const declaration = declare({
        sales: [sale(-1000)],
        income: [
          income('DIVIDEND', 'FOREIGN', 1000, { foreignTaxWithheld: 250 }),
          income('INTEREST', 'LOCAL', 1000),
        ],
      });

      expect(bucket(declaration, 'INTEREST', 'LOCAL').capitalLossOffset).toBe(1000);
      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').capitalLossOffset).toBe(0);
      expect(declaration.foreignTaxCredit).toBe(230);
      expect(declaration.taxLiability).toBe(0);
    });

    it('does not offset exempt local dividends', () => {
      const declaration = declare({
        sales: [sale(-1000)],
        income: [income('DIVIDEND', 'LOCAL', 5000)],
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(0);
    });

    it("never offsets the income with prior years' losses", () => {
      const declaration = declare({
        priorYearsLosses: 5000,
        income: [income('INTEREST', 'LOCAL', 1000)],
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(0);
      expect(declaration.interestTax).toBe(230);
    });

    it("carries to the second half only what the first half's income left of its loss", () => {
      const declaration = declare({
        half: 'H2',
        firstHalfSales: [sale(-3000)],
        firstHalfIncome: [income('INTEREST', 'LOCAL', 1000)],
        sales: [sale(5000)],
      });

      expect(declaration.lossesCarriedForward).toBe(2000);
      expect(declaration.capitalGainsTax).toBe(690);
    });

    it("offsets the second half's income with what is left of the first half's loss", () => {
      const declaration = declare({
        half: 'H2',
        firstHalfSales: [sale(-3000)],
        income: [income('INTEREST', 'LOCAL', 1000)],
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(1000);
      expect(declaration.firstHalfCapitalLossOffsetAgainstIncome).toBe(1000);
      expect(declaration.taxLiability).toBe(0);
      expect(declaration.advanceNotes).toEqual(['CAPITAL_LOSS_OFFSET_AGAINST_INCOME']);
    });

    it("tells the first half's loss from the half's own, using the older first", () => {
      // H1: a net loss of 100 and no income; H2: a net loss of 10 and 500 of interest
      const declaration = declare({
        half: 'H2',
        firstHalfSales: [sale(-100)],
        sales: [sale(-10)],
        income: [income('INTEREST', 'LOCAL', 500)],
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(110);
      expect(declaration.firstHalfCapitalLossOffsetAgainstIncome).toBe(100);
      expect(declaration.advanceNotes).toEqual([
        'CAPITAL_LOSS_IN_PERIOD',
        'CAPITAL_LOSS_OFFSET_AGAINST_INCOME',
      ]);
    });

    it("uses the first half's loss on the gains before the income", () => {
      // H1's loss of 300 meets H2's gain of 200 first; its other 100 offsets the interest
      const declaration = declare({
        half: 'H2',
        firstHalfSales: [sale(-300)],
        sales: [sale(200)],
        income: [income('INTEREST', 'LOCAL', 500)],
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(100);
      expect(declaration.firstHalfCapitalLossOffsetAgainstIncome).toBe(100);
      expect(declaration.taxableCapitalGain).toBe(0);
    });
  });

  describe('choosing the income the capital loss offsets', () => {
    // a foreign dividend with foreign tax withheld, and one without
    const taxedDividend = income('DIVIDEND', 'FOREIGN', 10_000, {
      id: 'record-a',
      chargeId: 'charge-a',
      executionId: 'execution-a',
      foreignTaxWithheld: 2500,
    });
    const untaxedInterest = income('INTEREST', 'FOREIGN', 10_000, {
      id: 'record-b',
      chargeId: 'charge-b',
      executionId: null,
    });

    it('offsets only the selected items', () => {
      const declaration = declare({
        sales: [sale(-3000)],
        income: [taxedDividend, untaxedInterest],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-a'] },
      });

      expect(declaration.capitalLossOffsetRule).toBe('SELECTED_ITEMS');
      expect(declaration.capitalLossOffsetAgainstIncome).toBe(3000);
      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').capitalLossOffset).toBe(3000);
      expect(bucket(declaration, 'INTEREST', 'FOREIGN').capitalLossOffset).toBe(0);
      expect(declaration.incomeItemOffsets).toEqual([
        { eligible: true, capitalLossOffset: 3000 },
        { eligible: false, capitalLossOffset: 0 },
      ]);
    });

    it('names an item by its ledger record, its charge or its execution', () => {
      for (const itemIds of [['record-a'], ['charge-a'], ['execution-a']]) {
        const declaration = declare({
          sales: [sale(-1000)],
          income: [taxedDividend, untaxedInterest],
          capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds },
        });
        expect(declaration.incomeItemOffsets.map(item => item.eligible)).toEqual([true, false]);
      }
    });

    it('by default keeps the loss off income the foreign tax credit covers, as the annual computation does', () => {
      // 2500 of foreign tax covers the tax on all 10,000 at 23%: offsetting it would save no tax
      const declaration = declare({ sales: [sale(-10_000)], income: [taxedDividend] });

      expect(declaration.capitalLossOffsetRule).toBe('NOT_COVERED_BY_FOREIGN_TAX_CREDIT');
      expect(declaration.capitalLossOffsetAgainstIncome).toBe(0);
      expect(declaration.dividendsTax).toBe(2300);
      expect(declaration.foreignTaxCredit).toBe(2300);
      expect(declaration.incomeItemOffsets).toEqual([{ eligible: false, capitalLossOffset: 0 }]);

      // the loss is carried into the second half whole
      const secondHalf = declare({
        half: 'H2',
        firstHalfSales: [sale(-10_000)],
        firstHalfIncome: [taxedDividend],
        sales: [sale(10_000)],
      });
      expect(secondHalf.lossesCarriedForward).toBe(10_000);
      expect(secondHalf.taxableCapitalGain).toBe(0);

      // offsetting all taxable income spends the loss and loses the credit
      const all = declare({
        sales: [sale(-10_000)],
        income: [taxedDividend],
        capitalLossOffset: { rule: 'ALL_TAXABLE_INCOME' },
      });
      expect(all.capitalLossOffsetAgainstIncome).toBe(10_000);
      expect(all.foreignTaxCredit).toBe(0);
    });

    it('by default offsets the part of an item the foreign tax credit does not cover', () => {
      // 500 of foreign tax covers the tax on 500 / 23% = 2174 of the dividend; 7826 is left
      const partlyTaxed = income('DIVIDEND', 'FOREIGN', 10_000, {
        id: 'record-p',
        foreignTaxWithheld: 500,
      });
      const declaration = declare({
        sales: [sale(-20_000)],
        income: [partlyTaxed, untaxedInterest],
      });

      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').capitalLossOffset).toBe(7826);
      expect(bucket(declaration, 'INTEREST', 'FOREIGN').capitalLossOffset).toBe(10_000);
      expect(declaration.capitalLossOffsetAgainstIncome).toBe(17_826);
      // the dividend left is taxed at 500, all of it credited
      expect(declaration.dividendsTax).toBe(500);
      expect(declaration.foreignTaxCredit).toBe(500);
      expect(declaration.incomeItemOffsets).toEqual([
        { eligible: true, capitalLossOffset: 7826 },
        { eligible: true, capitalLossOffset: 10_000 },
      ]);
    });

    it('offsets the income first when there is no tax rate to work out the credit', () => {
      const declaration = declare({
        sales: [sale(-10_000)],
        income: [taxedDividend],
        taxRate: null,
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(10_000);
    });

    it('uses the default rule when nothing is selected', () => {
      const params = {
        sales: [sale(-15_000)],
        income: [taxedDividend, untaxedInterest, income('DIVIDEND', 'LOCAL', 1000)],
      };
      const byDefault = declare(params);
      const explicit = declare({
        ...params,
        capitalLossOffset: { rule: 'NOT_COVERED_BY_FOREIGN_TAX_CREDIT' },
      });

      expect(byDefault).toEqual(explicit);
      // the untaxed interest only: the dividend is covered, exempt local dividends never offset
      expect(byDefault.capitalLossOffsetAgainstIncome).toBe(10_000);
      expect(byDefault.incomeItemOffsets).toEqual([
        { eligible: false, capitalLossOffset: 0 },
        { eligible: true, capitalLossOffset: 10_000 },
        { eligible: false, capitalLossOffset: 0 },
      ]);
    });

    it('offsets all taxable income under that rule, the least foreign tax first', () => {
      const declaration = declare({
        sales: [sale(-15_000)],
        income: [taxedDividend, untaxedInterest, income('DIVIDEND', 'LOCAL', 1000)],
        capitalLossOffset: { rule: 'ALL_TAXABLE_INCOME' },
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(15_000);
      expect(declaration.incomeItemOffsets).toEqual([
        { eligible: true, capitalLossOffset: 5000 },
        { eligible: true, capitalLossOffset: 10_000 },
        { eligible: false, capitalLossOffset: 0 },
      ]);
    });

    it('offsets first the income the foreign tax credit does not cover, across buckets', () => {
      // D1 selected with no foreign tax, D2 left out with 2500, interest selected with 1000
      const declaration = declare({
        sales: [sale(-10_000)],
        income: [
          income('DIVIDEND', 'FOREIGN', 10_000, { id: 'd1' }),
          income('DIVIDEND', 'FOREIGN', 10_000, { id: 'd2', foreignTaxWithheld: 2500 }),
          income('INTEREST', 'FOREIGN', 10_000, { id: 'i', foreignTaxWithheld: 1000 }),
        ],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['d1', 'i'] },
      });

      // the interest's foreign tax covers the tax on 4348 of it, and D2's on 10,870 of the
      // dividends: the loss goes to the 5652 and the 9130 left uncovered, interest first
      expect(bucket(declaration, 'INTEREST', 'FOREIGN').capitalLossOffset).toBe(5652);
      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').capitalLossOffset).toBe(4348);
      // all the interest's foreign tax is credited; the dividends pay 3600 less 2500
      expect(declaration.foreignTaxCredit).toBe(3500);
      expect(declaration.taxLiability).toBe(1100);
    });

    describe('the earlier calculation (ALL_TAXABLE_INCOME), for reports already filed', () => {
      // the amounts below are what the calculation gave before the selection existed
      const earlier = { rule: 'ALL_TAXABLE_INCOME' } as const;
      const twoBuckets = [
        income('DIVIDEND', 'FOREIGN', 10_000, { foreignTaxWithheld: 1000 }),
        income('INTEREST', 'FOREIGN', 10_000, { foreignTaxWithheld: 2000 }),
      ];

      it('spreads the loss in one pass, the least foreign tax per shekel first', () => {
        const declaration = declare({
          sales: [sale(-10_000)],
          income: twoBuckets,
          capitalLossOffset: earlier,
        });

        expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').capitalLossOffset).toBe(10_000);
        expect(declaration.dividendsTax).toBe(0);
        expect(declaration.interestTax).toBe(2300);
        expect(declaration.foreignTaxCredit).toBe(2000);
        expect(declaration.taxLiability).toBe(300);
        // the default fills the income the credit does not cover first, and pays nothing
        expect(declare({ sales: [sale(-10_000)], income: twoBuckets }).taxLiability).toBe(0);
      });

      it('takes the expenses off the income in one pass', () => {
        const declaration = declare({ income: twoBuckets, expenses: 10_000, capitalLossOffset: earlier });

        expect(declaration.dividendsTax).toBe(0);
        expect(declaration.foreignTaxCredit).toBe(2000);
        expect(declaration.taxLiability).toBe(300);
      });

      it("carries the first half's loss as before", () => {
        const declaration = declare({
          half: 'H2',
          firstHalfSales: [sale(-6000)],
          firstHalfIncome: [income('INTEREST', 'FOREIGN', 3000, { foreignTaxWithheld: 600 })],
          sales: [sale(1000)],
          income: twoBuckets,
          expenses: 3000,
          capitalLossOffset: earlier,
        });

        expect(declaration.lossesCarriedForward).toBe(3000);
        expect(declaration.capitalLossOffsetAgainstIncome).toBe(2000);
        expect(declaration.dividendsTax).toBe(1150);
        expect(declaration.foreignTaxCredit).toBe(3000);
        expect(declaration.taxLiability).toBe(450);
      });
    });

    it("adds the records' offsets up to the bucket's, with a reversal of more foreign tax", () => {
      // the dividend's 230 covers all its tax; net of the reversal, the bucket's 30 covers only 130
      const declaration = declare({
        sales: [sale(-10_000)],
        income: [
          income('DIVIDEND', 'FOREIGN', 1000, { id: 'd', foreignTaxWithheld: 230 }),
          income('DIVIDEND', 'FOREIGN', -500, { id: 'r', foreignTaxWithheld: -200 }),
        ],
      });

      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').capitalLossOffset).toBe(370);
      expect(declaration.incomeItemOffsets).toEqual([
        { eligible: true, capitalLossOffset: 370 },
        { eligible: true, capitalLossOffset: 0 },
      ]);
    });

    it('selects nothing from an empty selection, offsetting no income', () => {
      const declaration = declare({
        sales: [sale(-1000)],
        income: [untaxedInterest],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: [] },
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(0);
      expect(declaration.interestTax).toBe(2300);
    });

    it('spreads a bucket\'s offset over its selected records only', () => {
      const declaration = declare({
        sales: [sale(-4000)],
        income: [
          taxedDividend,
          income('DIVIDEND', 'FOREIGN', 10_000, { id: 'record-c', chargeId: 'charge-c' }),
        ],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['record-a'] },
      });

      expect(declaration.incomeItemOffsets).toEqual([
        { eligible: true, capitalLossOffset: 4000 },
        { eligible: false, capitalLossOffset: 0 },
      ]);
    });

    it('takes the expenses off the income the loss left, the least foreign tax first', () => {
      // the loss takes 3000 of the selected interest; the expenses come off the 7000 left of it
      const declaration = declare({
        sales: [sale(-3000)],
        income: [taxedDividend, untaxedInterest],
        expenses: 1000,
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['record-b'] },
      });

      expect(bucket(declaration, 'INTEREST', 'FOREIGN').capitalLossOffset).toBe(3000);
      expect(bucket(declaration, 'INTEREST', 'FOREIGN').expensesDeducted).toBe(1000);
      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').expensesDeducted).toBe(0);
      expect(declaration.foreignTaxCredit).toBe(2300);
    });

    it('takes the expenses off unselected income once the selected income is used up', () => {
      // the selection limits the loss, not the expenses: they come off the dividend, and its
      // foreign tax credit drops with its tax
      const declaration = declare({
        sales: [sale(-10_000)],
        income: [taxedDividend, untaxedInterest],
        expenses: 1000,
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['record-b'] },
      });

      expect(bucket(declaration, 'INTEREST', 'FOREIGN').capitalLossOffset).toBe(10_000);
      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').capitalLossOffset).toBe(0);
      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').expensesDeducted).toBe(1000);
      expect(declaration.dividendsTax).toBe(2070);
      expect(declaration.foreignTaxCredit).toBe(2070);
    });

    it('nets a selected reversal out of the income the loss may offset', () => {
      // a dividend of 10,000 and its reversal of 4,000, both of one charge, which the selection names
      const declaration = declare({
        sales: [sale(-10_000)],
        income: [
          income('INTEREST', 'LOCAL', 10_000, { id: 'paid', chargeId: 'charge-x' }),
          income('INTEREST', 'LOCAL', -4000, { id: 'reversed', chargeId: 'charge-x' }),
          income('INTEREST', 'LOCAL', 5000, { id: 'other', chargeId: 'charge-y' }),
        ],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-x'] },
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(6000);
      expect(declaration.incomeItemOffsets).toEqual([
        { eligible: true, capitalLossOffset: 6000 },
        { eligible: true, capitalLossOffset: 0 },
        { eligible: false, capitalLossOffset: 0 },
      ]);
      expect(declaration.interestTax).toBe(1150);
    });

    it('never offsets more than the bucket nets to, even with only the reversal left out', () => {
      const declaration = declare({
        sales: [sale(-10_000)],
        income: [
          income('INTEREST', 'LOCAL', 10_000, { id: 'paid' }),
          income('INTEREST', 'LOCAL', -4000, { id: 'reversed' }),
        ],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['paid'] },
      });

      expect(declaration.capitalLossOffsetAgainstIncome).toBe(6000);
      expect(declaration.interestTax).toBe(0);
    });

    it('carries forward a loss larger than the selected income, as before', () => {
      // H1: a net loss of 5000, of which the selected 1000 of interest takes 1000
      const declaration = declare({
        half: 'H2',
        firstHalfSales: [sale(-5000)],
        firstHalfIncome: [
          income('INTEREST', 'LOCAL', 1000, { id: 'selected' }),
          income('INTEREST', 'LOCAL', 3000, { id: 'left-out' }),
        ],
        sales: [sale(10_000)],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['selected'] },
      });

      expect(declaration.lossesCarriedForward).toBe(4000);
      expect(declaration.taxableCapitalGain).toBe(6000);
    });

    it("says what the selection lets the first half's loss offset there, record by record", () => {
      const firstHalf = {
        half: 'H2' as const,
        firstHalfSales: [sale(-5000)],
        firstHalfIncome: [
          income('INTEREST', 'LOCAL', 1000, { id: 'selected' }),
          income('INTEREST', 'LOCAL', 3000, { id: 'left-out' }),
        ],
      };
      const declaration = declare({
        ...firstHalf,
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['selected'] },
      });

      expect(declaration.firstHalfCapitalLossOffsetAgainstOwnIncome).toBe(1000);
      expect(declaration.firstHalfIncomeItemOffsets).toEqual([
        { eligible: true, capitalLossOffset: 1000 },
        { eligible: false, capitalLossOffset: 0 },
      ]);

      // a selection that names none of the first half's records: its whole loss carries
      const noneOfTheFirstHalf = declare({
        ...firstHalf,
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: [] },
      });
      expect(noneOfTheFirstHalf.firstHalfCapitalLossOffsetAgainstOwnIncome).toBe(0);
      expect(noneOfTheFirstHalf.lossesCarriedForward).toBe(5000);
    });

    it('has no first-half offsets in the first half', () => {
      const declaration = declare({ sales: [sale(-1000)], income: [taxedDividend] });

      expect(declaration.firstHalfCapitalLossOffsetAgainstOwnIncome).toBeNull();
      expect(declaration.firstHalfIncomeItemOffsets).toBeNull();
    });

    it("applies the year's selection to the second half's own income", () => {
      const declaration = declare({
        half: 'H2',
        firstHalfSales: [sale(-3000)],
        income: [taxedDividend, untaxedInterest],
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['record-b'] },
      });

      expect(declaration.firstHalfCapitalLossOffsetAgainstIncome).toBe(3000);
      expect(declaration.incomeItemOffsets).toEqual([
        { eligible: false, capitalLossOffset: 0 },
        { eligible: true, capitalLossOffset: 3000 },
      ]);
      expect(declaration.foreignTaxCredit).toBe(2300);
    });
  });

  describe('securities expenses', () => {
    it('come off the capital gain', () => {
      const declaration = declare({ sales: [sale(10_000)], expenses: 2000 });

      expect(declaration.securitiesExpenses).toBe(2000);
      expect(declaration.expensesDeductedFromGains).toBe(2000);
      expect(declaration.taxableCapitalGain).toBe(8000);
      expect(declaration.capitalGainsTax).toBe(1840);
    });

    it('come off the income once the gain is used up', () => {
      const declaration = declare({
        sales: [sale(1000)],
        income: [income('INTEREST', 'LOCAL', 1000)],
        expenses: 1500,
      });

      expect(declaration.capitalGainsTax).toBe(0);
      expect(declaration.expensesDeductedFromIncome).toBe(500);
      expect(declaration.interestTax).toBe(115);
    });

    it('leave what exceeds the taxable income for the annual return', () => {
      const declaration = declare({
        income: [income('INTEREST', 'LOCAL', 1000), income('DIVIDEND', 'LOCAL', 9000)],
        expenses: 5000,
      });

      expect(declaration.unusedExpenses).toBe(4000);
      expect(declaration.taxLiability).toBe(0);
    });

    it('do not spend carried-forward losses, which come off the gain first', () => {
      const declaration = declare({
        sales: [sale(10_000)],
        priorYearsLosses: 4000,
        expenses: 2000,
      });

      expect(declaration.taxableCapitalGain).toBe(4000);
      expect(declaration.capitalGainsTax).toBe(920);
    });

    it('count as an event of the half', () => {
      expect(declare({ expenses: 100 }).advanceNotes).toEqual([]);
    });
  });

  describe('dividends and interest', () => {
    it('does not tax local dividends, but taxes foreign dividends and all interest', () => {
      const declaration = declare({
        income: [
          income('DIVIDEND', 'LOCAL', 1000),
          income('DIVIDEND', 'FOREIGN', 2000),
          income('INTEREST', 'LOCAL', 3000),
          income('INTEREST', 'FOREIGN', 4000),
        ],
      });

      expect(declaration.dividendIncome).toBe(3000);
      expect(declaration.interestIncome).toBe(7000);
      expect(bucket(declaration, 'DIVIDEND', 'LOCAL')).toMatchObject({ taxable: false, tax: 0 });
      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN')).toMatchObject({ taxable: true, tax: 460 });
      expect(declaration.dividendsTax).toBe(460);
      expect(declaration.interestTax).toBe(1610);
      expect(declaration.grossTax).toBe(2070);
      expect(declaration.taxAdvance).toBe(2070);
    });

    it('credits foreign tax up to the tax on the same bucket', () => {
      // 25% withheld abroad on a dividend taxed at 23% here: only 23% is credited
      const declaration = declare({
        income: [income('DIVIDEND', 'FOREIGN', 1000, { foreignTaxWithheld: 250 })],
      });

      expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').foreignTaxCredit).toBe(230);
      expect(declaration.foreignTaxCredit).toBe(230);
      expect(declaration.taxLiability).toBe(0);
      expect(declaration.taxAdvance).toBe(0);
      expect(declaration.advanceNotes).toEqual(['INCOME_TAX_COVERED_BY_FOREIGN_TAX']);
    });

    it('does not let excess foreign tax on dividends reduce the tax on interest', () => {
      const declaration = declare({
        income: [
          income('DIVIDEND', 'FOREIGN', 1000, { foreignTaxWithheld: 300 }),
          income('INTEREST', 'FOREIGN', 1000, { foreignTaxWithheld: 100 }),
        ],
      });

      expect(declaration.foreignTaxCredit).toBe(330);
      expect(declaration.taxLiability).toBe(460 - 330);
      expect(declaration.advanceNotes).toEqual([]);
    });

    it('does not credit foreign tax on local dividends, which carry no tax', () => {
      const declaration = declare({
        income: [income('DIVIDEND', 'LOCAL', 1000, { foreignTaxWithheld: 100 })],
      });

      expect(bucket(declaration, 'DIVIDEND', 'LOCAL').foreignTaxCredit).toBe(0);
      expect(declaration.taxLiability).toBe(0);
    });

    it('nets a reversed dividend out of its bucket', () => {
      const declaration = declare({
        income: [
          income('DIVIDEND', 'FOREIGN', 1000, { foreignTaxWithheld: 250 }),
          income('DIVIDEND', 'FOREIGN', -1000, { foreignTaxWithheld: -250 }),
        ],
      });

      expect(declaration.dividendIncome).toBe(0);
      expect(declaration.foreignTaxCredit).toBe(0);
    });
  });

  describe('Israeli tax withheld at source', () => {
    it('is credited against the liability', () => {
      const declaration = declare({
        sales: [sale(10_000, { israeliTaxWithheld: 1000 })],
        income: [income('INTEREST', 'LOCAL', 1000, { israeliTaxWithheld: 230 })],
      });

      expect(declaration.israeliTaxWithheld).toBe(1000);
      expect(declaration.israeliTaxWithheldOnIncome).toBe(230);
      expect(declaration.taxLiability).toBe(2300 + 230);
      expect(declaration.taxAdvance).toBe(2530 - 1230);
      expect(declaration.excessCredits).toBe(0);
    });

    it('is not credited on exempt local dividends', () => {
      const declaration = declare({
        sales: [sale(10_000)],
        income: [
          income('DIVIDEND', 'LOCAL', 1000, { israeliTaxWithheld: 250 }),
          income('INTEREST', 'LOCAL', 1000, { israeliTaxWithheld: 150 }),
        ],
      });

      expect(declaration.israeliTaxWithheldOnIncome).toBe(150);
      expect(declaration.israeliTaxWithheldOnExemptIncome).toBe(250);
      expect(declaration.taxLiability).toBe(2300 + 230);
      expect(declaration.taxAdvance).toBe(2530 - 150);
    });

    it('leaves no advance once it covers the liability, and reports the excess', () => {
      const declaration = declare({ sales: [sale(1000, { israeliTaxWithheld: 400 })] });

      expect(declaration.taxLiability).toBe(230);
      expect(declaration.taxAdvance).toBe(0);
      expect(declaration.excessCredits).toBe(170);
      expect(declaration.advanceNotes).toEqual(['LIABILITY_COVERED_BY_WITHHOLDING']);
    });

    it('never credits a net refund', () => {
      const declaration = declare({ sales: [sale(1000, { israeliTaxWithheld: -100 })] });

      expect(declaration.taxAdvance).toBe(230);
      expect(declaration.excessCredits).toBe(0);
    });
  });

  it('says when the half had nothing to report', () => {
    const declaration = declare({});

    expect(declaration.salesTurnover).toBe(0);
    expect(declaration.taxAdvance).toBe(0);
    expect(declaration.advanceNotes).toEqual(['NO_TAXABLE_EVENTS']);
  });

  it('works out no tax without a tax rate, but still totals the income', () => {
    const declaration = declare({
      taxRate: null,
      sales: [sale(1000)],
      income: [income('DIVIDEND', 'FOREIGN', 500)],
    });

    expect(declaration.netRealCapitalGain).toBe(1000);
    expect(declaration.dividendIncome).toBe(500);
    expect(declaration.capitalGainsTax).toBeNull();
    expect(declaration.taxLiability).toBeNull();
    expect(declaration.taxAdvance).toBeNull();
    expect(bucket(declaration, 'DIVIDEND', 'FOREIGN').tax).toBeNull();
    expect(declaration.advanceNotes).toEqual([]);
  });

  it('rounds every line to whole shekels, so the sheet adds up', () => {
    const declaration = declare({
      sales: [sale(1234.56)],
      income: [income('INTEREST', 'FOREIGN', 333.33, { foreignTaxWithheld: 10.4 })],
    });

    expect(declaration.capitalGainsTax).toBe(Math.round(1235 * RATE));
    expect(declaration.interestTax).toBe(Math.round(333 * RATE));
    expect(declaration.grossTax).toBe(declaration.capitalGainsTax! + declaration.interestTax!);
    expect(declaration.taxLiability).toBe(declaration.grossTax! - declaration.foreignTaxCredit!);
  });
});

const record = (overrides: Partial<SemiAnnualLedgerRecord>): SemiAnnualLedgerRecord => ({
  debit_entity1: null,
  debit_entity2: null,
  credit_entity1: null,
  credit_entity2: null,
  debit_local_amount1: null,
  debit_local_amount2: null,
  credit_local_amount1: null,
  credit_local_amount2: null,
  debit_foreign_amount1: null,
  debit_foreign_amount2: null,
  credit_foreign_amount1: null,
  credit_foreign_amount2: null,
  ...overrides,
});

const INCOME = 'income-category';
const WITHHOLDING = 'withholding-category';
const BANK = 'bank';

describe('ledgerEntityAmount', () => {
  // a dividend: bank and withholding debited, income credited at the gross
  const dividend = record({
    debit_entity1: BANK,
    debit_local_amount1: '2775',
    debit_entity2: WITHHOLDING,
    debit_local_amount2: '925',
    credit_entity1: INCOME,
    credit_local_amount1: '3700',
  });

  it('reads income as credits less debits', () => {
    expect(ledgerEntityAmount(dividend, INCOME)).toBe(3700);
  });

  it('reads a withholding line as a debit, from the second slot too', () => {
    expect(-ledgerEntityAmount(dividend, WITHHOLDING)).toBe(925);
  });

  it('reads a reversal negated', () => {
    const reversal = record({
      debit_entity1: INCOME,
      debit_local_amount1: '3700',
      credit_entity1: BANK,
      credit_local_amount1: '2775',
      credit_entity2: WITHHOLDING,
      credit_local_amount2: '925',
    });

    expect(ledgerEntityAmount(reversal, INCOME)).toBe(-3700);
    expect(-ledgerEntityAmount(reversal, WITHHOLDING)).toBe(-925);
  });

  it('is zero for an entity the record does not touch', () => {
    expect(ledgerEntityAmount(dividend, 'other')).toBe(0);
  });
});

describe('ledgerRecordRate', () => {
  it("reads the rate off the entity's slot", () => {
    const foreign = record({
      credit_entity1: INCOME,
      credit_local_amount1: '3700',
      credit_foreign_amount1: '1000',
    });

    expect(ledgerRecordRate(foreign, INCOME)).toBeCloseTo(3.7, 9);
  });

  it('is 1 on a local-currency record', () => {
    expect(ledgerRecordRate(record({ credit_entity1: INCOME, credit_local_amount1: '50' }), INCOME)).toBe(1);
  });

  it('is null when the entity is not on the record', () => {
    expect(ledgerRecordRate(record({}), INCOME)).toBeNull();
  });
});

describe('splitIncomeWithholding', () => {
  it("apportions the line by the execution's foreign and Israeli tax", () => {
    const split = splitIncomeWithholding({
      locality: 'FOREIGN',
      withheld: 925,
      parts: { foreign: 150, israeli: 100 },
      rate: 3.7,
    });

    expect(split.matched).toBe(true);
    expect(split.foreign).toBeCloseTo(555, 9);
    expect(split.israeli).toBeCloseTo(370, 9);
    expect(split.mismatch).toBeCloseTo(0, 9);
  });

  it('keeps to the line, and reports how far the execution is from it', () => {
    const split = splitIncomeWithholding({
      locality: 'FOREIGN',
      withheld: 900,
      parts: { foreign: 150, israeli: 100 },
      rate: 4,
    });

    expect(split.foreign).toBeCloseTo(540, 9);
    expect(split.israeli).toBeCloseTo(360, 9);
    expect(split.mismatch).toBeCloseTo(100, 9);
  });

  it("keeps a reversal's sign", () => {
    const split = splitIncomeWithholding({
      locality: 'FOREIGN',
      withheld: -925,
      parts: { foreign: -150, israeli: -100 },
      rate: 3.7,
    });

    expect(split.foreign).toBeCloseTo(-555, 9);
    expect(split.israeli).toBeCloseTo(-370, 9);
    expect(split.mismatch).toBeCloseTo(0, 9);
  });

  it("apportions by the execution's split when the record's rate is unknown", () => {
    expect(
      splitIncomeWithholding({
        locality: 'LOCAL',
        withheld: 100,
        parts: { foreign: 30, israeli: 10 },
        rate: null,
      }),
    ).toEqual({ foreign: 75, israeli: 25, matched: true, mismatch: 0 });
  });

  it('flags a line the execution reports no tax for', () => {
    expect(
      splitIncomeWithholding({
        locality: 'FOREIGN',
        withheld: 100,
        parts: { foreign: 0, israeli: 0 },
        rate: 3.7,
      }),
    ).toEqual({ foreign: 100, israeli: 0, matched: true, mismatch: -100 });
  });

  it('takes an untraced line as Israeli tax on a local security', () => {
    expect(
      splitIncomeWithholding({ locality: 'LOCAL', withheld: 100, parts: null, rate: 1 }),
    ).toEqual({ foreign: 0, israeli: 100, matched: false, mismatch: 0 });
  });

  it('takes an untraced line as foreign tax on a foreign security', () => {
    expect(
      splitIncomeWithholding({ locality: 'FOREIGN', withheld: 100, parts: null, rate: null }),
    ).toEqual({ foreign: 100, israeli: 0, matched: false, mismatch: 0 });
  });
});
