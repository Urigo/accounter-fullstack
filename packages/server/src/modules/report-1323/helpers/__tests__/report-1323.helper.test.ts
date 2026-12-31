import { describe, expect, it } from 'vitest';
import { differsFromFinal, parseStoredReport1323 } from '../final-model.helper.js';
import type { TaxComputation } from '../foreign-tax-credit.helper.js';
import type { Report1323Input } from '../report-1323-input.helper.js';
import {
  applyReport1323Change,
  buildReport1323,
  type Report1323Cells,
  type TaxComputationRead,
} from '../report-1323.helper.js';
import { booksOf, inputOf, typedCells } from './fixtures.js';

const DIVIDENDS = 'dividends-withholding';
const INTEREST = 'interest-withholding';

/** Made-up books: a dividend of 1,000 with foreign tax of 150 */
const books = booksOf({
  dividends: { gross: new Map([['US', 1000]]), foreignTax: new Map([['US', 150]]) },
});

const computationOf = (
  dividend: { income?: number; foreignTax?: number; credited?: number } = {},
  capitalLossOffset = 0,
  creditsAllWithheldTax = false,
): TaxComputation => ({
  creditsAllWithheldTax,
  securitiesIncomeForeignTax: [
    {
      kind: 'DIVIDEND',
      income: dividend.income ?? 1000,
      foreignTax: dividend.foreignTax ?? 150,
      withholdingTaxCategoryId: DIVIDENDS,
      credited: dividend.credited ?? 150,
    },
    { kind: 'INTEREST', income: 0, foreignTax: 0, withholdingTaxCategoryId: INTEREST, credited: 0 },
  ],
  capitalLossOffset,
});

const build = (
  params: {
    input?: Partial<Report1323Input>;
    cells?: Report1323Cells;
    taxComputation?: TaxComputationRead;
  } = {},
) =>
  buildReport1323({
    ownerId: 'owner',
    year: 2025,
    company: { name: 'Form Example Ltd', taxFileNumber: null },
    taxRate: 23,
    cells: params.cells ?? typedCells({ 'answer:refundDeclared': 'false' }),
    input: inputOf({ books, ...params.input }),
    taxComputation: params.taxComputation ?? computationOf(),
  });
const checkOf = (report: ReturnType<typeof build>, key: string) =>
  report.checks.find(check => check.key === key);
const failuresOf = (report: ReturnType<typeof build>) =>
  report.checks.filter(check => check.status === 'FAIL').map(check => check.key);

