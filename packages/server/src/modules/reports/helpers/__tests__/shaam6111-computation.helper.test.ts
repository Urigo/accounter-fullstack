import { describe, expect, it } from 'vitest';
import {
  NEGATIVE_ALLOWED_PROFIT_LOSS_CODES,
  PROFIT_LOSS_CODE_NAMES,
} from '@accounter/shaam6111-generator';
import {
  bookDepreciationOfYear,
  balanceSheetLine,
  balanceSheetPlacements,
  buildBalanceSheetEntries,
  buildProfitAndLoss,
  buildProfitAndLossEntries,
  buildTaxAdjustmentEntries,
  excessExpensesAddBack,
  countRoundedLines,
  fileEntries,
  isCorporateRegistrationNumber,
  isDebitNaturedBalanceSheetCode,
  isDebitNaturedProfitLossCode,
  isOverridableTaxAdjustmentCode,
  netAmountsByFinancialEntity,
  profitAndLossMatchesBooks,
  profitLossOppositeSideCode,
  PROFIT_LOSS_SUMMARY_CODES,
  retainedProfitFromProfitAndLoss,
  roundingTolerance,
  selectWithholdingTaxFileNumber,
  type Shaam6111Counterparty,
  type Shaam6111Entry,
  type Shaam6111TaxAdjustmentInputs,
} from '../shaam6111-computation.helper.js';

/** A double entry: debit `debit`, credit `credit`, for `amount` in local currency */
function entry(debit: string, credit: string, amount: number) {
  return {
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  };
}

function amountOf(entries: readonly Shaam6111Entry[], code: number) {
  return entries.find(e => e.code === code)?.amount;
}

/** Entity id → 6111 code */
const IRS_CODES = new Map<string, number>([
  ['bank', 7110],
  ['customer', 7310],
  ['doubtful-allowance', 7380],
  ['computers', 8050],
  ['computers-depreciation', 8150],
  ['accrued-expenses', 9420],
  ['severance-liability', 9710],
  ['severance-fund', 9720],
  ['share-capital', 9910],
  ['revenue', 1030],
  ['purchases', 1320],
  ['closing-inventory', 1450],
  ['inventory', 7810],
  ['salaries', 3511],
  ['depreciation', 3580],
  ['doubtful-debts', 3610],
  ['capital-loss', 5310],
  ['current-taxes', 5610],
]);

/** A small, balanced set of books for a company's first year */
const LEDGER = [
  entry('bank', 'share-capital', 1000),
  entry('customer', 'revenue', 1000),
  entry('salaries', 'bank', 400),
  entry('capital-loss', 'bank', 50),
  entry('current-taxes', 'accrued-expenses', 100),
  entry('computers', 'bank', 300),
  entry('depreciation', 'computers-depreciation', 60),
  entry('severance-fund', 'bank', 20),
  entry('salaries', 'severance-liability', 30),
  entry('doubtful-debts', 'doubtful-allowance', 10),
  entry('purchases', 'bank', 80),
  entry('inventory', 'closing-inventory', 30),
];

describe('netAmountsByFinancialEntity', () => {
  it('nets credit − debit per entity across both entity slots', () => {
    const net = netAmountsByFinancialEntity([
      entry('a', 'b', 100),
      {
        ...entry('a', 'b', 0),
        debit_entity2: 'c',
        debit_local_amount2: '25.5',
        credit_entity2: 'a',
        credit_local_amount2: '25.5',
      },
    ]);
    expect(net.get('a')).toBe(-100 + 25.5);
    expect(net.get('b')).toBe(100);
    expect(net.get('c')).toBe(-25.5);
  });
});

describe('code orientation', () => {
  it('treats expense lines, other expenses, taxes and dividends as debit lines', () => {
    for (const code of [1306, 2510, 3511, 5010, 5310, 5610, 5710]) {
      expect(isDebitNaturedProfitLossCode(code)).toBe(true);
    }
    for (const code of [1010, 5110, 5210, 5810, 1450, 2095, 2068, 3068, 3568]) {
      expect(isDebitNaturedProfitLossCode(code)).toBe(false);
    }
  });

  it('treats contra accounts on the opposite side of their section', () => {
    expect(isDebitNaturedBalanceSheetCode(7110)).toBe(true);
    expect(isDebitNaturedBalanceSheetCode(7380)).toBe(false);
    expect(isDebitNaturedBalanceSheetCode(8150)).toBe(false);
    expect(isDebitNaturedBalanceSheetCode(9710)).toBe(false);
    expect(isDebitNaturedBalanceSheetCode(9720)).toBe(true);
  });
});

describe('buildProfitAndLossEntries', () => {
  const entries = buildProfitAndLossEntries(netAmountsByFinancialEntity(LEDGER), IRS_CODES);

  it('reports income and expense lines as positive amounts', () => {
    expect(amountOf(entries, 1030)).toBe(1000);
    expect(amountOf(entries, 3511)).toBe(430);
    expect(amountOf(entries, 5310)).toBe(50);
    expect(amountOf(entries, 5610)).toBe(100);
  });

  it('subtracts closing inventory from cost of sales', () => {
    expect(amountOf(entries, 1320)).toBe(80);
    expect(amountOf(entries, 1450)).toBe(30);
    expect(amountOf(entries, 1300)).toBe(50);
  });

  it('subtracts other expenses (5300) in profit before tax (6666)', () => {
    expect(amountOf(entries, 1000)).toBe(1000);
    expect(amountOf(entries, 3500)).toBe(430 + 60 + 10);
    expect(amountOf(entries, 5300)).toBe(50);
    // 1000 − 1300 − 3500 − 5300
    expect(amountOf(entries, 6666)).toBe(1000 - 50 - 500 - 50);
    expect(amountOf(entries, 5600)).toBe(100);
  });

  it('subtracts financing expenses (5000) in profit before tax (6666), per rule 3.1', () => {
    const withFees = buildProfitAndLossEntries(
      netAmountsByFinancialEntity([...LEDGER, entry('bank-fees', 'bank', 15)]),
      new Map([...IRS_CODES, ['bank-fees', 5010]]),
    );
    expect(amountOf(withFees, 5010)).toBe(15);
    expect(amountOf(withFees, 5000)).toBe(15);
    expect(amountOf(withFees, 6666)).toBe(amountOf(entries, 6666)! - 15);
  });

  it('lists every 6111 P&L code once, sorted', () => {
    const codes = entries.map(e => e.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort((a, b) => a - b)).toEqual(codes);
  });
});

