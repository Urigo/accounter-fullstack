import { describe, expect, it } from 'vitest';
import type { Declarations } from '@accounter/opcn1214-generator';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import type { Report1214ProfileProto } from '../../types.js';
import type { Form1344Result } from '../../../report-1344/domain/form-1344.js';
import {
  applyBookDeclarationDefaults,
  bookDeclarationDefaults,
  NO_BOOK_ANSWERS,
  report1214BookAnswers,
  REPORT_1214_BOOK_DECLARATION_RULES,
} from '../report-1214-book-declarations.helper.js';

/* Declarations 862 and 848 from the books. Made-up entities and amounts. */

const YEAR = 2025;
const DIVIDENDS = 'tc-dividends';
const DEFERRED_ASSET = 'tc-deferred-tax-asset';
const OTHER = 'other';

type Books = NonNullable<Parameters<typeof report1214BookAnswers>[0]['tax']>;
type LedgerRecord = AnnualTaxData['ledgerRecords'][number];

/** A record of `amount` that debits one entity and credits another. */
const record = (debit: string, credit: string, amount: number): LedgerRecord =>
  ({
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    credit_entity2: null,
    credit_local_amount2: null,
  }) as LedgerRecord;

const books = (byYear: Record<number, LedgerRecord[]>, taxableLoss = 0): Books => ({
  year: YEAR,
  ledgerByYear: new Map(Object.entries(byYear).map(([year, records]) => [Number(year), records])),
  taxAmounts: { taxableLoss },
});
/** The year has books, and nothing in them is about dividends or losses. */
const ordinary = record(OTHER, 'bank', 100);

const answersOf = (
  tax: Books | null,
  {
    dividend = DIVIDENDS,
    asset = DEFERRED_ASSET,
    line480,
  }: { dividend?: string | null; asset?: string | null; line480?: number } = {},
) =>
  report1214BookAnswers({
    tax,
    adminContext: {
      dividends: { dividendTaxCategoryId: dividend },
      authorities: { deferredTaxAssetTaxCategoryId: asset },
    },
    form6111Overrides: line480 === undefined ? {} : { '480': line480 },
  });

function apply(
  stored: Report1214ProfileProto['declarations'],
  answers: ReturnType<typeof answersOf>,
) {
  const declarations: Partial<Declarations> = { ...stored };
  const issues = applyBookDeclarationDefaults(declarations, stored, answers, YEAR);
  return { declarations, issues: issues.map(({ ruleId, severity, path }) => [ruleId, severity, path]) };
}

const { fromBooks, conflict } = REPORT_1214_BOOK_DECLARATION_RULES;

describe('862, dividend distributed', () => {
  const answer = (...args: Parameters<typeof answersOf>) => answersOf(...args).dividendsDistributed;

  it('is the net debit of the dividend category in the year', () => {
    const year = [record(DIVIDENDS, 'holder', 5000.4), record('holder', DIVIDENDS, 1000)];
    expect(answer(books({ [YEAR]: year }))).toBe(4000);
  });

  it('is 0 when the year has books without a dividend, or one that was reversed', () => {
    expect(answer(books({ [YEAR]: [ordinary] }))).toBe(0);
    expect(
      answer(
        books({ [YEAR]: [record(DIVIDENDS, 'holder', 700), record('holder', DIVIDENDS, 700)] }),
      ),
    ).toBe(0);
  });

  it('does not count a dividend of another year', () => {
    expect(
      answer(books({ [YEAR - 1]: [record(DIVIDENDS, 'holder', 700)], [YEAR]: [ordinary] })),
    ).toBe(0);
  });

  it('is unknown without books, records of the year or a dividend category', () => {
    expect(answer(null)).toBeNull();
    expect(answer(books({ [YEAR - 1]: [ordinary] }))).toBeNull();
    expect(answer(books({ [YEAR]: [ordinary] }), { dividend: null })).toBeNull();
  });
});

describe('848, form 1344 for carried losses', () => {
  const answer = (...args: Parameters<typeof answersOf>) => answersOf(...args).carriedLoss;
  const assetBooked = record(DEFERRED_ASSET, 'tc-deferred-expenses', 2300);

  it('reads the deferred tax asset before the year', () => {
    expect(answer(books({ [YEAR - 2]: [assetBooked], [YEAR]: [ordinary] }))).toEqual({
      source: 'OPENING_DEFERRED_TAX_ASSET',
      amount: 2300,
    });
    // used up in the year itself: the loss was still carried into it
    expect(
      answer(
        books({
          [YEAR - 1]: [assetBooked],
          [YEAR]: [record('tc-deferred-expenses', DEFERRED_ASSET, 2300)],
        }),
      ),
    ).toEqual({ source: 'OPENING_DEFERRED_TAX_ASSET', amount: 2300 });
  });

  it('is none once an earlier year used the asset up', () => {
    expect(
      answer(
        books({
          [YEAR - 2]: [assetBooked],
          [YEAR - 1]: [record('tc-deferred-expenses', DEFERRED_ASSET, 2300)],
          [YEAR]: [ordinary],
        }),
      ),
    ).toBe('NONE');
  });

  it('reads line 480 of form 6111, also without books or an asset category', () => {
    const expected = { source: 'FORM_6111_LINE_480', amount: 1200 };
    expect(answer(books({ [YEAR]: [ordinary] }), { line480: 1200 })).toEqual(expected);
    expect(answer(null, { asset: null, line480: 1200 })).toEqual(expected);
    expect(answer(books({ [YEAR]: [ordinary] }), { line480: 0 })).toBe('NONE');
  });

  it('reads the loss of the year, also without an asset category', () => {
    const expected = { source: 'LOSS_OF_THE_YEAR', amount: 900 };
    expect(answer(books({ [YEAR]: [ordinary] }, 900.2))).toEqual(expected);
    expect(answer(books({ [YEAR]: [ordinary] }, 900.2), { asset: null })).toEqual(expected);
    expect(answer(books({ [YEAR]: [ordinary] }, 0.3))).toBe('NONE');
  });

  it('is unknown, not no, without books of the year or an asset category', () => {
    expect(answer(null)).toBeNull();
    expect(answer(books({}))).toBeNull();
    expect(answer(books({ [YEAR]: [ordinary] }), { asset: null })).toBeNull();
  });
});