describe('the checks', () => {
  it('pass for a form the books account for', () => {
    expect(failuresOf(build())).toEqual([]);
  });

  it('ask for the declaration only when there is something to declare', () => {
    expect(failuresOf(build({ cells: {} }))).toEqual(['refund-declaration']);
    expect(
      failuresOf(
        build({
          cells: {},
          input: { books: booksOf() },
          taxComputation: computationOf({ income: 0, foreignTax: 0, credited: 0 }),
        }),
      ),
    ).toEqual([]);
    const refund = (cells: Record<string, string>) => failuresOf(build({ cells: typedCells(cells) }));
    expect(refund({ 'answer:refundDeclared': 'true' })).toEqual(['refund-declaration']);
    expect(refund({ 'answer:refundDeclared': 'true', 'amount:refundAmount': '5' })).toEqual([]);
  });

  it('list what forms 1322 and the income may lack', () => {
    const report = build({
      input: {
        incomeIssues: ['An issue'],
        failedChecks1322: ['A check'],
        unconvertedTaxSales: ['Made-up fund, 2025-01-01'],
        taxedSalesElsewhere: ['Made-up bond, 2025-01-02'],
      },
    });
    expect(failuresOf(report)).toEqual(['income-read', 'forms-1322', 'sales-tax-converted']);
    expect(checkOf(report, 'sales-tax-elsewhere')).toMatchObject({
      status: 'INFO',
      details: ['Made-up bond, 2025-01-02'],
    });
  });

  it('tell when income typed by country does not come to the books', () => {
    expect(checkOf(build(), 'matches-books')?.status).toBe('PASS');
    const split = (cells: Record<string, string>) =>
      checkOf(build({ cells: typedCells(cells) }), 'matches-books');
    expect(split({ 'country:426:US': '800', 'country:426:DE': '50' })?.status).toBe('PASS');
    expect(split({ 'country:426:DE': '200' })).toMatchObject({
      status: 'INFO',
      details: ['Field 426 is 1050, and the books come to 850'],
    });
  });

  it('fail for income and tax the books bring below zero, until they are typed', () => {
    const reversed = booksOf({
      dividends: { gross: new Map([['US', -460]]), foreignTax: new Map([['US', -60]]) },
    });
    const reversedReport = (cells: Record<string, string>) =>
      build({
        cells: typedCells(cells),
        input: { books: reversed },
        taxComputation: computationOf({ income: -460, foreignTax: -60, credited: 0 }),
      });
    const report = reversedReport({});
    expect(report.form.amounts.find(({ field }) => field === '426')?.amount).toBeNull();
    expect(checkOf(report, 'negative-in-books')).toMatchObject({
      status: 'FAIL',
      details: ['Field 426 comes to -400 in the books', 'Field 404 comes to -60 in the books'],
    });
    const typed = reversedReport({ 'country:426:US': '0', 'amount:404': '0' });
    expect(checkOf(typed, 'negative-in-books')?.status).toBe('PASS');
    expect(checkOf(typed, 'matches-books')?.details).toEqual([
      'Field 426 is 0, and the books come to -400',
    ]);
    expect(checkOf(build(), 'negative-in-books')?.status).toBe('PASS');
  });

  it('take an unknown country for sales, and ask for that of other income', () => {
    const report = build({
      input: {
        books: booksOf({
          dividends: { gross: new Map([['UNKNOWN', 1000]]), foreignTax: new Map([['UNKNOWN', 150]]) },
          sales: { total: 50, turnover: new Map([['UNKNOWN', 50]]), foreignTax: 0 },
        }),
      },
    });
    expect(failuresOf(report)).toEqual(['country-known']);
    expect(checkOf(report, 'country-known')?.details).toEqual(['Field 426: 850 with no country']);
    expect(checkOf(report, 'sales-country-known')?.status).toBe('INFO');
  });

  it('refuse to pass more than 10 countries for an income', () => {
    const countries = ['US', 'GB', 'FR', 'DE', 'IT', 'ES', 'NL', 'BE', 'CH', 'AT', 'IE'];
    const cells = (count: number) =>
      typedCells({
        'answer:refundDeclared': 'false',
        ...Object.fromEntries(countries.slice(0, count).map(code => [`country:420:${code}`, '1'])),
      });
    expect(failuresOf(build({ cells: cells(10) }))).toEqual([]);
    expect(checkOf(build({ cells: cells(11) }), 'country-count')).toMatchObject({
      status: 'FAIL',
      details: ['Field 420: 11 countries'],
    });
  });

  it('notice tax alone, other income with no description and a dividend with no net amount', () => {
    const cells = typedCells({
      'answer:refundDeclared': 'false',
      'amount:401': '5',
      'amount:otherIncome': '5',
      'country:416:CY': '5',
    });
    expect(failuresOf(build({ cells }))).toEqual([
      'tax-with-income',
      'other-income',
      'controlled-dividend',
    ]);
    // 0 is an answer
    const answered = { ...cells, ...typedCells({ 'country:442:CY': '0' }) };
    expect(failuresOf(build({ cells: answered }))).not.toContain('controlled-dividend');
  });

  it('notice a typed amount that differs from forms 1322', () => {
    const input = {
      books: booksOf({
        sales: { total: 100, turnover: new Map([['US', 100]]), foreignTax: 0 },
        capitalLoss: 40,
      }),
    };
    const none = computationOf({ income: 0, foreignTax: 0, credited: 0 });
    const declared = { 'answer:refundDeclared': 'false' };
    const failures = (typed: Record<string, string>) =>
      failuresOf(
        build({ input, cells: typedCells({ ...declared, ...typed }), taxComputation: none }),
      );
    // what earlier years left is no difference
    expect(failures({ 'carried:425': '9' })).toEqual([]);
    expect(failures({ 'country:439:US': '90' })).toContain('matches-1322');
    expect(failures({ 'amount:425': '41' })).toContain('matches-1322');
  });

  it('warn that the loss can be on form 1344 too', () => {
    const report = build({ input: { books: { ...books, capitalLoss: 40 } } });
    expect(checkOf(report, 'loss-on-1344')?.status).toBe('INFO');
    expect(checkOf(build(), 'loss-on-1344')?.status).toBe('PASS');
  });
});