describe('P&L lines whose accounts net to the other side', () => {
  /** The P&L of `LEDGER` plus `extra` entries, with `extraCodes` added to the 6111 codes */
  const build = (
    extra: ReturnType<typeof entry>[],
    extraCodes: Array<[string, number]>,
  ) =>
    buildProfitAndLossEntries(
      netAmountsByFinancialEntity([...LEDGER, ...extra]),
      new Map([...IRS_CODES, ...extraCodes]),
    );
  const baseline = buildProfitAndLossEntries(netAmountsByFinancialEntity(LEDGER), IRS_CODES);
  const NEGATIVE_ALLOWED = new Set<number>(NEGATIVE_ALLOWED_PROFIT_LOSS_CODES);
  const negativeLines = (entries: readonly Shaam6111Entry[]) =>
    entries.filter(e => e.amount < 0 && !NEGATIVE_ALLOWED.has(e.code)).map(e => e.code);

  it('reports a net exchange rate gain on the expense line 5030 as income on 5130', () => {
    const entries = build(
      [entry('bank', 'fx-revaluation', 700), entry('fx-revaluation', 'bank', 200)],
      [['fx-revaluation', 5030]],
    );
    expect(amountOf(entries, 5030)).toBe(0);
    expect(amountOf(entries, 5130)).toBe(500);
    expect(amountOf(entries, 5000)).toBe(0);
    expect(amountOf(entries, 5100)).toBe(500);
    expect(amountOf(entries, 6666)).toBe(amountOf(baseline, 6666)! + 500);
    expect(negativeLines(entries)).toEqual([]);
  });

  it('adds the moved amount to what the opposite line already carries', () => {
    const entries = build(
      [entry('bank', 'fx-revaluation', 500), entry('bank', 'fx-income', 300)],
      [
        ['fx-revaluation', 5030],
        ['fx-income', 5130],
      ],
    );
    expect(amountOf(entries, 5030)).toBe(0);
    expect(amountOf(entries, 5130)).toBe(800);
  });

  it('reports a net loss on the other capital gains line 5220 as a loss on 5320', () => {
    const entries = build(
      [
        entry('bank', 'securities-gain', 400),
        entry('securities-revaluation', 'bank', 1500),
        entry('bank', 'dividends', 120),
      ],
      [
        ['securities-gain', 5220],
        ['securities-revaluation', 5220],
        ['dividends', 5240],
      ],
    );
    expect(amountOf(entries, 5220)).toBe(0);
    expect(amountOf(entries, 5320)).toBe(1100);
    // 5240 alone; before the move the 5220 loss took the total below zero
    expect(amountOf(entries, 5200)).toBe(120);
    // the fixture's capital loss on fixed assets (5310) and the moved loss
    expect(amountOf(entries, 5300)).toBe(50 + 1100);
    expect(amountOf(entries, 6666)).toBe(amountOf(baseline, 6666)! + 400 - 1500 + 120);
    expect(negativeLines(entries)).toEqual([]);
  });

  it('moves a net gain on a capital loss line to the capital gain line', () => {
    const entries = build([entry('bank', 'capital-loss', 80)], []);
    // the fixture debits 50 to 5310; a credit of 80 leaves a net gain of 30
    expect(amountOf(entries, 5310)).toBe(0);
    expect(amountOf(entries, 5210)).toBe(30);
    expect(amountOf(entries, 6666)).toBe(amountOf(baseline, 6666)! + 80);
  });

  it('swaps two lines of a pair that are both on the other side', () => {
    const entries = build(
      [entry('bank', 'fx-expense', 100), entry('fx-income', 'bank', 40)],
      [
        ['fx-expense', 5030],
        ['fx-income', 5130],
      ],
    );
    expect(amountOf(entries, 5030)).toBe(40);
    expect(amountOf(entries, 5130)).toBe(100);
    expect(amountOf(entries, 6666)).toBe(amountOf(baseline, 6666)! + 100 - 40);
  });

  it('goes by the net of the line, not by each account', () => {
    // one account of the line is on the other side, but the line as a whole is not
    const entries = build(
      [entry('fx-loss', 'bank', 300), entry('bank', 'fx-gain', 100)],
      [
        ['fx-loss', 5030],
        ['fx-gain', 5030],
      ],
    );
    expect(amountOf(entries, 5030)).toBe(200);
    expect(amountOf(entries, 5130)).toBe(0);
  });

  it('leaves a line the form accepts a negative amount on where it is', () => {
    const entries = build([entry('bank', 'other-financing', 60)], [['other-financing', 5090]]);
    expect(amountOf(entries, 5090)).toBe(-60);
    expect(amountOf(entries, 5190)).toBe(0);
    expect(amountOf(entries, 5000)).toBe(-60);
  });

  it('leaves a line that has no gain-or-loss counterpart where it is', () => {
    // bank charges refunded beyond the year's charges: not interest income from banks
    const entries = build(
      [entry('bank', 'bank-fees', 60), entry('other-income', 'bank', 20)],
      [
        ['bank-fees', 5010],
        ['other-income', 5290],
      ],
    );
    expect(amountOf(entries, 5010)).toBe(-60);
    expect(amountOf(entries, 5110)).toBe(0);
    expect(amountOf(entries, 5290)).toBe(-20);
    expect(amountOf(entries, 5390)).toBe(0);
    // validation still refuses the two lines, and the total over 5290
    expect(negativeLines(entries)).toEqual([5010, 5200, 5290]);
  });

  it('moves the rounded amount, so each line is rounded once, on its own', () => {
    // 100.4 on each line: rounded apart they give 100 + 100, summed first they would give 201
    const entries = build(
      [entry('bank', 'fx-revaluation', 100.4), entry('bank', 'fx-income', 100.4)],
      [
        ['fx-revaluation', 5030],
        ['fx-income', 5130],
      ],
    );
    expect(amountOf(entries, 5030)).toBe(0);
    expect(amountOf(entries, 5130)).toBe(200);
  });

  it('names each move, with the amount as the receiving line carries it', () => {
    const { moves } = buildProfitAndLoss(
      netAmountsByFinancialEntity([
        ...LEDGER,
        entry('bank', 'fx-revaluation', 500),
        entry('securities-revaluation', 'bank', 1100),
      ]),
      new Map([...IRS_CODES, ['fx-revaluation', 5030], ['securities-revaluation', 5220]]),
    );
    expect(moves).toEqual([
      { from: 5030, to: 5130, amount: 500 },
      { from: 5220, to: 5320, amount: 1100 },
    ]);
    expect(buildProfitAndLoss(netAmountsByFinancialEntity(LEDGER), IRS_CODES).moves).toEqual([]);
  });

  describe('the rounding tolerance goes by the lines that were rounded, not the lines left', () => {
    // one account on each of the eight paired lines, every one a credit ending in .49: the four
    // expense lines come out on the other side and land on income lines that carry an amount
    const PAIRED = [5030, 5130, 5050, 5150, 5210, 5310, 5220, 5320];
    const ledger = PAIRED.map((code, index) =>
      entry('bank', `line-${code}`, (index + 1) * 100 + 0.49),
    );
    const irsCodes = new Map<string, number>([
      ['bank', 7110],
      ...PAIRED.map((code): [string, number] => [`line-${code}`, code]),
    ]);
    const net = netAmountsByFinancialEntity(ledger);
    const profitAndLoss = buildProfitAndLoss(net, irsCodes);
    const booksProfit = PAIRED.reduce((sum, _code, index) => sum + (index + 1) * 100 + 0.49, 0);

    it('counts the eight lines that were rounded, though four carry an amount', () => {
      expect(profitAndLoss.moves).toHaveLength(4);
      expect(countRoundedLines(profitAndLoss.entries, 'profitAndLoss')).toBe(4);
      expect(profitAndLoss.roundedLineCount).toBe(8);
    });

    it('still finds 6666 equal to the books', () => {
      // eight lines rounded down by 0.49 each: 3.92 below the books
      expect(amountOf(profitAndLoss.entries, 6666)).toBe(Math.round(booksProfit - 8 * 0.49));
      expect(
        profitAndLossMatchesBooks(
          profitAndLoss.entries,
          booksProfit,
          profitAndLoss.roundedLineCount,
        ),
      ).toBe(true);
      // by the lines left, the same gap would read as a mapping problem
      expect(profitAndLossMatchesBooks(profitAndLoss.entries, booksProfit, 4)).toBe(false);
    });

    it('still balances the balance sheet', () => {
      const balanceSheet = buildBalanceSheetEntries(
        net,
        irsCodes,
        retainedProfitFromProfitAndLoss(profitAndLoss.entries),
        profitAndLoss.roundedLineCount,
      );
      expect(amountOf(balanceSheet, 8888)).toBe(amountOf(balanceSheet, 9999));
      // by the lines left, the rounding residue would be over the tolerance and stay visible
      const byLinesLeft = buildBalanceSheetEntries(
        net,
        irsCodes,
        retainedProfitFromProfitAndLoss(profitAndLoss.entries),
        countRoundedLines(profitAndLoss.entries, 'profitAndLoss'),
      );
      expect(amountOf(byLinesLeft, 8888)).not.toBe(amountOf(byLinesLeft, 9999));
    });
  });

  it('counts the rounded lines as before in a year with no move', () => {
    const { entries, roundedLineCount, moves } = buildProfitAndLoss(
      netAmountsByFinancialEntity(LEDGER),
      IRS_CODES,
    );
    expect(moves).toEqual([]);
    expect(roundedLineCount).toBe(countRoundedLines(entries, 'profitAndLoss'));
  });

  it('gives an amount that rounds to zero no side', () => {
    const entries = build([entry('bank', 'fx-revaluation', 0.4)], [['fx-revaluation', 5030]]);
    expect(amountOf(entries, 5030)).toBe(0);
    expect(amountOf(entries, 5130)).toBe(0);
  });

  it('keeps profit before tax to the shekel when amounts carry agorot', () => {
    const extra = [
      entry('bank', 'fx-revaluation', 700.5),
      entry('bank', 'fx-income', 300.5),
      entry('securities-revaluation', 'bank', 1500.5),
      entry('bank', 'securities-gain', 0.5),
      entry('bank', 'dividends', 120.49),
    ];
    const codes: Array<[string, number]> = [
      ['fx-revaluation', 5030],
      ['fx-income', 5130],
      ['securities-revaluation', 5220],
      ['securities-gain', 5220],
      ['dividends', 5240],
    ];
    const entries = build(extra, codes);
    // every line rounded on its own, each on the side its code gives it, before any move
    const rounded = (amount: number) => Math.round(amount) + 0;
    const unmoved6666 =
      amountOf(baseline, 6666)! -
      rounded(-700.5) +
      rounded(300.5) +
      rounded(0.5 - 1500.5) +
      rounded(120.49);
    expect(amountOf(entries, 6666)).toBe(unmoved6666);
    expect(negativeLines(entries)).toEqual([]);
  });

  it('changes nothing in a year where no paired line is on the other side', () => {
    const extra = [
      entry('fx-expense', 'bank', 70),
      entry('bank', 'fx-income', 30),
      entry('bank', 'securities-gain', 400),
      entry('securities-loss', 'bank', 90),
      entry('bank-fees', 'bank', 15),
      entry('bank', 'interest', 25),
    ];
    const codes: Array<[string, number]> = [
      ['fx-expense', 5030],
      ['fx-income', 5130],
      ['securities-gain', 5220],
      ['securities-loss', 5320],
      ['bank-fees', 5010],
      ['interest', 5110],
    ];
    const entries = build(extra, codes);
    // each account's amount is on its own line, and the totals are their plain sums
    expect(
      Object.fromEntries(entries.filter(e => e.amount !== 0).map(e => [e.code, e.amount])),
    ).toEqual({
      1000: 1000,
      1030: 1000,
      1300: 50,
      1320: 80,
      1450: 30,
      3500: 500,
      3511: 430,
      3580: 60,
      3610: 10,
      5000: 85,
      5010: 15,
      5030: 70,
      5100: 55,
      5110: 25,
      5130: 30,
      5200: 400,
      5220: 400,
      5300: 140,
      5310: 50,
      5320: 90,
      5600: 100,
      5610: 100,
      6666: 1000 - 50 - 500 - 85 + 55 + 400 - 140,
    });
  });

  it('leaves the fixture books, which have no such line, exactly as they were', () => {
    expect(
      Object.fromEntries(baseline.filter(e => e.amount !== 0).map(e => [e.code, e.amount])),
    ).toEqual({
      1000: 1000,
      1030: 1000,
      1300: 50,
      1320: 80,
      1450: 30,
      3500: 500,
      3511: 430,
      3580: 60,
      3610: 10,
      5300: 50,
      5310: 50,
      5600: 100,
      5610: 100,
      6666: 400,
    });
  });

  describe('the pairs', () => {
    const pairedCodes = Object.keys(PROFIT_LOSS_CODE_NAMES)
      .map(Number)
      .filter(code => profitLossOppositeSideCode(code) != null);

    it('are the four gain-or-loss pairs of the form, in both directions', () => {
      expect(
        pairedCodes.map(code => [code, profitLossOppositeSideCode(code)]).sort(([a], [b]) => a! - b!),
      ).toEqual([
        [5030, 5130],
        [5050, 5150],
        [5130, 5030],
        [5150, 5050],
        [5210, 5310],
        [5220, 5320],
        [5310, 5210],
        [5320, 5220],
      ]);
    });

    it('are symmetric: the opposite of a line\'s opposite is the line', () => {
      for (const code of pairedCodes) {
        expect(profitLossOppositeSideCode(profitLossOppositeSideCode(code)!)).toBe(code);
      }
    });

    it('join an expense line and an income line, neither of them a total', () => {
      expect(pairedCodes.length).toBeGreaterThan(0);
      for (const code of pairedCodes) {
        const opposite = profitLossOppositeSideCode(code)!;
        expect(PROFIT_LOSS_CODE_NAMES).toHaveProperty(String(opposite));
        expect(isDebitNaturedProfitLossCode(opposite)).toBe(!isDebitNaturedProfitLossCode(code));
        expect(PROFIT_LOSS_SUMMARY_CODES.has(code)).toBe(false);
        expect(PROFIT_LOSS_SUMMARY_CODES.has(opposite)).toBe(false);
      }
    });

    it('never move a line the form accepts a negative amount on', () => {
      for (const code of NEGATIVE_ALLOWED_PROFIT_LOSS_CODES) {
        expect(profitLossOppositeSideCode(code)).toBeUndefined();
      }
    });
  });
});

