import { describe, expect, it } from 'vitest';
import {
  differsFromFinal,
  finalizeConflict,
  parseStoredModel,
  printedCurrentFigures,
  statementsId,
} from '../final-model.helper.js';
import { validateStatementsSettings } from '../settings.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import type { Figure, ModelRow, StatementsModel } from '../statements-model.helper.js';
import {
  ENTRIES,
  ENTRIES_2025,
  input,
  settings,
  sumsOf,
  YEAR,
  type Entry,
} from './statements-fixture.js';

/*
 * The prior year of the statements (`docs/financial-statements/spec.md`, "Prior year"), on the
 * books of `statements-fixture.ts`. The statements of 2024 are built and kept as a finalized copy
 * would be; the statements of 2025 then take their prior year from it.
 */

const clone = <T>(value: T): T => structuredClone(value);

/** The statements of 2024 as they were finalized. */
const finalOf2024 = (): StatementsModel =>
  buildStatements(input({ year: YEAR - 1, sums: sumsOf(ENTRIES, YEAR - 1) }));

const extra = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

/** Every row of the document that can carry a figure, in print order. */
const rowsOf = (model: StatementsModel): ModelRow[] => [
  ...model.balanceSheet.rows,
  ...model.profitAndLoss.rows,
  ...(model.retainedEarnings?.rows ?? []),
  ...model.notes.flatMap(note =>
    note.blocks.flatMap(block => (block.type === 'breakdown' ? [...block.rows, block.total] : [])),
  ),
];

const rowOf = (model: StatementsModel, key: string): ModelRow => {
  const row = rowsOf(model).find(candidate => candidate.key === key);
  if (!row) {
    throw new Error(`Row ${key} is not printed`);
  }
  return row;
};

const checkOf = (model: StatementsModel, key: string) =>
  model.checks.find(check => check.key === key)!;

const figure = (exact: number, shown: number, text: string): Figure => ({ exact, shown, text });

