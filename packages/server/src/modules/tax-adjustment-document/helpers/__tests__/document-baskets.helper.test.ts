import { describe, expect, it } from 'vitest';
import {
  buildDocument,
  lossPresentationProblems,
  wholeBasket,
  type DocumentModel,
} from '../document-builder.helper.js';
import {
  AMOUNTS,
  basketsOf,
  documentInput,
  form1344Of,
  form6111Of,
  NO_AMOUNTS,
  readySettings,
  type YearAmounts,
} from './document-fixture.js';

/** Dummy data only. */

const build = (amounts: Partial<YearAmounts>, over: Parameters<typeof documentInput>[0] = {}) =>
  buildDocument(documentInput({ amounts: { ...NO_AMOUNTS, ...amounts }, ...over }));
const printed = (model: DocumentModel) =>
  model.table.rows.map(row => [row.key, row.kind, row.figure?.text ?? null]);
const captions = (model: DocumentModel) =>
  Object.fromEntries(model.table.rows.map(row => [row.key, row.label]));
const shownOf = (model: DocumentModel) =>
  Object.fromEntries(
    model.table.rows.filter(row => row.figure).map(row => [row.key, row.figure!.shown]),
  );
const check = (model: DocumentModel, key: string) => model.checks.find(c => c.key === key)!;
const notPassing = (model: DocumentModel) =>
  model.checks.filter(c => c.status !== 'PASS').map(c => [c.key, c.status]);

/** A loss of the preferred enterprise beside regular-rate income and a capital loss. */
const MIXED: YearAmounts = {
  ...NO_AMOUNTS,
  profitBeforeTax: -320_000,
  fines: 10_000,
  taxableIncome: -300_000,
  taxRate: 0.075,
  // 30,000 of deposit interest, 10,000 of dividends and a capital loss of 50,000
  specialTaxableIncome: -10_000,
  capitalResult: -50_000,
  securitiesIncome: 10_000,
};

