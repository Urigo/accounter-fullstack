import { describe, expect, it } from 'vitest';
import { daysUntil, describeDaysUntil, upcomingDeadlines } from '../monthly-deadlines.js';

const day = (iso: string) => new Date(`${iso}T00:00:00`);
const summary = (today: string, count?: number, paysThroughDeel?: boolean) =>
  upcomingDeadlines(day(today), count, { paysThroughDeel }).map(
    d => `${d.dueDate.getFullYear()}-${d.dueDate.getMonth() + 1}-${d.dueDate.getDate()} ${d.title}`,
  );

describe('upcomingDeadlines', () => {
  it('lists last month’s salaries and filings due this month, earliest first', () => {
    expect(summary('2026-12-01', 3)).toEqual([
      '2026-12-1 Israeli salaries for Nov 2026',
      '2026-12-15 Form 102 & Bituach Leumi for Nov 2026',
      '2026-12-23 VAT report for Nov 2026',
    ]);
  });

  it('includes a deadline due today', () => {
    expect(summary('2026-12-15', 1)).toEqual(['2026-12-15 Form 102 & Bituach Leumi for Nov 2026']);
  });

  it('lists Deel salaries within their own month, for a business that pays through Deel', () => {
    expect(summary('2026-12-23', 6, true)).toEqual([
      '2026-12-23 VAT report for Nov 2026',
      '2026-12-23 Deel salaries for Dec 2026',
      '2027-1-1 Israeli salaries for Dec 2026',
      '2027-1-15 Form 102 & Bituach Leumi for Dec 2026',
      '2027-1-23 VAT report for Dec 2026',
      '2027-1-23 Deel salaries for Jan 2027',
    ]);
  });

  // The header button names the first deadline before it knows whether the business uses Deel
  it('has the same first deadline with and without Deel, on every day of a year', () => {
    for (let offset = 0; offset < 366; offset++) {
      const date = new Date(2026, 11, 1 + offset);
      const [withDeel] = upcomingDeadlines(date, 1, { paysThroughDeel: true });
      expect(withDeel).toEqual(upcomingDeadlines(date, 1)[0]);
    }
  });

  it('leaves Deel salaries out for a business that does not', () => {
    expect(summary('2026-12-23', 6).filter(title => title.includes('Deel'))).toEqual([]);
  });

  it('moves on to next month’s deadlines once this month’s have passed, across a year end', () => {
    expect(summary('2026-12-28', 6, true)).toEqual([
      '2027-1-1 Israeli salaries for Dec 2026',
      '2027-1-15 Form 102 & Bituach Leumi for Dec 2026',
      '2027-1-23 VAT report for Dec 2026',
      '2027-1-23 Deel salaries for Jan 2027',
      '2027-2-1 Israeli salaries for Jan 2027',
      '2027-2-15 Form 102 & Bituach Leumi for Jan 2027',
    ]);
  });

  it('ignores the time of day', () => {
    const lateEvening = new Date('2026-12-23T23:59:00');
    expect(upcomingDeadlines(lateEvening, 1)[0]?.title).toBe('VAT report for Nov 2026');
  });

  it('links each deadline to where it is prepared', () => {
    const hrefs = upcomingDeadlines(day('2026-12-01'), 4, { paysThroughDeel: true }).map(
      d => d.href,
    );
    expect(hrefs).toEqual([
      '/payroll/2026-11',
      '/payroll/2026-11',
      '/reports/vat-monthly/2026-11',
      '/workers',
    ]);
  });
});

describe('daysUntil', () => {
  it('counts whole calendar days', () => {
    expect(daysUntil(day('2026-12-15'), new Date('2026-12-14T23:00:00'))).toBe(1);
    expect(daysUntil(day('2026-12-15'), day('2026-12-15'))).toBe(0);
    expect(describeDaysUntil(0)).toBe('today');
    expect(describeDaysUntil(1)).toBe('tomorrow');
    expect(describeDaysUntil(9)).toBe('in 9 days');
  });
});

describe('the documents that bill clients', () => {
  const listed = (today: string, outstanding: number, due = 5) =>
    upcomingDeadlines(day(today), 8, { clientDocuments: { outstanding, due } })
      .filter(({ title }) => title.startsWith('Client documents'))
      .map(({ title, dueDate, href }) => [title, dueDate.getMonth() + 1, dueDate.getDate(), href]);

  it('are due on the 1st, for the month before, ahead of the salaries of that day', () => {
    const [first, second] = upcomingDeadlines(day('2027-01-01'), 2, {
      clientDocuments: { outstanding: 14, due: 15 },
    });
    expect(first).toMatchObject({
      title: 'Client documents for Dec 2026: 14 to issue',
      href: '/documents/issue-documents?month=2026-12',
    });
    expect(second.title).toBe('Israeli salaries for Dec 2026');
    expect(daysUntil(first.dueDate, day('2027-01-01'))).toBe(0);
  });

  it('stay listed first after the 1st, until all of them are issued', () => {
    expect(listed('2027-01-20', 2)[0]).toEqual([
      'Client documents for Dec 2026: 2 to issue',
      1,
      1,
      '/documents/issue-documents?month=2026-12',
    ]);
    expect(listed('2027-01-20', 0)[0]).toEqual([
      'Client documents for Jan 2027',
      2,
      1,
      '/documents/issue-documents?month=2027-01',
    ]);
  });

  it('are not listed for a business with no contracts to bill, nor before that is known', () => {
    expect(listed('2027-01-20', 0, 0)).toEqual([]);
    expect(
      upcomingDeadlines(day('2027-01-20'), 8).filter(({ title }) => title.includes('documents')),
    ).toEqual([]);
  });
});

it('describes a day that has passed', () => {
  expect([0, -1, -4].map(describeDaysUntil)).toEqual(['today', 'yesterday', '4 days ago']);
});
