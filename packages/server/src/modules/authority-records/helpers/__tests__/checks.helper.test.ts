import { describe, expect, it } from 'vitest';
import { checkSnapshot } from '../checks.helper.js';
import { event, filing, line, rows } from './fixtures.js';

const codes = (viewKey: string, given: Parameters<typeof rows>[0]) =>
  checkSnapshot(viewKey, rows(given)).issues.map(issue => issue.code);

describe('checkSnapshot', () => {
  it('passes balance lines that add up to the printed total', () => {
    const check = checkSnapshot(
      'VAT_BALANCE_BY_YEAR',
      rows({ printedTotals: { balance: 1500 }, balanceLines: [line(1200, 2025), line(300, 2026)] }),
    );
    expect(check).toEqual({ passed: true, issues: [] });
  });

  it('allows a difference of a shekel and no more', () => {
    const lines = [line(1200, 2025), line(300.6, 2026)];
    expect(codes('VAT_BALANCE_BY_YEAR', { printedTotals: { balance: 1500 }, balanceLines: lines })).toEqual([]);
    expect(codes('VAT_BALANCE_BY_YEAR', { printedTotals: { balance: 1498 }, balanceLines: lines })).toEqual([
      'TOTAL_MISMATCH',
    ]);
  });

  it('says what the lines add up to and what the page printed', () => {
    const [issue] = checkSnapshot(
      'VAT_BALANCE_BY_YEAR',
      rows({ printedTotals: { balance: 900 }, balanceLines: [line(1200, 2025)] }),
    ).issues;
    expect(issue).toMatchObject({ code: 'TOTAL_MISMATCH', expected: 900, actual: 1200 });
    expect(issue.message).toBe('The lines add up to 1200, and the total printed on the page is 900.');
  });

  it('needs the printed total of a balance summary', () => {
    expect(codes('INCOME_TAX_ACCOUNT_STATUS', { balanceLines: [line(10, 2025)] })).toEqual([
      'PRINTED_TOTAL_MISSING',
    ]);
  });

  it('needs a tax year where the summary is by year, and refuses a repeated line', () => {
    expect(
      codes('INCOME_TAX_ACCOUNT_STATUS', {
        printedTotals: { balance: 30 },
        balanceLines: [line(10), line(10, 2025), line(10, 2025)],
      }),
    ).toEqual(['MISSING_VALUE', 'DUPLICATE_ROW']);
    // By topic, a line needs no year.
    expect(
      codes('VAT_BALANCE_BY_TOPIC', {
        printedTotals: { balance: 20 },
        balanceLines: [line(10, null, '01'), line(10, null, '02')],
      }),
    ).toEqual([]);
  });

  it('follows movements from the opening balance to the printed balance', () => {
    const events = [event({ amount: 500, taxYear: 2025 }), event({ amount: -200, taxYear: 2025 })];
    expect(
      codes('INCOME_TAX_YEAR_MOVEMENTS', { printedTotals: { balance: 400, openingBalance: 100 }, events }),
    ).toEqual([]);
    expect(codes('INCOME_TAX_YEAR_MOVEMENTS', { printedTotals: { balance: 400 }, events })).toEqual([
      'TOTAL_MISMATCH',
    ]);
  });

  it('refuses movements of two tax years where the view shows one', () => {
    expect(
      codes('INCOME_TAX_YEAR_MOVEMENTS', {
        printedTotals: { balance: 30 },
        events: [event({ amount: 10, taxYear: 2024 }), event({ amount: 20, taxYear: 2025 })],
      }),
    ).toEqual(['MIXED_TAX_YEARS']);
  });

  it('does not need a printed balance where the page prints none', () => {
    expect(codes('INCOME_TAX_PAYMENTS', { events: [event({ amount: -100 })] })).toEqual([]);
    expect(codes('VAT_DETAILED_MOVEMENTS', { events: [event({ amount: -100 })] })).toEqual([
      'PRINTED_TOTAL_MISSING',
    ]);
  });

  it('checks that a VAT report is its output tax less its input tax', () => {
    const good = filing({
      figures: { outputTax: 1700, inputTaxEquipment: 200, inputTaxOther: 500 },
      amountDue: 1000,
    });
    expect(codes('VAT_REPORT_DATA', { filings: [good] })).toEqual([]);
    expect(codes('VAT_REPORT_DATA', { filings: [{ ...good, amountDue: 1100 }] })).toEqual([
      'ROW_DOES_NOT_ADD_UP',
    ]);
    expect(codes('VAT_REPORT_DATA', { filings: [filing({ amountDue: 5 })] })).toEqual(['MISSING_VALUE']);
  });

  it('takes a report and its amended version, and refuses the same version twice', () => {
    const report = filing({ figures: { outputTax: 100 }, amountDue: 100 });
    expect(codes('VAT_REPORT_DATA', { filings: [report, { ...report, version: 'AMENDED' }] })).toEqual([]);
    expect(codes('VAT_REPORT_DATA', { filings: [report, report] })).toEqual(['DUPLICATE_ROW']);
  });

  it('checks an assessment: tax and interest less what was paid on account', () => {
    const assessment = filing({
      form: 'ASSESSMENT',
      periodFrom: null,
      periodTo: null,
      taxYear: 2024,
      figures: { tax: 9000, interestAndLinkage: 100, paymentsOnAccount: 8000, withholdingCredits: 600, balance: 500 },
    });
    expect(codes('INCOME_TAX_ASSESSMENT_NOTICE', { filings: [assessment] })).toEqual([]);
    expect(
      codes('INCOME_TAX_ASSESSMENT_NOTICE', {
        filings: [{ ...assessment, figures: { ...assessment.figures, balance: 900 } }],
      }),
    ).toEqual(['ROW_DOES_NOT_ADD_UP']);
  });

  it('checks an advance against its rate and turnover when both are given', () => {
    const advance = filing({ form: 'INCOME_TAX_ADVANCE', figures: { turnover: 100_000, ratePercent: 3 } });
    expect(codes('INCOME_TAX_ADVANCES', { filings: [{ ...advance, amountDue: 3000 }] })).toEqual([]);
    expect(codes('INCOME_TAX_ADVANCES', { filings: [{ ...advance, amountDue: 2000 }] })).toEqual([
      'ROW_DOES_NOT_ADD_UP',
    ]);
  });

  it('expects a past year of withholding reports to be whole', () => {
    const months = (count: number, year: number) =>
      Array.from({ length: count }, (_, index) => {
        const month = String(index + 1).padStart(2, '0');
        return filing({
          form: 'WITHHOLDING_102',
          taxYear: year,
          periodFrom: `${year}-${month}-01`,
          periodTo: `${year}-${month}-28`,
        });
      });
    expect(codes('WITHHOLDING_PERIOD_REPORTS', { filings: months(12, 2025) })).toEqual([]);
    expect(codes('WITHHOLDING_PERIOD_REPORTS', { filings: months(6, 2025) })).toEqual([]);
    expect(codes('WITHHOLDING_PERIOD_REPORTS', { filings: months(11, 2025) })).toEqual(['PERIOD_COUNT']);
    // The year of the snapshot is still under way.
    expect(codes('WITHHOLDING_PERIOD_REPORTS', { filings: months(2, 2026) })).toEqual([]);
  });

  it('refuses rows of a kind the view does not hold, and a form of another view', () => {
    expect(
      codes('VAT_DEALER_DETAILS', {
        facts: [{ key: 'mailing_address', value: '1 Example St', validFrom: null }],
        events: [event({ amount: 1 })],
      }),
    ).toEqual(['ROWS_OF_ANOTHER_KIND']);
    expect(
      codes('VAT_REPORT_COLLECTION', { filings: [filing({ form: 'WITHHOLDING_102' })] }),
    ).toEqual(['FORM_NOT_OF_VIEW']);
  });

  it('refuses dates that are not dates, and an empty snapshot of a state', () => {
    expect(codes('VAT_DEALER_DETAILS', { asOfDate: '2026-02-30' })).toEqual(['BAD_DATE', 'NO_ROWS']);
    expect(
      codes('INCOME_TAX_PAYMENTS', { events: [event({ amount: -1, valueDate: '15/02/2026' })] }),
    ).toEqual(['BAD_DATE']);
    // A list that only grows may be empty: nothing happened yet.
    expect(codes('INCOME_TAX_PAYMENTS', {})).toEqual([]);
  });

  it('names a detail once', () => {
    const fact = { key: 'mailing_address', value: '1 Example St', validFrom: null };
    expect(codes('VAT_DEALER_DETAILS', { facts: [fact, fact] })).toEqual(['DUPLICATE_ROW']);
    expect(codes('VAT_DEALER_DETAILS', { facts: [fact, { ...fact, validFrom: '2026-01-01' }] })).toEqual([]);
  });
});
