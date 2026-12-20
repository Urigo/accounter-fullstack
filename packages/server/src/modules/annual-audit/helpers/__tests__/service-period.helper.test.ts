import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { daysBetween, daysInYear, parseServicePeriod } from '../service-period.helper.js';

const JAN = '2031-01-05' as TimelessDateString;
const FEB = '2031-02-10' as TimelessDateString;

describe('parseServicePeriod', () => {
  it.each([
    ['billing period December 1 - December 31', JAN, '2030-12-01', '2030-12-31'],
    ['Billing period December 1 to December 31', JAN, '2030-12-01', '2030-12-31'],
    ['Subscription Dec 18 – Jan 17', JAN, '2030-12-18', '2031-01-17'],
    ['Service period: 01/12/2030 - 31/12/2030', FEB, '2030-12-01', '2030-12-31'],
    ['Usage 2030-11-15 to 2030-12-14', JAN, '2030-11-15', '2030-12-14'],
    ['1 December - 31 December 2030', FEB, '2030-12-01', '2030-12-31'],
    ['Licence Sep 2030 - Aug 2031', JAN, '2030-09-01', '2031-08-31'],
    ['Licence September - August', JAN, '2030-09-01', '2031-08-31'],
    ['Consulting for December 2030', FEB, '2030-12-01', '2030-12-31'],
    ['Contractor B, work for December', FEB, '2030-12-01', '2030-12-31'],
    ['Contractor A, work for January', FEB, '2031-01-01', '2031-01-31'],
    ['period 12/2030', FEB, '2030-12-01', '2030-12-31'],
    ['דמי מנוי עבור חודש דצמבר', JAN, '2030-12-01', '2030-12-31'],
  ])('reads %s', (text, documentDate, start, end) => {
    expect(parseServicePeriod(documentDate, text)).toMatchObject({ start, end });
  });

  it('returns null when no text states a period', () => {
    expect(parseServicePeriod(JAN, 'Office chairs', null, undefined)).toBeNull();
    expect(parseServicePeriod(JAN, 'Maintenance of the market decision tool')).toBeNull();
  });

  it('reads the remarks when the description states nothing', () => {
    expect(parseServicePeriod(JAN, 'Invoice', 'usage period 11/2030')).toMatchObject({
      start: '2030-11-01',
      end: '2030-11-30',
      text: '11/2030',
    });
  });

  it('refuses an impossible date', () => {
    expect(parseServicePeriod(JAN, 'from 31/02/2030 - 31/03/2030')).toBeNull();
  });
});

describe('days', () => {
  it('counts both ends', () => {
    expect(daysBetween('2030-12-18', '2031-01-17')).toBe(31);
  });

  it('counts the days inside a year', () => {
    const period = { start: '2030-12-18', end: '2031-01-17' } as const;
    expect(daysInYear(period, 2030)).toBe(14);
    expect(daysInYear(period, 2031)).toBe(17);
    expect(daysInYear(period, 2029)).toBe(0);
  });
});