describe('buildBalanceSheetEntries', () => {
  const net = netAmountsByFinancialEntity(LEDGER);
  const retainedProfit = retainedProfitFromProfitAndLoss(buildProfitAndLossEntries(net, IRS_CODES));
  const entries = buildBalanceSheetEntries(net, IRS_CODES, retainedProfit);

  it('derives retained earnings from the after-tax profit', () => {
    // 6666 (400) − 5600 (100)
    expect(retainedProfit).toBe(300);
    expect(amountOf(entries, 9980)).toBe(300);
  });

  it('presents contra accounts as positive amounts subtracted from their section', () => {
    expect(amountOf(entries, 7310)).toBe(1000);
    expect(amountOf(entries, 7380)).toBe(10);
    expect(amountOf(entries, 7300)).toBe(990);
    expect(amountOf(entries, 8050)).toBe(300);
    expect(amountOf(entries, 8150)).toBe(60);
    expect(amountOf(entries, 8000)).toBe(240);
    expect(amountOf(entries, 9710)).toBe(30);
    expect(amountOf(entries, 9720)).toBe(20);
    expect(amountOf(entries, 9700)).toBe(10);
  });

  it('balances: total assets (8888) equal liabilities and equity (9999)', () => {
    // bank: 1000 − 400 − 50 − 300 − 20 − 80
    expect(amountOf(entries, 7110)).toBe(150);
    expect(amountOf(entries, 7000)).toBe(150 + 990 + 30);
    expect(amountOf(entries, 8888)).toBe(150 + 990 + 30 + 240);
    expect(amountOf(entries, 9999)).toBe(amountOf(entries, 8888));
  });

  it('adds opening retained earnings booked to an equity entity mapped to 9980', () => {
    const withOpening = buildBalanceSheetEntries(
      netAmountsByFinancialEntity([...LEDGER, entry('bank', 'opening-retained', 500)]),
      new Map([...IRS_CODES, ['opening-retained', 9980]]),
      retainedProfit,
    );
    expect(amountOf(withOpening, 9980)).toBe(800);
    expect(amountOf(withOpening, 9999)).toBe(amountOf(withOpening, 8888));
  });

  it('moves an overdrawn bank account to banks and overdrafts (9110)', () => {
    const overdrawn = buildBalanceSheetEntries(
      netAmountsByFinancialEntity([...LEDGER, entry('salaries', 'bank', 1000)]),
      IRS_CODES,
      retainedProfit - 1000,
    );
    expect(amountOf(overdrawn, 7110)).toBe(0);
    expect(amountOf(overdrawn, 9110)).toBe(1000 - 150);
    expect(amountOf(overdrawn, 9999)).toBe(amountOf(overdrawn, 8888));
  });

  it('keeps a negative balance visible on a line with no opposite side', () => {
    // a fixed asset can't be on the credit side: that is a booking error, not a reclassification
    const negative = buildBalanceSheetEntries(
      netAmountsByFinancialEntity([...LEDGER, entry('bank', 'computers', 500)]),
      IRS_CODES,
      retainedProfit,
    );
    expect(amountOf(negative, 8050)).toBe(300 - 500);
  });

  describe('accounts that can end the year on either side', () => {
    const codes = new Map<string, number>([
      ...IRS_CODES,
      ['supplier-a', 9220],
      ['supplier-b', 9220],
      ['income-tax', 7430],
      ['vat', 7440],
    ]);
    const ledger = [
      ...LEDGER,
      // supplier A billed 400 and was paid 100: owed 300
      entry('salaries', 'supplier-a', 400),
      entry('supplier-a', 'bank', 100),
      // supplier B was paid 250 ahead of its invoice of 50: an advance of 200
      entry('supplier-b', 'bank', 250),
      entry('salaries', 'supplier-b', 50),
      // tax provision 700 against advances of 600: 100 to pay
      entry('current-taxes', 'income-tax', 700),
      entry('income-tax', 'bank', 600),
      // VAT refund due 40
      entry('vat', 'share-capital', 40),
    ];
    const net = netAmountsByFinancialEntity(ledger);
    const entries = buildBalanceSheetEntries(
      net,
      codes,
      retainedProfitFromProfitAndLoss(buildProfitAndLossEntries(net, codes)),
    );

    it('splits suppliers by the side of each balance: owed (9220) and paid ahead (7410)', () => {
      expect(amountOf(entries, 9220)).toBe(300);
      expect(amountOf(entries, 7410)).toBe(200);
    });

    it('does not net the advances against the suppliers owed when the advances are larger', () => {
      const advancesNet = netAmountsByFinancialEntity([
        ...LEDGER,
        entry('salaries', 'supplier-a', 100),
        entry('supplier-b', 'bank', 250),
      ]);
      const advances = buildBalanceSheetEntries(
        advancesNet,
        codes,
        retainedProfitFromProfitAndLoss(buildProfitAndLossEntries(advancesNet, codes)),
      );
      expect(amountOf(advances, 9220)).toBe(100);
      expect(amountOf(advances, 7410)).toBe(250);
      expect(amountOf(advances, 9999)).toBe(amountOf(advances, 8888));
    });

    it('splits shareholders by the side of each balance', () => {
      const shareholders = new Map<string, number>([
        ...codes,
        ['shareholder-a', 7450],
        ['shareholder-b', 7450],
      ]);
      const shareholdersNet = netAmountsByFinancialEntity([
        ...LEDGER,
        // shareholder A owes the company 80; the company owes shareholder B 30
        entry('shareholder-a', 'bank', 80),
        entry('bank', 'shareholder-b', 30),
      ]);
      const result = buildBalanceSheetEntries(
        shareholdersNet,
        shareholders,
        retainedProfitFromProfitAndLoss(buildProfitAndLossEntries(shareholdersNet, shareholders)),
      );
      expect(amountOf(result, 7450)).toBe(80);
      expect(amountOf(result, 9435)).toBe(30);
      expect(amountOf(result, 9999)).toBe(amountOf(result, 8888));
    });

    it('reports an overdrawn bank account as a bank liability next to the other bank accounts', () => {
      const banks = new Map<string, number>([...codes, ['bank-b', 7110]]);
      const banksNet = netAmountsByFinancialEntity([...LEDGER, entry('salaries', 'bank-b', 60)]);
      const result = buildBalanceSheetEntries(
        banksNet,
        banks,
        retainedProfitFromProfitAndLoss(buildProfitAndLossEntries(banksNet, banks)),
      );
      const before = buildBalanceSheetEntries(
        netAmountsByFinancialEntity(LEDGER),
        IRS_CODES,
        retainedProfit,
      );
      expect(amountOf(result, 9110)).toBe(60);
      expect(amountOf(result, 7110)).toBe(amountOf(before, 7110));
      expect(amountOf(result, 9999)).toBe(amountOf(result, 8888));
    });

    it('moves a net tax liability to the liability side (9340), never a negative asset', () => {
      expect(amountOf(entries, 7430)).toBe(0);
      expect(amountOf(entries, 9340)).toBe(100);
    });

    describe('income tax kept in two accounts: advances (7430) and provision (9340)', () => {
      const twoAccounts = new Map<string, number>([
        ...IRS_CODES,
        ['tax-advances', 7430],
        ['tax-provision', 9340],
      ]);
      const build = (provision: number, advances: number) => {
        const twoAccountsNet = netAmountsByFinancialEntity([
          ...LEDGER,
          entry('current-taxes', 'tax-provision', provision),
          entry('tax-advances', 'bank', advances),
        ]);
        return buildBalanceSheetEntries(
          twoAccountsNet,
          twoAccounts,
          retainedProfitFromProfitAndLoss(buildProfitAndLossEntries(twoAccountsNet, twoAccounts)),
        );
      };

      it('reports only the net liability (9340) when the provision exceeds the advances', () => {
        const result = build(700, 600);
        expect(amountOf(result, 7430)).toBe(0);
        expect(amountOf(result, 9340)).toBe(100);
        expect(amountOf(result, 9999)).toBe(amountOf(result, 8888));
      });

      it('reports only the net receivable (7430) when the advances exceed the provision', () => {
        const result = build(50, 120);
        expect(amountOf(result, 7430)).toBe(70);
        expect(amountOf(result, 9340)).toBe(0);
        expect(amountOf(result, 9999)).toBe(amountOf(result, 8888));
      });
    });

    it('keeps a debit balance on its asset line (7440)', () => {
      expect(amountOf(entries, 7440)).toBe(40);
      expect(amountOf(entries, 9350)).toBe(0);
    });

    it('still balances', () => {
      expect(amountOf(entries, 9999)).toBe(amountOf(entries, 8888));
    });
  });
});