describe('the kinds of income at the bottom of the table', () => {
  it('prints a profit year with one basket as before', () => {
    const model = build({
      profitBeforeTax: 500_000,
      fines: 3000,
      reserves: -8000,
      taxableIncome: 495_000,
    });
    expect(printed(model)).toEqual([
      ['profit', 'opening', '500,000'],
      ['addHeading', 'heading', null],
      ['fines', 'item', '3,000'],
      ['addTotal', 'subtotal', '3,000'],
      ['deductHeading', 'heading', null],
      ['reserves', 'item', '8,000'],
      ['deductTotal', 'subtotal', '8,000'],
      ['taxableIncome', 'total', '495,000'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '495,000'],
    ]);
    expect(captions(model)).toMatchObject({
      taxableIncome: 'הכנסה חייבת',
      splitHeading: 'ההכנסה החייבת מורכבת מ:',
      incomeAtTaxRate: 'הכנסה חייבת בשיעור מס של 23%',
    });
    expect(notPassing(model)).toEqual([]);
  });

  it('keeps the total over two baskets that are both a profit', () => {
    const model = buildDocument(documentInput({ amounts: AMOUNTS }));
    expect(printed(model).slice(-4)).toEqual([
      ['taxableIncome', 'total', '1,100,000'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '1,060,000'],
      ['incomeAtSpecialTaxRate', 'split', '40,000'],
    ]);
    expect(notPassing(model)).toEqual([]);
  });

  it('names the loss of a year with one basket, and carries it forward', () => {
    const model = build({ profitBeforeTax: -200_000, fines: 5000, taxableIncome: -195_000 });
    expect(printed(model).slice(-4)).toEqual([
      ['taxableIncome', 'total', '(195,000)'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '(195,000)'],
      ['businessLossCarried', 'carried', '195,000'],
    ]);
    expect(captions(model)).toMatchObject({
      taxableIncome: 'הפסד לצורכי מס',
      splitHeading: 'ההפסד לצורכי מס מורכב מ:',
      incomeAtTaxRate: 'הפסד לצורכי מס בשיעור מס של 23%',
      businessLossCarried: 'הפסד עסקי מועבר לשנים הבאות',
    });
    expect(notPassing(model)).toEqual([]);
  });

  it('prints each basket apart, and no total, when a loss stands beside another basket', () => {
    const model = buildDocument(
      documentInput({ amounts: MIXED, form1344: form1344Of(MIXED, undefined, true) }),
    );
    expect(printed(model)).toEqual([
      ['profit', 'opening', '(320,000)'],
      ['addHeading', 'heading', null],
      ['fines', 'item', '10,000'],
      ['addTotal', 'subtotal', '10,000'],
      ['basketsHeading', 'heading', null],
      ['incomeAtTaxRate', 'basket', '(300,000)'],
      ['businessLossCarried', 'carried', '300,000'],
      ['incomeAtSpecialTaxRate', 'basket', '30,000'],
      // after the 10,000 set off against the dividends of the year
      ['capitalLoss', 'basket', '(40,000)'],
      ['capitalLossCarried', 'carried', '40,000'],
    ]);
    expect(captions(model)).toMatchObject({
      incomeAtTaxRate: 'הפסד לצורכי מס בשיעור מס של 7.5%',
      incomeAtSpecialTaxRate: 'הכנסה חייבת בשיעור מס של 23%',
      capitalLoss: 'הפסד לצורכי מס: הפסד הון לאחר קיזוז בשנה',
    });
    // nothing nets the baskets, on any row
    expect(model.table.rows.some(row => Math.abs(row.figure?.shown ?? 0) === 310_000)).toBe(false);
    expect(notPassing(model)).toEqual([]);
  });

  it('prints two losses apart, not one sum of them', () => {
    const model = build({
      profitBeforeTax: -1500,
      taxableIncome: -1000,
      taxRate: 0.075,
      specialTaxableIncome: -500,
      capitalResult: -500,
    });
    expect(printed(model).slice(1)).toEqual([
      ['basketsHeading', 'heading', null],
      ['incomeAtTaxRate', 'basket', '(1,000)'],
      ['businessLossCarried', 'carried', '1,000'],
      ['capitalLoss', 'basket', '(500)'],
      ['capitalLossCarried', 'carried', '500'],
    ]);
    expect(notPassing(model)).toEqual([]);
  });

  it('keeps a capital loss apart from the income of a business with one tax rate', () => {
    const model = build({
      profitBeforeTax: 500,
      taxableIncome: 1000,
      specialTaxableIncome: -500,
      capitalResult: -500,
    });
    expect(printed(model).slice(1)).toEqual([
      ['basketsHeading', 'heading', null],
      ['incomeAtTaxRate', 'basket', '1,000'],
      ['capitalLoss', 'basket', '(500)'],
      ['capitalLossCarried', 'carried', '500'],
    ]);
    expect(notPassing(model)).toEqual([]);
  });

  it('has one income of the business loss and the deposit interest at one tax rate', () => {
    const model = build({ profitBeforeTax: 500, taxableIncome: -500, specialTaxableIncome: 1000 });
    expect(printed(model).slice(1)).toEqual([
      ['taxableIncome', 'total', '500'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '500'],
    ]);
  });

  it.each([-0.4, -0.5, 0, 0.4])('prints one basket when the other is %d, which is zero', other => {
    const model = build({
      profitBeforeTax: 1000 + other,
      taxableIncome: 1000,
      taxRate: 0.075,
      specialTaxableIncome: other,
    });
    expect(printed(model)).toEqual([
      ['profit', 'opening', '1,000'],
      ['taxableIncome', 'total', '1,000'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '1,000'],
    ]);
    expect(notPassing(model)).toEqual([]);
  });

  it('counts a basket that rounds to a shekel', () => {
    const model = build({
      profitBeforeTax: 999.4,
      taxableIncome: 1000,
      taxRate: 0.075,
      specialTaxableIncome: -0.6,
    });
    expect(shownOf(model)).toMatchObject({ incomeAtTaxRate: 1000, incomeAtSpecialTaxRate: -1 });
    expect(model.table.rows.some(row => row.kind === 'total')).toBe(false);
  });

  it('takes the captions a person typed, each for its own case', () => {
    const settings = readySettings();
    settings.table.labels = {
      incomeAtTaxRate: 'הכנסה ממפעל לדוגמה',
      lossAtTaxRate: 'הפסד ממפעל לדוגמה ({{rate}}%)',
      capitalLoss: 'הפסד מניירות ערך',
      capitalLossCarried: 'הפסד הון להעברה',
      basketsHeading: 'לפי מקור:',
    };
    const model = buildDocument(documentInput({ amounts: MIXED, settings }));
    expect(captions(model)).toMatchObject({
      basketsHeading: 'לפי מקור:',
      incomeAtTaxRate: 'הפסד ממפעל לדוגמה (7.5%)',
      capitalLoss: 'הפסד מניירות ערך',
      capitalLossCarried: 'הפסד הון להעברה',
    });
    expect(check(model, 'loss-presentation').status).toBe('PASS');
  });
});