describe('the prior year from the finalized statements', () => {
  const final = finalOf2024();
  const model = buildStatements(input({ priorFinal: final }));

  it('prints, for every row, the figure the finalized statements printed for its key', () => {
    expect(model.hasComparatives).toBe(true);
    expect(model.priorSource).toBe('finalized');
    const printedThen = printedCurrentFigures(final);
    const rows = rowsOf(model).filter(row => row.kind !== 'heading');
    expect(rows.length).toBeGreaterThan(25);
    for (const row of rows) {
      // a row the copy of 2024 left out had nothing to show then: the dividend, for one
      expect(row.prior, row.key).toEqual(printedThen.get(row.key) ?? figure(0, 0, '-'));
    }
    expect(rows.filter(row => !printedThen.has(row.key)).map(row => row.key)).toEqual([
      'retainedEarningsMovement.dividend',
    ]);
    // supplier B was paid ahead in 2024, and the advance is what 2024 printed
    expect(rowOf(model, 'debtors.advances').prior).toEqual(figure(150, 150, '150'));
    expect(model.footnotes).toEqual([]);
  });

  it('passes the prior-year check', () => {
    expect(checkOf(model, 'prior-year')).toEqual({
      key: 'prior-year',
      status: 'PASS',
      message:
        'The prior-year figures are those the finalized statements of 2024 printed.',
      details: [],
    });
  });

  it('keeps the comparatives when the books of the prior year change, and names the rows', () => {
    // money moved between the bank and a customer in 2024, after 2024 was finalized
    const changed = buildStatements(
      input({
        priorFinal: final,
        sums: sumsOf([...ENTRIES, extra(2024, 'customer', 'bank', 50)]),
      }),
    );
    expect(rowsOf(changed).map(row => [row.key, row.prior])).toEqual(
      rowsOf(model).map(row => [row.key, row.prior]),
    );
    // the current year does move
    expect(rowOf(changed, 'cash').current?.text).toBe('3,400');
    expect(checkOf(changed, 'prior-year')).toEqual({
      key: 'prior-year',
      status: 'INFO',
      message:
        'The prior-year figures are those the finalized statements of 2024 printed, and the books of 2024 have changed since: the comparatives were not changed.',
      details: [
        '"מזומנים": the finalized statements of 2024 printed 1,150.00, and the books of 2024 now give 1,100.00.',
        '"לקוחות": the finalized statements of 2024 printed 2,000.40, and the books of 2024 now give 2,050.40.',
      ],
    });
  });

  it('leaves a year that does not open at the printed closing retained earnings to its own check', () => {
    const changed = buildStatements(
      input({
        priorFinal: final,
        sums: sumsOf([...ENTRIES, extra(2024, 'customer', 'revenue', 100)]),
      }),
    );
    expect(checkOf(changed, 'opening-retained-earnings')).toMatchObject({
      status: 'FAIL',
      message:
        'The retained earnings open 2025 at 1,200.10 and closed 2024 at 1,100.10, a difference of 100.00; the closing balance is the one the finalized statements of 2024 printed.',
    });
    // here the rows whose books moved are listed, as information
    const check = checkOf(changed, 'prior-year');
    expect(check.status).toBe('INFO');
    expect(check.details).toContain(
      '"הכנסות": the finalized statements of 2024 printed 2,000.40, and the books of 2024 now give 2,100.40.',
    );
    // the opening balance of the current year is the books' own
    expect(rowOf(changed, 'retainedEarningsMovement.opening').current?.text).toBe('1,200');
    expect(rowOf(changed, 'retainedEarningsMovement.opening').prior?.text).toBe('300');
  });

  it('computes from the books a row the finalized statements do not have, and fails for it', () => {
    const without = clone(final);
    without.balanceSheet.rows = without.balanceSheet.rows.filter(row => row.key !== 'customers');
    const fallen = buildStatements(input({ priorFinal: without }));
    expect(fallen.priorSource).toBe('finalized');
    expect(rowOf(fallen, 'customers').prior).toEqual(figure(2000.4, 2000, '2,000'));
    expect(checkOf(fallen, 'prior-year')).toMatchObject({
      status: 'FAIL',
      details: [
        '"לקוחות" prints a prior-year figure of 2,000.40 computed from the books, because the finalized statements of 2024 have no row with the key "customers".',
      ],
    });
  });

  it('fails for a row the finalized statements printed and this year no longer has', () => {
    const withLoan = clone(final);
    // a row of 2024 whose key the settings of 2025 do not have: deleted, or given another key
    withLoan.balanceSheet.rows.push({
      key: 'shareholderLoan',
      kind: 'item',
      label: 'הלוואת בעלים',
      noteNumber: null,
      current: figure(700.25, 700, '700'),
      prior: null,
      footnote: null,
    });
    // one that printed nothing is not missed
    withLoan.balanceSheet.rows.push({
      key: 'emptyThen',
      kind: 'item',
      label: 'ריק',
      noteNumber: null,
      current: figure(0, 0, '-'),
      prior: null,
      footnote: null,
    });
    const check = checkOf(buildStatements(input({ priorFinal: withLoan })), 'prior-year');
    expect(check.status).toBe('FAIL');
    expect(check.details).toEqual([
      'The finalized statements of 2024 printed 700.25 for "הלוואת בעלים", and the statements of 2025 have no row with its key "shareholderLoan".',
    ]);
  });

  it('fails when a sum of the finalized statements is not the sum of its rows', () => {
    const tampered = clone(final);
    tampered.balanceSheet.rows.find(row => row.key === 'currentAssets')!.current = figure(
      3800,
      3800,
      '3,800',
    );
    const shown = buildStatements(input({ priorFinal: tampered }));
    expect(checkOf(shown, 'prior-year')).toMatchObject({
      status: 'FAIL',
      details: [
        '"סה"כ נכסים שוטפים" in 2024: the printed figure of 3,800 is not the sum of its printed rows, 3,300; they differ by 500, which is more than rounding explains.',
        '"סה"כ נכסים" in 2024: the printed figure of 3,300 is not the sum of its printed rows, 3,800; they differ by 500, which is more than rounding explains.',
        '"סה"כ נכסים שוטפים": the finalized statements of 2024 printed 3,800.00, and the books of 2024 now give 3,300.40.',
      ],
    });
    expect(
      checkOf(shown, 'shown-sums').details.filter(detail => detail.includes('in 2024')),
    ).toEqual([]);
  });

  it('fails when the movement of the finalized statements does not end at their balance sheet', () => {
    const tampered = clone(final);
    tampered.balanceSheet.rows.find(row => row.key === 'retained')!.current = figure(
      1101.1,
      1101,
      '1,101',
    );
    const check = checkOf(buildStatements(input({ priorFinal: tampered })), 'prior-year');
    expect(check.status).toBe('FAIL');
    expect(check.details).toEqual([
      'The retained earnings movement prints a closing balance of 1,100.10 for 2024, and the balance sheet prints 1,101.10.',
      '"יתרת עודפים": the finalized statements of 2024 printed 1,101.10, and the books of 2024 now give 1,100.10.',
    ]);
  });

  it('prints the prior column when the books of the prior year are empty', () => {
    const alone = buildStatements(input({ priorFinal: final, sums: sumsOf(ENTRIES_2025) }));
    expect(alone.hasComparatives).toBe(true);
    expect(alone.priorSource).toBe('finalized');
    expect(rowOf(alone, 'cash').prior?.text).toBe('1,150');
    expect(rowOf(alone, 'netProfit').prior?.text).toBe('800');
    // without them, there would be no prior year at all
    const none = buildStatements(input({ sums: sumsOf(ENTRIES_2025) }));
    expect(none.priorSource).toBe('none');
    expect(checkOf(none, 'prior-year')).toEqual({
      key: 'prior-year',
      status: 'PASS',
      message:
        'There is no prior year to compare with: the books have no figures up to the end of 2024.',
      details: [],
    });
  });

  it('prints a row that has a figure in the finalized statements only', () => {
    const withAsset = clone(final);
    withAsset.balanceSheet.rows.push({
      key: 'fixedAssets',
      kind: 'item',
      label: 'רכוש קבוע',
      noteNumber: null,
      current: figure(500, 500, '500'),
      prior: null,
      footnote: null,
    });
    const shown = buildStatements(input({ priorFinal: withAsset }));
    const row = rowOf(shown, 'fixedAssets');
    expect([row.label, row.current?.text, row.prior?.text]).toEqual(['רכוש קבוע', '-', '500']);
    // and with it its heading, its subtotal and its note
    expect(shown.balanceSheet.rows.map(each => each.key)).toEqual(
      expect.arrayContaining(['fixedAssetsHeading', 'nonCurrentAssets']),
    );
    expect(shown.notes.map(note => note.key)).toContain('fixedAssets');
    expect(model.balanceSheet.rows.map(each => each.key)).not.toContain('fixedAssets');
  });

  it('checks the printed sums on the prior figures that print', () => {
    const tampered = clone(final);
    tampered.balanceSheet.rows.find(row => row.key === 'currentAssets')!.current = figure(
      3301,
      3301,
      '3,301',
    );
    const shown = buildStatements(input({ priorFinal: tampered }));
    expect(checkOf(shown, 'shown-sums').details).toEqual(
      expect.arrayContaining([
        '"סה"כ נכסים שוטפים" in 2024: the printed rows add up to 3,300 and the printed figure is 3,301, a difference of 1.',
        '"סה"כ נכסים" in 2024: the printed rows add up to 3,301 and the printed figure is 3,300, a difference of 1.',
      ]),
    );
    // the books of 2024 add up, and are not what prints
    expect(
      checkOf(model, 'shown-sums').details.filter(detail => detail.includes('סה"כ נכסים')),
    ).toEqual([]);
  });

  it('names a row by the current year, whatever the prior year printed', () => {
    const loss = clone(final);
    loss.profitAndLoss.rows.find(row => row.key === 'netProfit')!.current = figure(-5, -5, '(5)');
    const shown = buildStatements(input({ priorFinal: loss }));
    const row = rowOf(shown, 'netProfit');
    expect([row.label, row.current?.text, row.prior?.text]).toEqual(['רווח לתקופה', '1,351', '(5)']);
  });

  it('is not used when the settings turn the comparatives off, and the opening is still checked', () => {
    const off = settings();
    off.comparatives = 'none';
    const hidden = buildStatements(input({ settings: off, priorFinal: final }));
    expect(hidden.hasComparatives).toBe(false);
    expect(hidden.priorSource).toBe('none');
    expect(rowsOf(hidden).every(row => row.prior === null)).toBe(true);
    expect(checkOf(hidden, 'prior-year').status).toBe('PASS');

    const moved = buildStatements(
      input({
        settings: off,
        priorFinal: final,
        sums: sumsOf([...ENTRIES, extra(2024, 'customer', 'revenue', 100)]),
      }),
    );
    expect(checkOf(moved, 'opening-retained-earnings')).toMatchObject({
      status: 'FAIL',
      message:
        'The retained earnings open 2025 at 1,200.10 and closed 2024 at 1,100.10, a difference of 100.00; the closing balance is the one the finalized statements of 2024 printed.',
    });
  });

  it('ignores a finalized copy of another year', () => {
    const other = buildStatements(input({ priorFinal: { ...final, year: 2022 } }));
    expect(other.priorSource).toBe('books');
  });
});