describe('bookDepreciationOfYear', () => {
  // the year's depreciation charge on three expense accounts, and a correction of the year before
  const net = netAmountsByFinancialEntity([
    entry('rnd-depreciation', 'accumulated-depreciation', 300),
    entry('gnm-depreciation', 'accumulated-depreciation', 120),
    entry('marketing-depreciation', 'accumulated-depreciation', 80),
    entry('rnd-depreciation', 'accumulated-depreciation', 45),
    entry('salaries', 'bank', 1000),
  ]);

  it('is the ledger total of the depreciation expense categories, a prior-year correction included', () => {
    expect(
      bookDepreciationOfYear(net, ['rnd-depreciation', 'gnm-depreciation', 'marketing-depreciation']),
    ).toBe(545);
  });

  it('skips categories that are not set, and counts one named twice once', () => {
    expect(bookDepreciationOfYear(net, ['gnm-depreciation', null, undefined])).toBe(120);
    expect(bookDepreciationOfYear(net, ['gnm-depreciation', 'gnm-depreciation'])).toBe(120);
  });

  it('is 0 for a year with nothing booked, and a reversal lowers it', () => {
    expect(bookDepreciationOfYear(new Map(), ['rnd-depreciation'])).toBe(0);
    const reversed = netAmountsByFinancialEntity([
      entry('rnd-depreciation', 'accumulated-depreciation', 300),
      entry('accumulated-depreciation', 'rnd-depreciation', 100),
    ]);
    expect(bookDepreciationOfYear(reversed, ['rnd-depreciation'])).toBe(200);
  });

  it('is unknown when the business has no depreciation expense category', () => {
    expect(bookDepreciationOfYear(net, [null, null, null])).toBeNull();
    expect(bookDepreciationOfYear(net, [])).toBeNull();
  });
});