describe('whole shekels of a year with a loss', () => {
  it('prints the losses as form 1344 does, and lets the income take the difference', () => {
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: 799.6,
      taxableIncome: 1000.4,
      taxRate: 0.075,
      specialTaxableIncome: -200.8,
      capitalResult: -200.8,
    };
    const model = buildDocument(documentInput({ amounts, form6111: form6111Of(amounts) }));
    // on their own they are 1,000 and (201), which is 799 against 800
    expect(shownOf(model)).toEqual({
      profit: 800,
      incomeAtTaxRate: 1001,
      capitalLoss: -201,
      capitalLossCarried: 201,
    });
    expect(notPassing(model)).toEqual([]);
  });

  it('lets the adjustments take the difference when there is only loss', () => {
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: -110,
      fines: 10.8,
      taxableIncome: -49.6,
      taxRate: 0.075,
      specialTaxableIncome: -49.6,
      capitalResult: -49.6,
    };
    const model = buildDocument(documentInput({ amounts, form6111: form6111Of(amounts) }));
    // -50 and -50 are what form 1344 has; the exact sum of -99.20 is -99 on form 6111
    expect(shownOf(model)).toMatchObject({ addTotal: 10, incomeAtTaxRate: -50, capitalLoss: -50 });
    expect(check(model, 'shown-sums').status).toBe('PASS');
    expect(check(model, 'form-1344').status).toBe('PASS');
    expect(check(model, 'form-6111')).toMatchObject({
      status: 'INFO',
      details: [
        'The incomes and losses printed here come to -100 and line 500 of form 6111 is -99: a difference of rounding, as each loss is rounded on its own.',
      ],
    });
  });

  it('keeps two losses as form 1344 has them when nothing can take the difference', () => {
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: -99.2,
      taxableIncome: -49.6,
      taxRate: 0.075,
      specialTaxableIncome: -49.6,
      capitalResult: -49.6,
    };
    const model = buildDocument(documentInput({ amounts, form6111: form6111Of(amounts) }));
    expect(shownOf(model)).toEqual({
      profit: -99,
      incomeAtTaxRate: -50,
      businessLossCarried: 50,
      capitalLoss: -50,
      capitalLossCarried: 50,
    });
    expect(check(model, 'shown-sums')).toEqual({
      key: 'shown-sums',
      status: 'INFO',
      message:
        'The printed figures add up to their printed totals, apart from a difference of rounding.',
      details: [
        'The printed rows come to -99 and the incomes and losses under them to -100: a difference of rounding, as each loss is printed as form 1344 has it.',
      ],
    });
    expect(notPassing(model)).toEqual([
      ['form-6111', 'INFO'],
      ['shown-sums', 'INFO'],
    ]);
  });

  it('says a shekel is rounding when the other basket is too small to print', () => {
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: -49.3,
      taxableIncome: -49.6,
      taxRate: 0.075,
      specialTaxableIncome: 0.3,
    };
    const model = buildDocument(documentInput({ amounts, form6111: form6111Of(amounts) }));
    expect(shownOf(model)).toMatchObject({ profit: -49, taxableIncome: -50, incomeAtTaxRate: -50 });
    expect(notPassing(model)).toEqual([
      ['form-6111', 'INFO'],
      ['shown-sums', 'INFO'],
    ]);
  });

  it('says a shekel is rounding when form 1344 rounds the two parts of a lone capital loss', () => {
    // 50,000.60 less 10,000.40 is 40,000.20, and form 1344 has 50,001 less 10,000
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: -40_000.2,
      specialTaxableIncome: -40_000.2,
      capitalResult: -50_000.6,
      securitiesIncome: 10_000.4,
      taxRate: 0.075,
    };
    const model = buildDocument(documentInput({ amounts, form6111: form6111Of(amounts) }));
    expect(shownOf(model)).toMatchObject({ profit: -40_000, capitalLoss: -40_001 });
    expect(notPassing(model)).toEqual([
      ['form-6111', 'INFO'],
      ['shown-sums', 'INFO'],
    ]);
  });

  it('fails a gap that rounding cannot explain', () => {
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: -99.2,
      taxableIncome: -49.6,
      taxRate: 0.075,
      specialTaxableIncome: -49.6,
      capitalResult: -49.6,
    };
    const statuses = (capitalLoss: number, over: Partial<YearAmounts> = {}) => {
      const [preferred, ...others] = basketsOf(amounts);
      const baskets = [
        preferred!,
        ...others.map(one => (one.basket === 'CAPITAL' ? { ...one, income: capitalLoss } : one)),
      ];
      const model = buildDocument(
        documentInput({
          amounts: { ...amounts, ...over },
          baskets,
          form6111: { profit: -99, taxableIncome: -99 },
        }),
      );
      return [check(model, 'shown-sums').status, check(model, 'form-6111').status];
    };
    // two amounts rounded allow one shekel: -100 against -99, and not -101
    expect(statuses(-49.6)).toEqual(['INFO', 'INFO']);
    expect(statuses(-50.6)).toEqual(['FAIL', 'FAIL']);
    // the same shekel is not rounding when the exact amounts do not add up either
    expect(statuses(-49.6, { profitBeforeTax: -98.9 })[0]).toBe('FAIL');
  });

  it('allows line 500 a shekel of rounding between two baskets, and not two', () => {
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: -99.2,
      taxableIncome: -49.6,
      taxRate: 0.075,
      specialTaxableIncome: -49.6,
      capitalResult: -49.6,
    };
    const status = (taxableIncome: number) =>
      check(
        buildDocument(documentInput({ amounts, form6111: { profit: -99, taxableIncome } })),
        'form-6111',
      ).status;
    expect([-101, -100, -99, -98].map(status)).toEqual(['FAIL', 'PASS', 'INFO', 'FAIL']);
  });

  it('keeps a loss of a shekel, and a capital loss form 1344 rounds up to one', () => {
    const model = build({
      profitBeforeTax: -4.44,
      taxableIncome: -0.63,
      taxRate: 0.075,
      specialTaxableIncome: -3.81,
      capitalResult: -3.78,
    });
    expect(shownOf(model)).toMatchObject({ profit: -4, incomeAtTaxRate: -1, capitalLoss: -4 });
    // 10.60 less 10.40 is 0.20, and rows 2 and 4 of form 1344 are 11 and 10
    const small = build({
      profitBeforeTax: 999.8,
      taxableIncome: 1000,
      taxRate: 0.075,
      specialTaxableIncome: -0.2,
      capitalResult: -10.6,
      securitiesIncome: 10.4,
    });
    expect(shownOf(small)).toMatchObject({ capitalLoss: -1, capitalLossCarried: 1 });
    expect(check(small, 'form-1344').status).toBe('PASS');
  });

  it('rounds a capital loss after its offset as rows 2 and 4 of form 1344 do', () => {
    // 50,000.60 less 10,000.40: the form has 50,001 less 10,000
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: -40_000.2,
      specialTaxableIncome: -40_000.2,
      capitalResult: -50_000.6,
      securitiesIncome: 10_000.4,
      taxRate: 0.075,
    };
    expect(basketsOf(amounts).at(-1)?.income).toBeCloseTo(-40_000.2);
    const model = buildDocument(
      documentInput({ amounts: { ...amounts, profitBeforeTax: -40_010, fines: 9.8 } }),
    );
    expect(shownOf(model)).toMatchObject({ capitalLoss: -40_001, capitalLossCarried: 40_001 });
    expect(check(model, 'form-1344').status).toBe('PASS');
    expect(check(model, 'shown-sums').status).toBe('PASS');
  });

  it('never moves a loss, and says when the rows differ by rounding, for many amounts of agorot', () => {
    const statuses = new Set<string>();
    const ROW_OF = {
      ALL: 'incomeAtTaxRate',
      PREFERRED_RATE: 'incomeAtTaxRate',
      REGULAR_RATE: 'incomeAtSpecialTaxRate',
      CAPITAL: 'capitalLoss',
    };
    // a fixed sequence, so a failure repeats
    let seed = 7;
    const next = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    const amount = (size: number) => Math.round((next() - 0.5) * size * 100) / 100;
    for (let index = 0; index < 3000; index += 1) {
      const size = index % 2 ? 10 : 10_000;
      const capitalResult = amount(size);
      const securitiesIncome = Math.abs(amount(size));
      const adjustments = index % 3 ? { fines: Math.abs(amount(size)), reserves: amount(size) } : {};
      const taxableIncome = amount(size);
      const specialTaxableIncome = capitalResult + securitiesIncome + amount(size);
      const amounts = {
        ...NO_AMOUNTS,
        ...adjustments,
        taxableIncome,
        specialTaxableIncome,
        capitalResult,
        securitiesIncome,
        taxRate: index % 5 ? 0.075 : 0.23,
        profitBeforeTax:
          taxableIncome +
          specialTaxableIncome -
          (adjustments.fines ?? 0) -
          (adjustments.reserves ?? 0),
      };
      const model = buildDocument(documentInput({ amounts, form6111: form6111Of(amounts) }));
      const about = JSON.stringify(amounts);
      for (const key of ['adds-up', 'loss-presentation']) {
        expect(check(model, key), about).toMatchObject({ status: 'PASS' });
      }
      const shown = shownOf(model);
      for (const basket of basketsOf(amounts)) {
        const whole = wholeBasket(basket);
        if (whole < 0) {
          expect(shown[ROW_OF[basket.basket]], about).toBe(whole);
        }
      }
      const bottom = model.table.rows.filter(({ kind }) => kind === 'basket' || kind === 'total');
      const gap =
        (shown['profit'] ?? 0) +
        (shown['addTotal'] ?? 0) -
        (shown['deductTotal'] ?? 0) -
        bottom.reduce((sum, row) => sum + row.figure!.shown, 0);
      const { status } = check(model, 'shown-sums');
      statuses.add(status);
      // a year whose exact amounts add up never fails on its rounding
      expect(status, about).toBe(gap === 0 ? 'PASS' : 'INFO');
    }
    expect(statuses).toContain('INFO');
  });
});