describe('848 and what form 1344 says', () => {
  const withForm = (total: number | null, tax: Books | null, stored: Partial<Declarations> = {}) => {
    const answers = report1214BookAnswers({
      tax,
      adminContext: null,
      form6111Overrides: {},
      form1344: { required: (total ?? 0) > 0, columns: [{ total }] } as unknown as Form1344Result,
    });
    const declarations: Partial<Declarations> = { ...stored };
    const issues = applyBookDeclarationDefaults(declarations, stored, answers, YEAR);
    return { attached: declarations.form1344Attached, messages: issues.map(i => i.message) };
  };
  const profit = books({ [YEAR]: [ordinary] });

  it('is yes when losses are typed on the form that the books do not show', () => {
    expect(withForm(500, profit)).toEqual({
      attached: true,
      messages: [expect.stringContaining('form 1344 of 2025 has losses of 500')],
    });
    expect(withForm(500, profit, { form1344Attached: false })).toEqual({
      attached: false,
      messages: [expect.stringContaining('but form 1344 of 2025 has losses')],
    });
  });

  it('is left to the books when the form has no loss', () => {
    expect(withForm(null, profit)).toEqual({ attached: undefined, messages: [] });
    // the loss of the year, rounded as on form 1344
    expect(withForm(900, books({ [YEAR]: [ordinary] }, 900.5)).messages).toEqual([
      expect.stringContaining('shows a loss of 900 to carry'),
    ]);
  });
});

describe('a business without an admin context', () => {
  it('has no answers', () => {
    const answers = report1214BookAnswers({
      tax: books({ [YEAR]: [ordinary] }),
      adminContext: null,
      form6111Overrides: {},
    });
    expect(answers).toEqual(NO_BOOK_ANSWERS);
    expect(bookDeclarationDefaults(answers)).toEqual({
      dividendDistributed: null,
      form1344Attached: null,
    });
  });
});

describe.each([
  {
    key: 'dividendDistributed',
    yes: answersOf(books({ [YEAR]: [record(DIVIDENDS, 'holder', 500)] })),
  },
  {
    key: 'form1344Attached',
    yes: answersOf(books({ [YEAR]: [ordinary] }, 900)),
  },
] as const)('applying the answer of $key', ({ key, yes }) => {
  const no = answersOf(books({ [YEAR]: [ordinary] }));
  const path = `declarations.${key}`;

  it('marks an unset one when the books say yes, with a note', () => {
    expect(bookDeclarationDefaults(yes)[key]).toBe(true);
    // the profile is JSONB: a stored null is unset too
    for (const stored of [{}, { [key]: null } as unknown as Partial<Declarations>]) {
      const result = apply(stored, yes);
      expect(result.declarations[key]).toBe(true);
      expect(result.issues).toEqual([[fromBooks, 'info', path]]);
    }
  });

  it('leaves an unset one unmarked when the books say no', () => {
    expect(bookDeclarationDefaults(no)[key]).toBe(false);
    expect(apply({}, no)).toEqual({ declarations: {}, issues: [] });
  });

  it('keeps a stored no against the books, with a warning', () => {
    const stored = { [key]: false };
    expect(apply(stored, yes)).toEqual({
      declarations: stored,
      issues: [[conflict, 'warning', path]],
    });
    expect(apply(stored, no)).toEqual({ declarations: stored, issues: [] });
  });

  it('keeps a stored yes against the books, with a warning', () => {
    const stored = { [key]: true };
    expect(apply(stored, no)).toEqual({
      declarations: stored,
      issues: [[conflict, 'warning', path]],
    });
    expect(apply(stored, yes)).toEqual({ declarations: stored, issues: [] });
  });

  it('says nothing when the books cannot tell', () => {
    for (const stored of [{}, { [key]: true }, { [key]: false }]) {
      expect(apply(stored, NO_BOOK_ANSWERS)).toEqual({ declarations: stored, issues: [] });
    }
  });
});

describe('the messages', () => {
  it('name the sign of the loss and its amount', () => {
    const message = (answers: ReturnType<typeof answersOf>) =>
      applyBookDeclarationDefaults({}, {}, answers, YEAR).map(issue => issue.message);
    expect(message(answersOf(books({ [YEAR]: [ordinary] }, 900)))).toEqual([
      'Form 1344 attached (848) is set to yes from the books: the tax report of 2025 shows a loss of 900 to carry forward. Answer it in the 1214 profile to override',
    ]);
    expect(message(answersOf(null, { line480: 1200 }))).toEqual([
      'Form 1344 attached (848) is set to yes from form 6111 of 2025, which reports losses of 1200 from earlier years on line 480. Answer it in the 1214 profile to override',
    ]);
  });
});