describe('buildTaxAdjustmentEntries', () => {
  const baseInputs: Shaam6111TaxAdjustmentInputs = {
    profitBeforeTax: 400,
    researchAndDevelopmentAddBack: 0,
    researchAndDevelopmentForTax: 0,
    fines: 10,
    untaxableGifts: 5,
    businessTripsExcessExpenses: 7,
    salaryExcessExpenses: 3,
    reserves: 20,
    nontaxableLinkage: 4,
    taxableIncome: 0,
    hasPreferredTaxRate: false,
  };

  /** The tax report's taxable income (tax.helper.ts), before taking out special-rate income */
  function taxReportTaxableIncome(inputs: Shaam6111TaxAdjustmentInputs) {
    return (
      inputs.profitBeforeTax +
      inputs.researchAndDevelopmentAddBack +
      inputs.researchAndDevelopmentForTax +
      inputs.fines +
      inputs.untaxableGifts +
      inputs.businessTripsExcessExpenses +
      inputs.salaryExcessExpenses +
      inputs.reserves +
      inputs.nontaxableLinkage +
      (inputs.securitiesFairValue ?? 0) +
      (inputs.donations ?? 0)
    );
  }

  it('takes an unrealized securities fair value gain out as a deduction (200), a loss back in (190)', () => {
    const gainInputs = { ...baseInputs, securitiesFairValue: -300 };
    const gain = buildTaxAdjustmentEntries(gainInputs);
    expect(amountOf(gain, 190)).toBe(15);
    expect(amountOf(gain, 200)).toBe(300);
    expect(amountOf(gain, 500)).toBe(taxReportTaxableIncome(gainInputs));

    const lossInputs = { ...baseInputs, securitiesFairValue: 120 };
    const loss = buildTaxAdjustmentEntries(lossInputs);
    expect(amountOf(loss, 190)).toBe(15 + 120);
    expect(amountOf(loss, 200)).toBe(0);
    expect(amountOf(loss, 500)).toBe(taxReportTaxableIncome(lossInputs));
  });

  it('spreads the adjustments over the form lines, excess expenses on a line of their own (110)', () => {
    const entries = buildTaxAdjustmentEntries(baseInputs);
    expect(amountOf(entries, 100)).toBe(400);
    expect(amountOf(entries, 104)).toBe(400);
    expect(amountOf(entries, 110)).toBe(7 + 3);
    expect(amountOf(entries, 150)).toBe(20);
    expect(amountOf(entries, 182)).toBe(4);
    expect(amountOf(entries, 190)).toBe(10 + 5);
    expect(amountOf(entries, 200)).toBe(0);
    expect(amountOf(entries, 370)).toBe(25 + 20 + 4);
    expect(amountOf(entries, 510)).toBe(0);
    expect(amountOf(entries, 585)).toBe(0);
  });

  it('reports the dividends declared in the year (585) outside the totals', () => {
    const entries = buildTaxAdjustmentEntries({ ...baseInputs, dividendsDistributed: 1234.4 });
    expect(amountOf(entries, 585)).toBe(1234);
    expect(amountOf(entries, 500)).toBe(taxReportTaxableIncome(baseInputs));
  });

  it('keeps 400 = 100 + 370 and 500 equal to the tax report taxable income', () => {
    const entries = buildTaxAdjustmentEntries(baseInputs);
    expect(amountOf(entries, 400)).toBe(amountOf(entries, 100)! + amountOf(entries, 370)!);
    expect(amountOf(entries, 500)).toBe(taxReportTaxableIncome(baseInputs));
  });

  it('reports the section 20A R&D gross: the books R&D added back in 190, the deduction in 200', () => {
    const addition = buildTaxAdjustmentEntries({
      ...baseInputs,
      researchAndDevelopmentAddBack: 300,
      researchAndDevelopmentForTax: -250,
    });
    expect(amountOf(addition, 190)).toBe(300 + 15);
    expect(amountOf(addition, 200)).toBe(250);

    const deductionInputs = {
      ...baseInputs,
      researchAndDevelopmentAddBack: 300,
      researchAndDevelopmentForTax: -400,
    };
    const deduction = buildTaxAdjustmentEntries(deductionInputs);
    expect(amountOf(deduction, 190)).toBe(300 + 15);
    expect(amountOf(deduction, 200)).toBe(400);
    expect(amountOf(deduction, 370)).toBe(25 + 20 + 4 - 100);
    expect(amountOf(deduction, 500)).toBe(taxReportTaxableIncome(deductionInputs));
  });

  it('keeps 190 − 200 on the rounded net, so 400 stays on the books', () => {
    const inputs = {
      ...baseInputs,
      researchAndDevelopmentAddBack: 100.4,
      researchAndDevelopmentForTax: -50.4,
      fines: 0.4,
      untaxableGifts: 0,
      businessTripsExcessExpenses: 0,
      salaryExcessExpenses: 0,
      nontaxableLinkage: 0,
    };
    const entries = buildTaxAdjustmentEntries(inputs);
    expect(amountOf(entries, 190)).toBe(101);
    expect(amountOf(entries, 200)).toBe(101 - 50);
    expect(amountOf(entries, 400)).toBe(400 + 20 + 50);
  });

  it('reports a refund of excess expenses as a deduction (200), never a negative 110', () => {
    const inputs = {
      ...baseInputs,
      fines: 0,
      untaxableGifts: 0,
      businessTripsExcessExpenses: 20,
      salaryExcessExpenses: -70,
      nontaxableLinkage: 0,
    };
    const entries = buildTaxAdjustmentEntries(inputs);
    expect(amountOf(entries, 110)).toBe(0);
    expect(amountOf(entries, 190)).toBe(0);
    expect(amountOf(entries, 200)).toBe(50);
    expect(amountOf(entries, 500)).toBe(taxReportTaxableIncome(inputs));
  });

  it('rounds the excess expenses (110) once, and leaves what rounding drops with 190 / 200', () => {
    const inputs = {
      ...baseInputs,
      fines: 0,
      untaxableGifts: 0,
      businessTripsExcessExpenses: 7.3,
      salaryExcessExpenses: 3.3,
      nontaxableLinkage: 0,
    };
    const entries = buildTaxAdjustmentEntries(inputs);
    expect(amountOf(entries, 110)).toBe(11);
    expect(excessExpensesAddBack(inputs)).toBe(11);
    // the 0.4 that rounding added to 110 is no deduction
    expect(amountOf(entries, 190)).toBe(0);
    expect(amountOf(entries, 200)).toBe(0);
    expect(amountOf(entries, 500)).toBe(Math.round(taxReportTaxableIncome(inputs)));
  });

  it('keeps 110 + 190 on what 190 alone was, with no deduction (200) from rounding 110', () => {
    const inputs = {
      ...baseInputs,
      fines: 10.6,
      untaxableGifts: 0,
      businessTripsExcessExpenses: 5.3,
      salaryExcessExpenses: 0.3,
      nontaxableLinkage: 0,
    };
    // 10.6 + 5.6 = 16.2: 190 alone was 16
    const entries = buildTaxAdjustmentEntries(inputs);
    expect(amountOf(entries, 110)).toBe(6);
    expect(amountOf(entries, 190)).toBe(10);
    expect(amountOf(entries, 200)).toBe(0);
    expect(amountOf(entries, 500)).toBe(Math.round(taxReportTaxableIncome(inputs)));

    // rounding 110 down leaves its remainder with 190: 10.6 + 5.4 = 16
    const down = buildTaxAdjustmentEntries({ ...inputs, salaryExcessExpenses: 0.1 });
    expect(amountOf(down, 110)).toBe(5);
    expect(amountOf(down, 190)).toBe(11);
    expect(amountOf(down, 200)).toBe(0);

    // under half a shekel of excess expenses is no line 110: it stays an addition in 190
    const small = buildTaxAdjustmentEntries({
      ...inputs,
      businessTripsExcessExpenses: 0.2,
      salaryExcessExpenses: 0.2,
    });
    expect(amountOf(small, 110)).toBe(0);
    expect(amountOf(small, 190)).toBe(11);
    expect(amountOf(small, 200)).toBe(0);
  });

  it('rounds a sum of half a shekel up, also when floating point left it a hair short', () => {
    // the adjustments sum to 51.5 less a floating-point hair, which is 52, as the financial
    // statements and the tax adjustment document print it, whatever order the terms are added in
    // (it was 51 while the form rounded with `Math.round`, which parted from those two)
    const entries = buildTaxAdjustmentEntries({
      ...baseInputs,
      profitBeforeTax: 0.12,
      profitAndLossTotal: 0,
      researchAndDevelopmentAddBack: 14.89,
      researchAndDevelopmentForTax: -10.21,
      fines: 10.68,
      untaxableGifts: 4.32,
      businessTripsExcessExpenses: 14.42,
      salaryExcessExpenses: 3.17,
      reserves: 0,
      nontaxableLinkage: 0,
      donations: -0.07,
      securitiesFairValue: 14.18,
    });
    expect(amountOf(entries, 110)).toBe(18);
    expect(amountOf(entries, 370)).toBe(52);
    expect(amountOf(entries, 400)).toBe(52);
  });

  it('takes a manual amount for the excess expenses (110)', () => {
    const entries = buildTaxAdjustmentEntries({ ...baseInputs, overrides: new Map([[110, 40]]) });
    expect(amountOf(entries, 110)).toBe(40);
    expect(amountOf(entries, 500)).toBe(taxReportTaxableIncome(baseInputs) + 30);
  });

  it('reports a negative depreciation total as 0 on both lines', () => {
    const entries = buildTaxAdjustmentEntries({ ...baseInputs, depreciation: -50 });
    expect(amountOf(entries, 120)).toBe(0);
    expect(amountOf(entries, 130)).toBe(0);
    expect(amountOf(entries, 500)).toBe(taxReportTaxableIncome(baseInputs));
  });

  it('carries 130 with a manual 120, so a manual amount on 120 alone moves no total', () => {
    const inputs = { ...baseInputs, depreciation: 465 };
    const computed = buildTaxAdjustmentEntries(inputs);
    const manual = buildTaxAdjustmentEntries({ ...inputs, overrides: new Map([[120, 420]]) });

    expect(amountOf(manual, 120)).toBe(420);
    expect(amountOf(manual, 130)).toBe(420);
    for (const code of [370, 400, 500]) {
      expect(amountOf(manual, code)).toBe(amountOf(computed, code));
    }
  });

  it('lets a manual 130 stand on its own, with or without a manual 120', () => {
    const inputs = { ...baseInputs, depreciation: 465 };
    const computed = buildTaxAdjustmentEntries(inputs);

    const only130 = buildTaxAdjustmentEntries({ ...inputs, overrides: new Map([[130, 400]]) });
    expect(amountOf(only130, 120)).toBe(465);
    expect(amountOf(only130, 130)).toBe(400);
    expect(amountOf(only130, 400)).toBe(amountOf(computed, 400)! + 65);

    const both = buildTaxAdjustmentEntries({
      ...inputs,
      overrides: new Map([
        [120, 420],
        [130, 400],
      ]),
    });
    expect(amountOf(both, 120)).toBe(420);
    expect(amountOf(both, 130)).toBe(400);
    expect(amountOf(both, 400)).toBe(amountOf(computed, 400)! + 20);
  });

  it('reports book and tax depreciation (120 / 130) as equal, leaving 370 unchanged', () => {
    const entries = buildTaxAdjustmentEntries({ ...baseInputs, depreciation: 1234.4 });
    expect(amountOf(entries, 120)).toBe(1234);
    expect(amountOf(entries, 130)).toBe(1234);
    expect(amountOf(entries, 370)).toBe(25 + 20 + 4);
  });

  it('reports financing expenses on tax debts in 182, and a net credit as a deduction', () => {
    // what rounding leaves on 182 stays with the other additions
    const rounded = buildTaxAdjustmentEntries({ ...baseInputs, nontaxableLinkage: 4.4 });
    expect(amountOf(rounded, 182)).toBe(4);
    expect(amountOf(rounded, 500)).toBe(Math.round(taxReportTaxableIncome(baseInputs) + 0.4));

    const credit = buildTaxAdjustmentEntries({ ...baseInputs, nontaxableLinkage: -30 });
    expect(amountOf(credit, 182)).toBe(0);
    expect(amountOf(credit, 200)).toBe(30);
  });

  it('reports donations in 183 and keeps 500 on the taxable income', () => {
    const inputs = { ...baseInputs, donations: 60 };
    const entries = buildTaxAdjustmentEntries(inputs);
    expect(amountOf(entries, 183)).toBe(60);
    expect(amountOf(entries, 370)).toBe(25 + 20 + 4 + 60);
    expect(amountOf(entries, 500)).toBe(taxReportTaxableIncome(inputs));
  });

  it('reports expenses of earlier years in 190 and income of them in 200', () => {
    const expenses = buildTaxAdjustmentEntries({ ...baseInputs, priorPeriodAdjustments: 60 });
    expect(amountOf(expenses, 190)).toBe(15 + 60);
    expect(amountOf(expenses, 500)).toBe(taxReportTaxableIncome(baseInputs) + 60);
    const income = buildTaxAdjustmentEntries({ ...baseInputs, priorPeriodAdjustments: -60 });
    expect(amountOf(income, 190)).toBe(15);
    expect(amountOf(income, 200)).toBe(60);
    expect(amountOf(income, 500)).toBe(taxReportTaxableIncome(baseInputs) - 60);
    // and a year without any reports what it did
    expect(buildTaxAdjustmentEntries({ ...baseInputs, priorPeriodAdjustments: 0 })).toEqual(
      buildTaxAdjustmentEntries(baseInputs),
    );
  });

  it('replaces computed lines with manual amounts and recomputes the totals', () => {
    const entries = buildTaxAdjustmentEntries({
      ...baseInputs,
      overrides: new Map([
        [190, 0],
        [160, 15],
        [480, 100],
        // totals and 100 are always computed
        [370, 999],
        [100, 999],
      ]),
    });
    expect(amountOf(entries, 100)).toBe(400);
    expect(amountOf(entries, 190)).toBe(0);
    expect(amountOf(entries, 160)).toBe(15);
    expect(amountOf(entries, 370)).toBe(10 + 20 + 15 + 4);
    expect(amountOf(entries, 400)).toBe(400 + 49);
    expect(amountOf(entries, 480)).toBe(100);
    expect(amountOf(entries, 500)).toBe(449 - 100);
  });

  it('only accepts manual amounts for lines that are not computed totals', () => {
    expect(isOverridableTaxAdjustmentCode(480)).toBe(true);
    expect(isOverridableTaxAdjustmentCode(120)).toBe(true);
    expect(isOverridableTaxAdjustmentCode(100)).toBe(false);
    expect(isOverridableTaxAdjustmentCode(370)).toBe(false);
    expect(isOverridableTaxAdjustmentCode(500)).toBe(false);
    expect(isOverridableTaxAdjustmentCode(12345)).toBe(false);
  });

  it('reports special-rate income (510) only with a preferred rate, and never negative', () => {
    expect(
      amountOf(buildTaxAdjustmentEntries({ ...baseInputs, taxableIncome: 449 }), 510),
    ).toBe(0);
    expect(
      amountOf(
        buildTaxAdjustmentEntries({ ...baseInputs, taxableIncome: 449, hasPreferredTaxRate: true }),
        510,
      ),
    ).toBe(449);
    expect(
      amountOf(
        buildTaxAdjustmentEntries({ ...baseInputs, taxableIncome: -10, hasPreferredTaxRate: true }),
        510,
      ),
    ).toBe(0);
  });
});