describe('the loss-presentation check', () => {
  const caption = 'הפסד לצורכי מס בשיעור מס של 7.5%';
  const loss = { key: 'incomeAtTaxRate', caption, income: -300, whole: -300 };
  const income = { key: 'incomeAtSpecialTaxRate', caption: 'הכנסה', income: 100, whole: 100 };
  const row = (key: string, kind: 'total' | 'basket', label: string, shown: number) => ({
    key,
    kind,
    label,
    figure: { exact: shown, shown, text: String(shown) },
  });
  const rows = [
    row('incomeAtTaxRate', 'basket', caption, -300),
    row('incomeAtSpecialTaxRate', 'basket', 'הכנסה', 100),
  ];

  it('passes each basket on its own row', () => {
    expect(lossPresentationProblems(rows, [loss, income])).toEqual([]);
  });

  it('names a total that nets a loss', () => {
    const total = row('taxableIncome', 'total', 'הפסד לצורכי מס', -200);
    expect(lossPresentationProblems([total, ...rows], [loss, income])).toEqual([
      'The total "הפסד לצורכי מס" of -200 nets a loss against another kind of income or loss.',
    ]);
  });

  it('names a basket with no row, another amount, or the other caption', () => {
    expect(lossPresentationProblems(rows.slice(1), [loss, income])).toEqual([
      `"${caption}" of -300.00 has no row of its own.`,
    ]);
    expect(
      lossPresentationProblems(
        [row('incomeAtTaxRate', 'basket', caption, -200), rows[1]!],
        [loss, income],
      ),
    ).toEqual([`"${caption}" is -300.00 in the tax report and -200 here.`]);
    expect(
      lossPresentationProblems(
        [row('incomeAtTaxRate', 'basket', 'הכנסה חייבת', -300), rows[1]!],
        [loss, income],
      ),
    ).toEqual([`The row of "${caption}", -300.00, is captioned "הכנסה חייבת".`]);
  });
});