describe('the prior year from the books', () => {
  it('fails the check until the prior year is finalized', () => {
    const model = buildStatements(input());
    expect(model.priorSource).toBe('books');
    expect(checkOf(model, 'prior-year')).toEqual({
      key: 'prior-year',
      status: 'FAIL',
      message:
        'The books of 2024 have figures and its financial statements are not finalized: finalize 2024 first, or accept prior-year figures computed from the books.',
      details: [],
    });
  });

  it('fails as well when the comparatives are off: the year still opens from those books', () => {
    const off = settings();
    off.comparatives = 'none';
    expect(checkOf(buildStatements(input({ settings: off })), 'prior-year').status).toBe('FAIL');
  });
});

describe('prior-year overrides', () => {
  const overridden = () => {
    const changed = settings();
    changed.priorOverrides = {
      // not in print order: the markers follow the document, not the settings
      'creditors.employees': { amount: 320, remark: 'כולל הפרשה לחופשה' },
      netProfit: { amount: -12.5, remark: 'הוצג מחדש' },
      customers: { amount: 1234.5, remark: 'סווג מחדש' },
      // a row that does not print takes no footnote
      fixedAssets: { amount: 0, remark: 'אין' },
    };
    return changed;
  };
  const final = finalOf2024();
  const model = buildStatements(input({ settings: overridden(), priorFinal: final }));

  it('prints the override over the finalized figure, positive on the row own side', () => {
    expect(rowOf(model, 'customers').prior).toEqual(figure(1234.5, 1235, '1,235'));
    expect(rowOf(model, 'netProfit').prior).toEqual(figure(-12.5, -13, '(13)'));
    expect(rowOf(model, 'creditors.employees').prior).toEqual(figure(320, 320, '320'));
    // the rows around them keep what was printed
    expect(rowOf(model, 'cash').prior?.text).toBe('1,150');
    expect(rowOf(model, 'creditors').prior?.text).toBe('400');
  });

  it('marks each overridden row with a footnote, numbered in print order', () => {
    expect(model.footnotes).toEqual([
      { marker: '1', text: 'סווג מחדש' },
      { marker: '2', text: 'הוצג מחדש' },
      { marker: '3', text: 'כולל הפרשה לחופשה' },
    ]);
    expect(
      rowsOf(model)
        .filter(row => row.footnote !== null)
        .map(row => [row.key, row.footnote]),
    ).toEqual([
      ['customers', '1'],
      ['netProfit', '2'],
      ['creditors.employees', '3'],
    ]);
    expect(model.balanceSheet.rows.map(row => row.key)).not.toContain('fixedAssets');
  });

  it('lists an override in the prior-year check, as information, when the column still adds up', () => {
    const changed = settings();
    // 2,000.40 was printed; a shekel more is within what rounding explains
    changed.priorOverrides = { customers: { amount: 2001.4, remark: 'עוגל' } };
    const shown = buildStatements(input({ settings: changed, priorFinal: final }));
    expect(checkOf(shown, 'prior-year')).toMatchObject({
      status: 'INFO',
      details: [
        '"לקוחות" prints a prior-year figure of 2,001.40 that the settings override, with the remark "עוגל".',
      ],
    });
    expect(checkOf(shown, 'shown-sums').details).toContain(
      '"סה"כ נכסים שוטפים" in 2024: the printed rows add up to 3,301 and the printed figure is 3,300, a difference of 1.',
    );
  });

  it('fails where the overridden figures contradict the rest of the prior column', () => {
    expect(checkOf(model, 'prior-year')).toEqual({
      key: 'prior-year',
      status: 'FAIL',
      message:
        'The prior-year figures do not agree with the finalized statements of 2024, or with each other.',
      details: [
        '"סה"כ נכסים שוטפים" in 2024: the printed figure of 3,300 is not the sum of its printed rows, 2,535; they differ by 765, which is more than rounding explains.',
        '"רווח לתקופה" in 2024: the printed figure of -13 is not the sum of its printed rows, 800; they differ by 813, which is more than rounding explains.',
        '"זכאים: זכאים" in 2024: the printed figure of 400 is not the sum of its printed rows, 420; they differ by 20, which is more than rounding explains.',
        'In 2024 the debit side items of the balance sheet print 2,535 and the credit side items 3,300, which differ by 765, more than rounding explains.',
        'The retained earnings movement prints a result of 800.10 for 2024, and the profit and loss statement prints -12.50.',
        '"לקוחות" prints a prior-year figure of 1,234.50 that the settings override, with the remark "סווג מחדש".',
        '"רווח לתקופה" prints a prior-year figure of -12.50 that the settings override, with the remark "הוצג מחדש".',
        '"עובדים" prints a prior-year figure of 320.00 that the settings override, with the remark "כולל הפרשה לחופשה".',
      ],
    });
  });

  it('does not put down to rounding a gap that rounding cannot explain', () => {
    const details = checkOf(model, 'shown-sums').details.filter(detail => detail.includes('2024'));
    expect(details).toEqual([]);
    // and the year itself adds up
    expect(checkOf(model, 'shown-sums').details.filter(detail => detail.includes('2025'))).toEqual(
      [],
    );
  });

  it('fails as well when overrides contradict a prior column computed from the books', () => {
    const changed = settings();
    changed.priorOverrides = { customers: { amount: 1234.5, remark: 'סווג מחדש' } };
    const check = checkOf(buildStatements(input({ settings: changed })), 'prior-year');
    expect(check.status).toBe('FAIL');
    expect(check.details).toEqual([
      '"סה"כ נכסים שוטפים" in 2024: the printed figure of 3,300 is not the sum of its printed rows, 2,535; they differ by 765, which is more than rounding explains.',
      'In 2024 the debit side items of the balance sheet print 2,535 and the credit side items 3,300, which differ by 765, more than rounding explains.',
      '"לקוחות" prints a prior-year figure of 1,234.50 that the settings override, with the remark "סווג מחדש".',
    ]);
  });

  it('overrides a row of the retained earnings movement, which the settings accept', () => {
    const changed = settings();
    changed.priorOverrides = {
      'retainedEarningsMovement.opening': { amount: 250, remark: 'כפי שנחתם' },
    };
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const shown = buildStatements(input({ settings: changed, priorFinal: final }));
    const opening = rowOf(shown, 'retainedEarningsMovement.opening');
    expect([opening.current?.text, opening.prior?.text, opening.footnote]).toEqual([
      '1,100',
      '250',
      '1',
    ]);
    expect(shown.footnotes).toEqual([{ marker: '1', text: 'כפי שנחתם' }]);
  });

  it('overrides a figure computed from the books as well, and zero prints as a dash', () => {
    const changed = settings();
    changed.priorOverrides = { customers: { amount: 0, remark: 'נגבה' } };
    const fromBooks = buildStatements(input({ settings: changed }));
    expect(fromBooks.priorSource).toBe('books');
    const row = rowOf(fromBooks, 'customers');
    expect([row.current?.text, row.prior?.text, row.footnote]).toEqual(['1,001', '-', '1']);
    expect(fromBooks.footnotes).toEqual([{ marker: '1', text: 'נגבה' }]);
    expect(rowOf(fromBooks, 'cash').prior?.text).toBe('1,150');
  });

  it('gives the total of a breakdown the footnote of its item', () => {
    const changed = settings();
    changed.priorOverrides = { creditors: { amount: 450, remark: 'תוקן' } };
    const shown = buildStatements(input({ settings: changed, priorFinal: final }));
    expect(shown.footnotes).toEqual([{ marker: '1', text: 'תוקן' }]);
    expect(
      rowsOf(shown)
        .filter(row => row.key === 'creditors')
        .map(row => [row.kind, row.prior?.text, row.footnote]),
    ).toEqual([
      ['item', '450', '1'],
      ['total', '450', '1'],
    ]);
  });
});