describe('rounding to the shekel', () => {
  const ROUNDING_IRS_CODES = new Map<string, number>([
    ['bank', 7110],
    ['share-capital', 9910],
    ['revenue', 1030],
    ['salaries', 3511],
  ]);

  it('allows half a shekel per rounded line, plus half a shekel for the total', () => {
    expect(roundingTolerance(0)).toBe(0.5);
    expect(roundingTolerance(4)).toBe(2.5);
  });

  it('sets 100 to 6666 when they differ only by rounding, and keeps 400 on the books', () => {
    // revenue 1,000.60 and salaries 300.40 round to 1,001 and 300: 6666 = 701, the books 700.20
    const profitAndLoss = buildProfitAndLossEntries(
      netAmountsByFinancialEntity([
        entry('bank', 'revenue', 1000.6),
        entry('salaries', 'bank', 300.4),
      ]),
      ROUNDING_IRS_CODES,
    );
    expect(amountOf(profitAndLoss, 6666)).toBe(701);
    expect(profitAndLossMatchesBooks(profitAndLoss, 700.2)).toBe(true);

    const taxAdjustment = buildTaxAdjustmentEntries({
      profitBeforeTax: 700.2,
      profitAndLossTotal: 701,
      researchAndDevelopmentAddBack: 0,
      researchAndDevelopmentForTax: 0,
      fines: 0,
      untaxableGifts: 0,
      businessTripsExcessExpenses: 0,
      salaryExcessExpenses: 0,
      reserves: 0,
      nontaxableLinkage: 0,
      taxableIncome: 700.2,
      hasPreferredTaxRate: false,
    });
    // rule 3.7: 100 = 6666
    expect(amountOf(taxAdjustment, 100)).toBe(701);
    // the rounding difference is a deduction, so the taxable income stays the books' 700
    expect(amountOf(taxAdjustment, 200)).toBe(1);
    expect(amountOf(taxAdjustment, 400)).toBe(700);
    expect(amountOf(taxAdjustment, 500)).toBe(700);
  });

  it('does not treat a real mapping gap as rounding', () => {
    const profitAndLoss = buildProfitAndLossEntries(
      netAmountsByFinancialEntity([entry('bank', 'revenue', 1000)]),
      ROUNDING_IRS_CODES,
    );
    // the books also hold 300 of expenses that no IRS code carries into 6666
    expect(profitAndLossMatchesBooks(profitAndLoss, 700)).toBe(false);
  });

  it('absorbs a rounding difference between the two sides of the balance sheet in 9980', () => {
    // bank 1,000.80 funded by share capital 600.40 and revenue 400.40: 1,001 against 600 + 400
    const net = netAmountsByFinancialEntity([
      entry('bank', 'share-capital', 600.4),
      entry('bank', 'revenue', 400.4),
    ]);
    const profitAndLoss = buildProfitAndLossEntries(net, ROUNDING_IRS_CODES);
    const balanceSheet = buildBalanceSheetEntries(
      net,
      ROUNDING_IRS_CODES,
      retainedProfitFromProfitAndLoss(profitAndLoss),
      1,
    );
    expect(amountOf(balanceSheet, 7110)).toBe(1001);
    expect(amountOf(balanceSheet, 9910)).toBe(600);
    expect(amountOf(balanceSheet, 9980)).toBe(401);
    expect(amountOf(balanceSheet, 9999)).toBe(amountOf(balanceSheet, 8888));
  });

  it('leaves a difference larger than rounding visible', () => {
    // 100 left the bank to an entity with no IRS code: the sides really differ
    const net = netAmountsByFinancialEntity([
      entry('bank', 'share-capital', 1000),
      entry('unmapped', 'bank', 100),
    ]);
    const balanceSheet = buildBalanceSheetEntries(net, ROUNDING_IRS_CODES, 0);
    expect(amountOf(balanceSheet, 8888)).toBe(900);
    expect(amountOf(balanceSheet, 9999)).toBe(1000);
    expect(amountOf(balanceSheet, 9980)).toBe(0);
  });
});