describe('the form-1344 check', () => {
  const LOSS: YearAmounts = { ...NO_AMOUNTS, profitBeforeTax: -5000, taxableIncome: -5000 };
  const checkWith = (amounts: YearAmounts, form1344: ReturnType<typeof form1344Of> | null) =>
    check(buildDocument(documentInput({ amounts, form1344 })), 'form-1344');

  it('compares with the technology column under a technology regime', () => {
    expect(checkWith(LOSS, form1344Of(LOSS, undefined, true)).status).toBe('PASS');
    const typed = {
      'TECHNOLOGY_ENTERPRISE.OPENING': 0,
      'TECHNOLOGY_ENTERPRISE.CURRENT_YEAR': 4000,
    };
    expect(checkWith(LOSS, form1344Of(LOSS, typed, true))).toMatchObject({
      status: 'FAIL',
      message: 'A loss printed here differs from form 1344 of the year, or the form is not complete.',
      details: ['The loss of the year printed here is 5,000 and column 164 of form 1344 has 4,000.'],
    });
  });

  it('fails when losses of earlier years are carried with the loss of the year', () => {
    expect(checkWith(LOSS, form1344Of(LOSS, { 'BUSINESS.OPENING': 700 }))).toMatchObject({
      status: 'FAIL',
      details: [
        'Column 086 of form 1344 has 700 of losses of earlier years, which are not in the loss carried forward printed here (5,000).',
      ],
    });
  });

  const NOT_ENTERED =
    'Losses of earlier years (row 1) are not entered in column 086 of form 1344, so the loss carried forward printed here is of this year alone. Type them there, or 0 when there are none.';
  const BOOKS_KNOW =
    'The books carry a deferred tax asset from earlier loss years, but no losses of earlier years are entered on form 1344 (row 1). Type them there, or 0 when there are none.';

  it('fails a loss when nobody entered the losses of earlier years, until a 0 is typed', () => {
    expect(checkWith(LOSS, form1344Of(LOSS, {}))).toMatchObject({
      status: 'FAIL',
      details: [NOT_ENTERED],
    });
    expect(checkWith(LOSS, form1344Of(LOSS, {}, false, true))).toMatchObject({
      status: 'FAIL',
      details: [BOOKS_KNOW, NOT_ENTERED],
    });
    const typed = form1344Of(LOSS, { 'BUSINESS.OPENING': 0 }, false, true);
    expect(checkWith(LOSS, typed)).toMatchObject({ status: 'PASS', details: [] });
  });

  it('does not fail a profit year for the losses of earlier years nobody entered', () => {
    const amounts = { ...NO_AMOUNTS, profitBeforeTax: 1000, taxableIncome: 1000 };
    expect(checkWith(amounts, form1344Of(amounts, {})).status).toBe('PASS');
    expect(checkWith(amounts, form1344Of(amounts, {}, false, true))).toMatchObject({
      status: 'INFO',
      details: [BOOKS_KNOW],
    });
  });

  it('fails when row 4 offsets a part of the loss, or more than all of it', () => {
    const typed = (utilized: number) =>
      form1344Of(LOSS, { 'BUSINESS.OPENING': 0, 'BUSINESS.UTILIZED': utilized });
    expect(checkWith(LOSS, typed(1000)).details).toEqual([
      'The loss carried forward printed here is 5,000 and row 5 of column 086 of form 1344 is 4,000.',
    ]);
    expect(checkWith(LOSS, typed(6000))).toMatchObject({
      status: 'FAIL',
      details: [expect.stringContaining('Column 086 of form 1344 has an error')],
    });
  });

  it('fails on a loss at the regular rate, which has no column', () => {
    const amounts = {
      ...NO_AMOUNTS,
      profitBeforeTax: 600,
      taxableIncome: 1000,
      taxRate: 0.075,
      specialTaxableIncome: -400,
    };
    const model = buildDocument(documentInput({ amounts }));
    expect(printed(model).slice(-2)).toEqual([
      ['incomeAtSpecialTaxRate', 'basket', '(400)'],
      ['regularRateLossCarried', 'carried', '400'],
    ]);
    const message =
      'Form 1344 has no column for the loss of 400 taxed at the regular rate: ask the accountant where it goes.';
    expect(check(model, 'form-1344')).toMatchObject({ status: 'FAIL', details: [message] });
    // placed by a person in a column: that column is not reported as well
    const placed = form1344Of(amounts, { 'OTHER.OPENING': 0, 'OTHER.CURRENT_YEAR': 400 });
    expect(checkWith(amounts, placed).details).toEqual([message]);
  });

  it('fails on a loss typed on the form alone', () => {
    const amounts = { ...NO_AMOUNTS, profitBeforeTax: 1000, taxableIncome: 1000 };
    expect(checkWith(amounts, form1344Of(amounts, { 'CAPITAL.CURRENT_YEAR': 90 }))).toMatchObject({
      status: 'FAIL',
      details: ['Column 225 of form 1344 has a loss of the year of 90, which is not printed here.'],
    });
  });

  it('does not hold up a profitable year', () => {
    const amounts = { ...NO_AMOUNTS, profitBeforeTax: 1000, taxableIncome: 1000 };
    expect(checkWith(amounts, form1344Of(amounts, {})).status).toBe('PASS');
    expect(checkWith(amounts, null).status).toBe('INFO');
    expect(checkWith(amounts, form1344Of(amounts, { 'BUSINESS.OPENING': 700 }))).toMatchObject({
      status: 'INFO',
      details: [
        'Column 086 of form 1344 has 700 of losses of earlier years, which this document does not show.',
      ],
    });
  });

  it('fails a loss year whose form could not be computed', () => {
    expect(checkWith(LOSS, null)).toMatchObject({
      status: 'FAIL',
      details: [
        'Form 1344 could not be computed for the year, so the losses printed here were not compared with it.',
      ],
    });
  });
});

describe('line 500 of form 6111', () => {
  it('is compared with the baskets together', () => {
    const model = buildDocument(
      documentInput({ amounts: MIXED, form6111: { profit: -320_000, taxableIncome: -250_000 } }),
    );
    expect(check(model, 'form-6111')).toMatchObject({
      status: 'FAIL',
      details: [
        'The incomes and losses printed here come to -310,000.00 and line 500 of form 6111 is -250,000.00.',
      ],
    });
  });
});
