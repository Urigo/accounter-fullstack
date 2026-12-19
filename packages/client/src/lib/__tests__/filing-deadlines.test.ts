import { describe, expect, it } from 'vitest';
import { daysUntil, describeDaysUntil, upcomingFilingDeadlines } from '../filing-deadlines.js';

const day = (iso: string) => new Date(`${iso}T00:00:00`);
const summary = (today: string, count?: number) =>
  upcomingFilingDeadlines(day(today), count).map(
    d => `${d.dueDate.getFullYear()}-${d.dueDate.getMonth() + 1}-${d.dueDate.getDate()} ${d.title}`,
  );

describe('upcomingFilingDeadlines', () => {
  it('lists last month’s filings due this month, earliest first', () => {
    expect(summary('2026-12-14', 2)).toEqual([
      '2026-12-15 Form 102 & Bituach Leumi for Nov 2026',
      '2026-12-23 VAT report for Nov 2026',
    ]);
  });

  it('includes a filing due today', () => {
    expect(summary('2026-12-15', 1)).toEqual(['2026-12-15 Form 102 & Bituach Leumi for Nov 2026']);
  });

  it('moves on to next month’s filings once this month’s have passed, across a year end', () => {
    expect(summary('2026-12-24', 2)).toEqual([
      '2027-1-15 Form 102 & Bituach Leumi for Dec 2026',
      '2027-1-23 VAT report for Dec 2026',
    ]);
  });

  it('ignores the time of day', () => {
    const lateEvening = new Date('2026-12-23T23:59:00');
    expect(upcomingFilingDeadlines(lateEvening, 1)[0]?.title).toBe('VAT report for Nov 2026');
  });

  it('links each filing to where it is prepared', () => {
    const [payroll, vat] = upcomingFilingDeadlines(day('2026-12-01'), 2);
    expect(payroll.href).toBe('/payroll/2026-11');
    expect(vat.href).toBe('/reports/vat-monthly/2026-11');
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
