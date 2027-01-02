import { describe, expect, it } from 'vitest';
import { currentFilings } from '../current-rows.helper.js';
import { subjectKeys } from '../differences.helper.js';
import {
  booksOfPeriod,
  comparePeriods,
  inferFrequency,
  periodsOfYear,
  type BooksPeriodFigure,
} from '../periods.helper.js';
import { filing, resolution, resolutionsOf, snapshot, storedFilings } from './fixtures.js';

const books = (amountDue: number | null, note: string | null = null): BooksPeriodFigure => ({
  amountDue,
  figures: amountDue == null ? {} : { outputTax: amountDue + 700, inputTaxOther: 700 },
  note,
});

function filings(...rows: Array<ReturnType<typeof filing>>) {
  const data = snapshot({ viewKey: 'VAT_REPORT_DATA' });
  return currentFilings([data], storedFilings(data.id, rows));
}

const month = (number: number, partial: Partial<ReturnType<typeof filing>> = {}) => {
  const padded = String(number).padStart(2, '0');
  const last = new Date(Date.UTC(2026, number, 0)).getUTCDate();
  return filing({ periodFrom: `2026-${padded}-01`, periodTo: `2026-${padded}-${last}`, ...partial });
};

describe('periodsOfYear', () => {
  it('lists twelve months, or six pairs of months', () => {
    const monthly = periodsOfYear(2024, 'MONTHLY');
    expect(monthly).toHaveLength(12);
    expect(monthly[1]).toEqual({ from: '2024-02-01', to: '2024-02-29', months: ['2024-02'] });
    const biMonthly = periodsOfYear(2026, 'BI_MONTHLY');
    expect(biMonthly).toHaveLength(6);
    expect(biMonthly[0]).toEqual({ from: '2026-01-01', to: '2026-02-28', months: ['2026-01', '2026-02'] });
    expect(biMonthly[5].to).toBe('2026-12-31');
  });
});

describe('inferFrequency', () => {
  it('goes by the newest reports', () => {
    expect(inferFrequency([month(1), month(2)])).toBe('MONTHLY');
    expect(inferFrequency([{ periodFrom: '2026-01-01', periodTo: '2026-02-28' }])).toBe('BI_MONTHLY');
    // Reporting moved from pairs of months to single months.
    expect(inferFrequency([{ periodFrom: '2025-11-01', periodTo: '2025-12-31' }, month(1)])).toBe('MONTHLY');
    expect(inferFrequency([])).toBeNull();
  });
});

describe('booksOfPeriod', () => {
  const [pair] = periodsOfYear(2026, 'BI_MONTHLY');

  it('adds the months of a period', () => {
    expect(
      booksOfPeriod(pair, new Map([['2026-01', books(1000)], ['2026-02', books(500)]])),
    ).toEqual({ amountDue: 1500, figures: { outputTax: 2900, inputTaxOther: 1400 }, note: null });
  });

  it('has no figure when a month has none, and says why', () => {
    expect(
      booksOfPeriod(
        pair,
        new Map([['2026-01', books(1000)], ['2026-02', books(null, 'No payroll run for the month.')]]),
      ),
    ).toEqual({ amountDue: null, figures: {}, note: 'No payroll run for the month.' });
    expect(booksOfPeriod(pair, new Map())).toBeNull();
  });
});

describe('comparePeriods', () => {
  const compare = (overrides: Partial<Parameters<typeof comparePeriods>[0]> = {}) =>
    comparePeriods({
      form: 'VAT_PERIODIC',
      year: 2026,
      frequency: 'MONTHLY',
      filings: filings(month(1, { amountDue: 1000 }), month(2, { amountDue: 1800 })),
      booksByMonth: new Map([
        ['2026-01', books(1000.4)],
        ['2026-02', books(1500)],
        ['2026-03', books(900)],
        ['2026-04', books(650)],
      ]),
      resolutions: new Map(),
      today: '2026-04-15',
      ...overrides,
    });

  it('matches a period, and reports one that differs', () => {
    const [january, february] = compare();
    expect(january.difference).toMatchObject({ status: 'MATCH' });
    expect(february.difference).toMatchObject({
      subjectKey: 'period:VAT_PERIODIC:2026-02-01',
      status: 'OPEN',
      difference: 300,
    });
  });

  it('holds a period the authority does not show at zero once the year was loaded', () => {
    const march = compare()[2];
    expect(march.flags).toEqual(['NOT_AT_AUTHORITY']);
    expect(march.difference).toMatchObject({ status: 'OPEN', difference: -900 });
  });

  it('does not compare a period that has not ended', () => {
    const april = compare()[3];
    expect(april.flags).toEqual(['NOT_ENDED']);
    expect(april.difference.status).toBe('NOT_COMPARED');
  });

  it('reports nothing for a year that was never loaded', () => {
    const periods = compare({ filings: [] });
    expect(periods.every(period => period.difference.status === 'NOT_COMPARED')).toBe(true);
    expect(periods[0].flags).toEqual([]);
  });

  it('flags a report that was filed late, amended, or not filed', () => {
    const [january, february, march] = compare({
      filings: filings(
        month(1, { amountDue: 1000, daysLate: 4 }),
        month(2, { amountDue: 1500, version: 'AMENDED' }),
        month(3, { amountDue: null, filed: false, required: true }),
      ),
    });
    expect(january.flags).toEqual(['FILED_LATE']);
    expect(february.flags).toEqual(['AMENDED']);
    expect(march.flags).toEqual(['NOT_FILED']);
    expect(march.difference.status).toBe('NOT_COMPARED');
  });

  it('compares a bi-monthly report with the two months of the books', () => {
    const [first] = compare({
      frequency: 'BI_MONTHLY',
      filings: filings(filing({ periodFrom: '2026-01-01', periodTo: '2026-02-28', amountDue: 2500 })),
    });
    expect(first.books?.amountDue).toBe(2500.4);
    expect(first.difference.status).toBe('MATCH');
  });

  it('keeps a decision about a period until the difference moves', () => {
    const key = subjectKeys.period('VAT_PERIODIC', '2026-02-01');
    const decided = resolutionsOf(resolution({ subjectKey: key, difference: 300 }));
    expect(compare({ resolutions: decided })[1].difference.status).toBe('EXPLAINED');
    expect(
      compare({
        resolutions: decided,
        filings: filings(month(1, { amountDue: 1000 }), month(2, { amountDue: 1900 })),
      })[1].difference,
    ).toMatchObject({ status: 'OPEN', reopened: true, difference: 400 });
  });

  it('ignores the reports of another form', () => {
    const periods = compare({ form: 'WITHHOLDING_102' });
    expect(periods[0].filing).toBeNull();
  });
});