describe('differsFromFinal', () => {
  const final = buildStatements(input());

  it('is false for the same document, whatever its checks and exact amounts are', () => {
    expect(differsFromFinal(buildStatements(input()), final)).toBe(false);
    const live = clone(final);
    live.checks = [];
    live.priorSource = 'finalized';
    // 1,000.49 still prints as 1,000
    live.balanceSheet.rows.find(row => row.key === 'capital')!.current!.exact = 1000.49;
    expect(differsFromFinal(live, final)).toBe(false);
  });

  it('is false for a copy that was finalized when each figure was rounded on its own', () => {
    // 100.40 and 200.40 under 300.80: the copy printed 100 and 200 under 301, and the same books
    // now print 100 and 201
    const sums = sumsOf([
      { year: 2025, debit: 'bank', credit: 'supplierA', amount: 100.4 },
      { year: 2025, debit: 'bank', credit: 'capital', amount: 200.4 },
    ]);
    const live = buildStatements(input({ sums }));
    const old = clone(live);
    let reprinted = 0;
    const eachOnItsOwn = (figure: Figure | null): void => {
      const shown = Math.sign(figure?.exact ?? 0) * Math.round(Math.abs(figure?.exact ?? 0));
      if (figure && figure.shown !== shown) {
        figure.shown = shown;
        figure.text = shown.toLocaleString('en-US');
        reprinted++;
      }
    };
    for (const row of [
      ...old.balanceSheet.rows,
      ...old.profitAndLoss.rows,
      ...(old.retainedEarnings?.rows ?? []),
      ...old.notes.flatMap(note =>
        note.blocks.flatMap(noteBlock =>
          noteBlock.type === 'breakdown' ? [...noteBlock.rows, noteBlock.total] : [],
        ),
      ),
    ]) {
      eachOnItsOwn(row.current);
      eachOnItsOwn(row.prior);
    }
    expect(reprinted).toBeGreaterThan(0);
    expect(differsFromFinal(live, old)).toBe(false);
    // a real change of the same size is still one: the books moved by 0.20
    const moved = buildStatements(
      input({
        sums: sumsOf([
          { year: 2025, debit: 'bank', credit: 'supplierA', amount: 100.4 },
          { year: 2025, debit: 'bank', credit: 'capital', amount: 200.6 },
        ]),
      }),
    );
    expect(differsFromFinal(moved, old)).toBe(true);
  });

  it('is true when a figure prints differently', () => {
    const live = buildStatements(
      input({ sums: sumsOf([...ENTRIES, extra(2025, 'bank', 'customer', 1)]) }),
    );
    expect(differsFromFinal(live, final)).toBe(true);
  });

  it.each<[string, (settingsToChange: ReturnType<typeof settings>) => void]>([
    ['a label', changed => (changed.statements.balanceSheet[1]!.label = 'מזומנים בבנק')],
    ['a note', changed => (changed.notes[0]!.blocks = [{ type: 'text', body: 'טקסט אחר' }])],
    ['the auditor report', changed => (changed.auditorReport.signerName = 'Other & Co')],
    ['the approval', changed => (changed.approval.date = '2026-04-01')],
    ['a footnote', changed => (changed.priorOverrides = { cash: { amount: 1150, remark: 'x' } })],
    ['the contents', changed => (changed.auditorReport.body = '')],
  ])('is true when %s changes', (_what, change) => {
    const changed = settings();
    change(changed);
    const live = buildStatements(input({ settings: changed }));
    expect(differsFromFinal(live, final)).toBe(true);
  });

  it('is true when a row is added', () => {
    const changed = settings();
    const fixedAssets = changed.statements.balanceSheet.find(row => row.key === 'fixedAssets')!;
    Object.assign(fixedAssets, { alwaysShow: true });
    expect(differsFromFinal(buildStatements(input({ settings: changed })), final)).toBe(true);
  });
});