describe('the foreign tax credit', () => {
  it('agrees when the tax computation counts the same tax', () => {
    const report = build();
    expect(checkOf(report, 'foreign-tax-credit')).toMatchObject({ status: 'PASS', details: [] });
    expect(report.foreignTaxCredit?.[0]).toEqual({
      kind: 'DIVIDEND',
      income: 1000,
      incomeCounted: 1000,
      taxOnForm: 150,
      taxCounted: 150,
      israeliTax: 0,
      otherTax: 0,
      taxInBooks: 150,
      carriedTax: 0,
      typedTax: 0,
      credited: 150,
      unused: 0,
    });
  });

  it('leaves out Israeli tax that the computation does not count', () => {
    const report = build({ input: { israeliTax: { DIVIDEND: 80, INTEREST: 0 } } });
    expect(checkOf(report, 'foreign-tax-credit')).toMatchObject({ status: 'PASS', details: [] });
    expect(report.foreignTaxCredit?.[0]).toMatchObject({
      taxOnForm: 150,
      taxCounted: 150,
      israeliTax: 0,
      otherTax: 0,
    });
  });

  it('names Israeli tax and tax of no income that the computation of a locked year counts', () => {
    const report = build({
      input: { israeliTax: { DIVIDEND: 80, INTEREST: 0 } },
      taxComputation: computationOf({ foreignTax: 330, credited: 230 }, 0, true),
    });
    expect(checkOf(report, 'foreign-tax-credit')).toMatchObject({
      status: 'FAIL',
      details: [
        'Dividends: the books have foreign tax of 150, and the tax computation counts 330',
        expect.stringContaining(
          'Dividends: the tax computation counts Israeli tax of 80 as foreign tax',
        ),
        expect.stringContaining('Dividends: 100 on the withholding tax category'),
      ],
    });
  });

  it('agrees on foreign tax that refunds bring below zero', () => {
    const report = build({
      input: {
        books: { ...books, dividends: { ...books.dividends, foreignTax: new Map([['US', -50]]) } },
      },
      taxComputation: computationOf({ foreignTax: -50, credited: 0 }),
    });
    expect(checkOf(report, 'foreign-tax-credit')?.status).toBe('PASS');
    expect(report.foreignTaxCredit?.[0]).toMatchObject({ typedTax: 0, unused: 0 });
  });

  it('does not take tax booked by hand in an open year for Israeli tax', () => {
    const report = build({
      input: { israeliTax: { DIVIDEND: 80, INTEREST: 0 } },
      taxComputation: computationOf({ foreignTax: 180, credited: 180 }),
    });
    expect(report.foreignTaxCredit?.[0]).toMatchObject({ israeliTax: 0, otherTax: 30 });
    expect(checkOf(report, 'foreign-tax-credit')?.details).toEqual([
      'Dividends: the books have foreign tax of 150, and the tax computation counts 180',
      expect.stringContaining('Dividends: 30 on the withholding tax category'),
    ]);
  });

  it('tells of tax a person typed, and fails nothing for it', () => {
    const typed = (cells: Record<string, string>) =>
      build({ cells: typedCells({ 'answer:refundDeclared': 'false', ...cells }) });
    expect(checkOf(build(), 'typed-foreign-tax')?.status).toBe('PASS');

    const carried = typed({ 'carried:404': '50' });
    expect(failuresOf(carried)).toEqual([]);
    expect(carried.foreignTaxCredit?.[0]).toMatchObject({
      taxOnForm: 200,
      taxInBooks: 150,
      carriedTax: 50,
      typedTax: 0,
      unused: 0,
    });
    expect(checkOf(carried, 'typed-foreign-tax')).toMatchObject({
      status: 'INFO',
      details: ['Dividends: 50 is unused credit of earlier years'],
    });

    // interest from a foreign bank, which the books of the securities do not have
    const interest = typed({ 'country:423:US': '100', 'amount:403': '10' });
    expect(failuresOf(interest)).toEqual([]);
    expect(checkOf(interest, 'typed-foreign-tax')?.details).toEqual([
      'Interest: the tax typed for the year is 10, and the books have 0',
    ]);

    // a typed amount is the whole field, so what was carried is under it
    expect(
      typed({ 'carried:404': '50', 'amount:404': '120' }).foreignTaxCredit?.[0],
    ).toMatchObject({ taxOnForm: 120, carriedTax: 0, typedTax: -30 });
  });

  it('still fails for the books when tax was typed too', () => {
    const report = build({
      cells: typedCells({ 'answer:refundDeclared': 'false', 'amount:404': '330' }),
      taxComputation: computationOf({ foreignTax: 330, credited: 230 }),
    });
    expect(failuresOf(report)).toContain('foreign-tax-credit');
  });

  it('notices income the computation does not count, unused credit and a loss offset', () => {
    const report = build({ taxComputation: computationOf({ income: 0, credited: 100 }, 400) });
    expect(checkOf(report, 'foreign-income-counted')).toMatchObject({
      status: 'FAIL',
      details: ['Dividends: the form is computed from 1000, and the tax computation counts 0'],
    });
    expect(checkOf(report, 'unused-credit')).toMatchObject({
      status: 'INFO',
      details: ['Dividends: 50 of 150 is not used, and 100 is credited'],
    });
    expect(checkOf(report, 'capital-loss-offset')).toMatchObject({
      status: 'INFO',
      message: expect.stringContaining('a capital loss of 400'),
    });
  });

  it('fails when the computation could not be read, and is left out when it was not asked for', () => {
    expect(failuresOf(build({ taxComputation: 'UNAVAILABLE' }))).toEqual(['foreign-tax-credit']);
    const report = build({ taxComputation: 'NOT_READ' });
    expect(report.foreignTaxCredit).toBeNull();
    expect(checkOf(report, 'foreign-tax-credit')).toBeUndefined();
  });
});