describe('fileEntries', () => {
  it('keeps non-zero lines and the mandatory totals only', () => {
    const balanceSheet = [
      { code: 7000, amount: 0 },
      { code: 7110, amount: 0 },
      { code: 7310, amount: 5 },
      { code: 8888, amount: 0 },
      { code: 9000, amount: 0 },
      { code: 9999, amount: 0 },
    ];
    expect(fileEntries(balanceSheet, 'balanceSheet').map(e => e.code)).toEqual([
      7000, 7310, 8888, 9000, 9999,
    ]);
    expect(
      fileEntries(
        [
          { code: 1010, amount: 0 },
          { code: 6666, amount: 0 },
        ],
        'profitAndLoss',
      ).map(e => e.code),
    ).toEqual([6666]);
  });

  it('fits a full report in the 150-line sections', () => {
    const entries = buildProfitAndLossEntries(netAmountsByFinancialEntity(LEDGER), IRS_CODES);
    expect(entries.length).toBeGreaterThan(150);
    expect(fileEntries(entries, 'profitAndLoss').length).toBeLessThan(150);
  });
});

describe('isCorporateRegistrationNumber', () => {
  it('recognizes companies, not partnerships or personal IDs', () => {
    expect(isCorporateRegistrationNumber('516123456')).toBe(true);
    expect(isCorporateRegistrationNumber('520000000')).toBe(true);
    expect(isCorporateRegistrationNumber('550000000')).toBe(false);
    expect(isCorporateRegistrationNumber('012345678')).toBe(false);
    expect(isCorporateRegistrationNumber('51612345')).toBe(false);
    expect(isCorporateRegistrationNumber(null)).toBe(false);
  });
});

describe('selectWithholdingTaxFileNumber', () => {
  const COMPANY_NUMBER = '516123452';
  const WITHHOLDING = '937000008';

  it('takes company_tax_id first, trimmed', () => {
    expect(
      selectWithholdingTaxFileNumber(
        { company_tax_id: ` ${WITHHOLDING} `, tax_nikuim_pinkas_number: '951400001' },
        COMPANY_NUMBER,
      ),
    ).toBe(WITHHOLDING);
  });

  it('falls back to tax_nikuim_pinkas_number', () => {
    expect(
      selectWithholdingTaxFileNumber(
        { company_tax_id: null, tax_nikuim_pinkas_number: WITHHOLDING },
        COMPANY_NUMBER,
      ),
    ).toBe(WITHHOLDING);
    expect(
      selectWithholdingTaxFileNumber(
        { company_tax_id: '  ', tax_nikuim_pinkas_number: WITHHOLDING },
        COMPANY_NUMBER,
      ),
    ).toBe(WITHHOLDING);
  });

  it("skips the company's own number", () => {
    expect(
      selectWithholdingTaxFileNumber(
        { company_tax_id: COMPANY_NUMBER, tax_nikuim_pinkas_number: WITHHOLDING },
        COMPANY_NUMBER,
      ),
    ).toBe(WITHHOLDING);
    expect(
      selectWithholdingTaxFileNumber({ company_tax_id: COMPANY_NUMBER }, COMPANY_NUMBER),
    ).toBeUndefined();
  });

  it("skips the company's own number when it is stored with surrounding whitespace", () => {
    expect(
      selectWithholdingTaxFileNumber(
        { company_tax_id: COMPANY_NUMBER, tax_nikuim_pinkas_number: WITHHOLDING },
        ` ${COMPANY_NUMBER} `,
      ),
    ).toBe(WITHHOLDING);
    expect(
      selectWithholdingTaxFileNumber({ company_tax_id: COMPANY_NUMBER }, `${COMPANY_NUMBER}\n`),
    ).toBeUndefined();
  });

  it('skips numbers that are not valid Israeli IDs', () => {
    expect(
      selectWithholdingTaxFileNumber(
        { company_tax_id: '937000009', tax_nikuim_pinkas_number: WITHHOLDING },
        COMPANY_NUMBER,
      ),
    ).toBe(WITHHOLDING);
    expect(selectWithholdingTaxFileNumber({ company_tax_id: 'abc' }, COMPANY_NUMBER)).toBeUndefined();
  });

  it('is undefined without an admin business', () => {
    expect(selectWithholdingTaxFileNumber(null, COMPANY_NUMBER)).toBeUndefined();
    expect(selectWithholdingTaxFileNumber(undefined, COMPANY_NUMBER)).toBeUndefined();
  });
});