describe('the draft and the final copy of a year', () => {
  it('have ids of their own', () => {
    expect(statementsId('owner', 2025, 'DRAFT')).toBe('owner:2025');
    expect(statementsId('owner', 2025, 'FINAL')).toBe('owner:2025:final');
  });

  it('are not stored over a row that changed since it was read', () => {
    const at = (time: string) => new Date(time);
    const read = { settings: { version: 1, notes: [] }, finalized_at: at('2026-04-01T10:00:00Z') };
    expect(finalizeConflict(read, structuredClone(read))).toBeNull();
    expect(
      finalizeConflict(
        { ...read, finalized_at: null },
        { settings: { notes: [], version: 1 }, finalized_at: null },
      ),
    ).toBeNull();
    expect(finalizeConflict(read, { ...read, settings: { version: 1, notes: ['x'] } })).toBe(
      'settings',
    );
    // another request finalized the year in between: this computation is the older one
    expect(finalizeConflict(read, { ...read, finalized_at: at('2026-04-01T10:00:05Z') })).toBe(
      'finalized',
    );
    expect(finalizeConflict({ ...read, finalized_at: null }, read)).toBe('finalized');
  });
});

describe('the stored copy', () => {
  const changed = settings();
  changed.priorOverrides = { customers: { amount: 1234.5, remark: 'סווג מחדש' } };
  const model = buildStatements(input({ settings: changed, priorFinal: finalOf2024() }));
  const stored = () => JSON.parse(JSON.stringify(model)) as Record<string, unknown>;

  it('reads back as the document that was stored', () => {
    expect(parseStoredModel(stored())).toEqual(model);
    // and the statements of a year with no template, whose rows have no figures
    const bare = buildStatements(
      input({ templates: { balanceSheet: null, profitAndLoss: null }, settings: settings() }),
    );
    expect(parseStoredModel(JSON.parse(JSON.stringify(bare)))).toEqual(bare);
  });

  it('reads a copy with properties this version does not know', () => {
    const later = stored();
    later['cashFlow'] = { rows: [] };
    (later['company'] as Record<string, unknown>)['address'] = '1 Example St';
    expect(parseStoredModel(later)).toEqual(model);
  });

  it('fills in what an earlier copy did not have yet', () => {
    const earlier = stored();
    delete earlier['footnotes'];
    delete earlier['checks'];
    for (const row of (earlier['balanceSheet'] as { rows: Record<string, unknown>[] }).rows) {
      delete row['footnote'];
    }
    const read = parseStoredModel(earlier)!;
    expect(read.footnotes).toEqual([]);
    expect(read.checks).toEqual([]);
    expect(read.balanceSheet.rows.every(row => row.footnote === null)).toBe(true);
    expect(read.profitAndLoss).toEqual(model.profitAndLoss);
  });

  it('refuses what is not a document of version 1', () => {
    expect(parseStoredModel({ ...stored(), version: 2 })).toBeNull();
    expect(parseStoredModel({ ...stored(), balanceSheet: { rows: [{ key: 'cash' }] } })).toBeNull();
    expect(parseStoredModel(null)).toBeNull();
    expect(parseStoredModel('{}')).toBeNull();
  });
});