describe('typed values', () => {
  const change = (stored: Report1323Cells, cells: { cellId: string; value: string | null }[]) =>
    applyReport1323Change(stored, cells, { books });

  it('are stored with what they were typed over', () => {
    const stored = change({}, [
      { cellId: 'country:426:US', value: '900' },
      { cellId: 'country:426:GB', value: '1' },
      { cellId: 'amount:404', value: '100' },
    ]);
    expect(stored).toEqual({
      'country:426:US': { value: '900', replaced: { computed: '850', quantity: null } },
      'country:426:GB': { value: '1', replaced: { computed: null, quantity: null } },
      'amount:404': { value: '100', replaced: { computed: '150', quantity: null } },
    });
    expect(change(stored, [{ cellId: 'amount:404', value: null }])).not.toHaveProperty(
      'amount:404',
    );
  });

  it('are flagged when the books change under them', () => {
    const cells = change({}, [
      { cellId: 'country:426:US', value: '900' },
      { cellId: 'answer:refundDeclared', value: 'false' },
    ]);
    expect(build({ cells }).changedCells).toEqual([]);
    const later = booksOf({
      dividends: { gross: new Map([['US', 1200]]), foreignTax: new Map([['US', 150]]) },
    });
    const report = build({ cells, input: { books: later } });
    expect(report.changedCells).toEqual([{ cellId: 'country:426:US', value: '900' }]);
    expect(checkOf(report, 'changed-values')?.details).toEqual([
      'Field 426: the amount from US was typed as 900 over 850, and now comes to 1050',
    ]);
  });

  it('refuse a cell the form does not have and a value the cell cannot take', () => {
    expect(() => change({}, [{ cellId: 'amount:426', value: '1' }])).toThrow('no cell "amount:426"');
    expect(() => change({}, [{ cellId: 'amount:404', value: '-1' }])).toThrow('is not an amount');
    expect(() =>
      change({}, [{ cellId: 'text:otherIncomeDescription', value: 'x'.repeat(51) }]),
    ).toThrow('between 1 and 50 characters');
  });
});

describe('the final copy', () => {
  it('reads back as it was stored, and refuses what it cannot read', () => {
    const report = build();
    const stored = JSON.parse(JSON.stringify(report));
    expect(parseStoredReport1323(stored)).toEqual(report);
    expect(parseStoredReport1323({ ...stored, version: 2 })).toBeNull();
  });

  it('differs only by what is printed', () => {
    const typed = (values: Record<string, string>) =>
      build({ cells: typedCells({ 'answer:refundDeclared': 'false', ...values }) });
    // the same amount, typed
    expect(differsFromFinal(typed({ 'amount:404': '150' }), build())).toBe(false);
    expect(differsFromFinal(typed({ 'amount:404': '151' }), build())).toBe(true);
    expect(differsFromFinal(typed({ 'text:otherIncomeDescription': 'x' }), build())).toBe(true);
  });
});