describe('suppliers and customers by who they are', () => {
  const LOCAL_SUPPLIER: Shaam6111Counterparty = { isLocal: true, isClient: false };
  const FOREIGN_SUPPLIER: Shaam6111Counterparty = { isLocal: false, isClient: false };
  const LOCAL_CUSTOMER: Shaam6111Counterparty = { isLocal: true, isClient: true };
  const FOREIGN_CUSTOMER: Shaam6111Counterparty = { isLocal: false, isClient: true };

  describe('balanceSheetLine', () => {
    it('reports a supplier the company owes by where it is, whichever line it is mapped to', () => {
      expect(balanceSheetLine(9220, false, LOCAL_SUPPLIER).line).toBe(9210);
      expect(balanceSheetLine(9210, false, LOCAL_SUPPLIER).line).toBe(9210);
      expect(balanceSheetLine(9210, false, FOREIGN_SUPPLIER).line).toBe(9220);
      expect(balanceSheetLine(9220, false, FOREIGN_SUPPLIER).line).toBe(9220);
    });

    it('keeps other suppliers (9290) and every other line where they are mapped', () => {
      expect(balanceSheetLine(9290, false, LOCAL_SUPPLIER).line).toBe(9290);
      expect(balanceSheetLine(7320, false, LOCAL_CUSTOMER).line).toBe(7320);
      expect(balanceSheetLine(9490, false, LOCAL_SUPPLIER).line).toBe(9490);
    });

    it('reports a supplier with a debit balance as an advance to suppliers', () => {
      for (const code of [9210, 9220, 9290]) {
        expect(balanceSheetLine(code, true, LOCAL_SUPPLIER)).toEqual({
          line: 7410,
          isAssumed: false,
        });
        expect(balanceSheetLine(code, true, FOREIGN_SUPPLIER).line).toBe(7410);
      }
    });

    it('sends an account mapped to advances to suppliers that the company owes back to suppliers', () => {
      expect(balanceSheetLine(7410, true, LOCAL_SUPPLIER).line).toBe(9210);
      expect(balanceSheetLine(7410, true, FOREIGN_SUPPLIER).line).toBe(9220);
      expect(balanceSheetLine(7410, false, FOREIGN_SUPPLIER).line).toBe(7410);
    });

    it('reports a debit balance on advances from customers by who the counterparty is', () => {
      expect(balanceSheetLine(9370, true, LOCAL_CUSTOMER).line).toBe(7310);
      expect(balanceSheetLine(9370, true, FOREIGN_CUSTOMER).line).toBe(7320);
      expect(balanceSheetLine(9370, true, LOCAL_SUPPLIER).line).toBe(7410);
      expect(balanceSheetLine(9370, true, FOREIGN_SUPPLIER).line).toBe(7410);
      expect(balanceSheetLine(9370, false, FOREIGN_SUPPLIER).line).toBe(9370);
    });

    it('without the counterparty keeps a supplier where it is mapped, and assumes a local customer on 9370', () => {
      expect(balanceSheetLine(9220, false).line).toBe(9220);
      expect(balanceSheetLine(9210, true)).toEqual({ line: 7410, isAssumed: false });
      expect(balanceSheetLine(7410, true)).toEqual({ line: 7410, isAssumed: false });
      expect(balanceSheetLine(9370, true)).toEqual({ line: 7310, isAssumed: true });
    });

    it('leaves the other lines to their opposite line', () => {
      expect(balanceSheetLine(7310, true, FOREIGN_CUSTOMER).line).toBe(9370);
      expect(balanceSheetLine(9110, true).line).toBe(7110);
      expect(balanceSheetLine(9910, true).line).toBe(9910);
    });
  });

  // credit − debit: a positive amount is owed by the company
  const net = new Map<string, number>([
    ['bank', -1000],
    ['share-capital', 780],
    ['local-supplier-owed', 300],
    ['foreign-supplier-owed', 200],
    ['local-supplier-paid-ahead', -150],
    ['customer-refund-due', -40],
    ['foreign-customer-refund-due', -60],
    ['supplier-on-advances', -70],
    ['advances-category', -80],
    ['customer-paid-ahead', 120],
  ]);
  const codes = new Map<string, number>([
    ['bank', 7110],
    ['share-capital', 9910],
    // every supplier is mapped to suppliers abroad
    ['local-supplier-owed', 9220],
    ['foreign-supplier-owed', 9220],
    ['local-supplier-paid-ahead', 9220],
    ['customer-refund-due', 9370],
    ['foreign-customer-refund-due', 9370],
    ['supplier-on-advances', 9370],
    ['advances-category', 9370],
    ['customer-paid-ahead', 9370],
  ]);
  const counterparties = new Map<string, Shaam6111Counterparty>([
    ['local-supplier-owed', LOCAL_SUPPLIER],
    ['foreign-supplier-owed', FOREIGN_SUPPLIER],
    ['local-supplier-paid-ahead', LOCAL_SUPPLIER],
    ['customer-refund-due', LOCAL_CUSTOMER],
    ['foreign-customer-refund-due', FOREIGN_CUSTOMER],
    ['supplier-on-advances', FOREIGN_SUPPLIER],
    ['customer-paid-ahead', LOCAL_CUSTOMER],
  ]);
  const counterpartyOf = (entityKey: string) => counterparties.get(entityKey.split(':')[0]);
  const entries = buildBalanceSheetEntries(net, codes, 0, 0, counterpartyOf);

  it('puts each supplier the company owes on the line of its country', () => {
    expect(amountOf(entries, 9210)).toBe(300);
    expect(amountOf(entries, 9220)).toBe(200);
  });

  it('puts suppliers with a debit balance on 7410 and nowhere in the liabilities', () => {
    // the supplier paid ahead (150) and the supplier mapped to 9370 (70)
    expect(amountOf(entries, 7410)).toBe(220);
    expect(amountOf(entries, 9200)).toBe(500);
  });

  it('puts customers with a debit balance on 9370 on the customers line of their country', () => {
    // the local customer (40) and the account nothing is known about (80)
    expect(amountOf(entries, 7310)).toBe(120);
    expect(amountOf(entries, 7320)).toBe(60);
    expect(amountOf(entries, 9370)).toBe(120);
  });

  it('carries no negative amount and keeps the two sides equal', () => {
    expect(entries.filter(entry => entry.amount < 0)).toEqual([]);
    expect(amountOf(entries, 8888)).toBe(amountOf(entries, 9999));
  });

  it('reads the entity of a key that is an entity and a code', () => {
    const keyed = buildBalanceSheetEntries(
      new Map([['local-supplier-owed:9220', 300]]),
      new Map([['local-supplier-owed:9220', 9220]]),
      0,
      0,
      counterpartyOf,
    );
    expect(amountOf(keyed, 9210)).toBe(300);
    expect(amountOf(keyed, 9220)).toBe(0);
  });

  it('gives the same report as before in a year with no affected balance', () => {
    // suppliers owed on the line of their country, a supplier paid ahead, customers on their own
    // side and one who paid ahead: nothing here is placed by who the counterparty is
    const unaffectedNet = new Map<string, number>([
      ['bank', -1000],
      ['share-capital', 510],
      ['local-supplier-owed', 300],
      ['foreign-supplier-owed', 200],
      ['foreign-supplier-paid-ahead', -150],
      ['local-customer', -90],
      ['foreign-customer', -60],
      ['customer-paid-ahead', 120],
      ['other-suppliers', 170],
    ]);
    const unaffectedCodes = new Map<string, number>([
      ['bank', 7110],
      ['share-capital', 9910],
      ['local-supplier-owed', 9210],
      ['foreign-supplier-owed', 9220],
      ['foreign-supplier-paid-ahead', 9220],
      ['local-customer', 7310],
      ['foreign-customer', 7320],
      ['customer-paid-ahead', 7310],
      ['other-suppliers', 9290],
    ]);
    const facts = new Map<string, Shaam6111Counterparty>([
      ['local-supplier-owed', LOCAL_SUPPLIER],
      ['foreign-supplier-owed', FOREIGN_SUPPLIER],
      ['foreign-supplier-paid-ahead', FOREIGN_SUPPLIER],
      ['local-customer', LOCAL_CUSTOMER],
      ['foreign-customer', FOREIGN_CUSTOMER],
      ['customer-paid-ahead', LOCAL_CUSTOMER],
      ['other-suppliers', LOCAL_SUPPLIER],
    ]);
    const before = buildBalanceSheetEntries(unaffectedNet, unaffectedCodes, 0);
    const after = buildBalanceSheetEntries(unaffectedNet, unaffectedCodes, 0, 0, key =>
      facts.get(key),
    );
    expect(after).toEqual(before);
    expect(amountOf(after, 8888)).toBe(amountOf(after, 9999));
    expect(amountOf(after, 7410)).toBe(150);
    expect(amountOf(after, 9370)).toBe(120);
  });

  it('without counterparties reports suppliers where they are mapped, as before', () => {
    const plain = buildBalanceSheetEntries(net, codes, 0);
    expect(amountOf(plain, 9210)).toBe(0);
    expect(amountOf(plain, 9220)).toBe(500);
    expect(amountOf(plain, 7410)).toBe(150);
  });

  describe('balanceSheetPlacements', () => {
    const placements = balanceSheetPlacements(net, codes, counterpartyOf);
    const of = (entityKey: string) => placements.find(p => p.entityKey === entityKey);

    it('says the line of each account and whether it changed sides', () => {
      expect(of('local-supplier-owed')).toEqual({
        entityKey: 'local-supplier-owed',
        code: 9220,
        line: 9210,
        isOnOtherSide: false,
        isAssumed: false,
        isNegative: false,
      });
      expect(of('local-supplier-paid-ahead')).toMatchObject({ line: 7410, isOnOtherSide: true });
      expect(of('customer-paid-ahead')).toMatchObject({ line: 9370, isOnOtherSide: false });
    });

    it('marks the line chosen without knowing the counterparty', () => {
      expect(placements.filter(p => p.isAssumed).map(p => p.entityKey)).toEqual([
        'advances-category',
      ]);
    });

    it('agrees with the entries line by line', () => {
      const byLine = new Map<number, number>();
      for (const { entityKey, line } of placements) {
        byLine.set(line, (byLine.get(line) ?? 0) + Math.abs(net.get(entityKey)!));
      }
      for (const [line, amount] of byLine) {
        expect(amountOf(entries, line)).toBe(amount);
      }
    });

    it('marks a balance that stays on a line as a negative amount', () => {
      // an account that is not a business, mapped to advances to suppliers, that the company owes
      const [owed] = balanceSheetPlacements(new Map([['advances', 90]]), new Map([['advances', 7410]]));
      expect(owed).toMatchObject({ line: 7410, isOnOtherSide: false, isNegative: true });
      expect(placements.filter(p => p.isNegative)).toEqual([]);
    });

    it('leaves out balances of under half a shekel, accounts with no line, and profit and loss', () => {
      const few = balanceSheetPlacements(
        new Map([
          ['residue', 0.4],
          ['unmapped', 50],
          ['revenue', 500],
        ]),
        new Map([
          ['residue', 9220],
          ['revenue', 1030],
        ]),
      );
      expect(few).toEqual([]);
    });
  });
});
