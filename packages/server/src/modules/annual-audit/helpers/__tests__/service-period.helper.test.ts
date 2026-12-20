import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  daysBetween,
  daysInYear,
  parseServicePeriod,
  readServicePeriods,
} from '../service-period.helper.js';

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

const d = (date: string) => date as TimelessDateString;

describe('the order of a numeric range', () => {
  it.each([
    // a US billing period dated early January: month first
    ['Billing Period: 12/04/2030 - 01/03/2031', '2031-01-05', '2030-12-04', '2031-01-03', 'MONTH_FIRST'],
    // the same digits on a document dated in March: day first fits it
    ['Licence 12/04/2030 - 01/03/2031', '2031-03-03', '2030-04-12', '2031-03-01', 'DAY_FIRST'],
    // a European range, settled by a day above 12
    ['Billing Period: 07/12/2030 - 12/01/2031', '2031-01-15', '2030-12-07', '2031-01-12', 'DAY_FIRST'],
    // a part above 12 settles month first
    ['Usage 01/12/2031 - 01/31/2031', '2031-02-01', '2031-01-12', '2031-01-31', 'MONTH_FIRST'],
    ['Seats 1/1/2031 to 1/31/2031', '2031-02-01', '2031-01-01', '2031-01-31', 'MONTH_FIRST'],
    // the day-first reading ends before it starts
    ['Prorated seat from 01/05/2031 to 07/01/2031', '2031-01-06', '2031-01-05', '2031-07-01', 'MONTH_FIRST'],
    // an end at midnight is the day before; whole months decide
    ['Period: 12/01/2030 00:00 - 01/01/2031 00:00', '2031-01-02', '2030-12-01', '2030-12-31', 'MONTH_FIRST'],
    // a dot is day first
    ['Period 05.12.2030 - 04.01.2031', '2031-01-10', '2030-12-05', '2031-01-04', 'DAY_FIRST'],
  ])('%s', (text, documentDate, start, end, order) => {
    expect(parseServicePeriod(d(documentDate), text)).toMatchObject({ start, end, order });
  });

  it('returns both readings when neither can be ruled out', () => {
    const stated = readServicePeriods(d('2031-02-20'), 'Charges 01/02/2031 - 02/03/2031');
    expect(stated.periods).toEqual([]);
    expect(stated.ambiguous).toHaveLength(1);
    expect(stated.ambiguous[0].readings.map(r => [r.order, r.start, r.end])).toEqual([
      ['DAY_FIRST', '2031-02-01', '2031-03-02'],
      ['MONTH_FIRST', '2031-01-02', '2031-02-03'],
    ]);
    expect(parseServicePeriod(d('2031-02-20'), 'Charges 01/02/2031 - 02/03/2031')).toBeNull();
  });
});

describe('readServicePeriods', () => {
  it('reads every range of a text', () => {
    const stated = readServicePeriods(
      JAN,
      'for the period Dec 6, 2030 – Jan 5, 2031 and Jan 6 – Feb 5, 2031',
    );
    expect(stated.periods.map(p => [p.start, p.end])).toEqual([
      ['2030-12-06', '2031-01-05'],
      ['2031-01-06', '2031-02-05'],
    ]);
  });

  it('prefers the service period over the billing period', () => {
    const stated = readServicePeriods(
      JAN,
      'Billing Period: 12/04/2030 - 01/03/2031. Service period: 12/27/2030 - 01/26/2031',
    );
    expect(stated.periods.map(p => [p.label, p.start, p.end])).toEqual([
      ['SERVICE', '2030-12-27', '2031-01-26'],
    ]);
  });

  it('reads a tax year as the whole year', () => {
    expect(parseServicePeriod(FEB, 'Annual report fee for Tax Year 2030')).toMatchObject({
      start: '2030-01-01',
      end: '2030-12-31',
    });
  });

  it('keeps one copy of a period stated twice', () => {
    expect(
      readServicePeriods(JAN, 'December 1 - December 31', 'billing period December 1 - December 31')
        .periods,
    ).toHaveLength(1);
  });
});

describe('a range at the end of a sentence', () => {
  const MID_JAN = d('2031-01-19');

  it.each([
    ['07/12/2030 - 12/01/2031', '2030-12-07', '2031-01-12'],
    ['07/12/2030 - 12/01/2031,', '2030-12-07', '2031-01-12'],
    ['07/12/2030 - 12/01/2031.', '2030-12-07', '2031-01-12'],
    ['07/12/2030 - 12/01/2031. Subscription ID: x', '2030-12-07', '2031-01-12'],
    ['1/1/2031 to 1/31/2031.', '2031-01-01', '2031-01-31'],
    ['Usage 12/27 - 01/26.', '2030-12-27', '2031-01-26'],
    ['Licence 09/2030 - 08/2031.', '2030-09-01', '2031-08-31'],
    ['period 12/2030.', '2030-12-01', '2030-12-31'],
    ['Period 05.12.2030 - 04.01.2031.', '2030-12-05', '2031-01-04'],
  ])('reads %s', (text, start, end) => {
    expect(parseServicePeriod(MID_JAN, text)).toMatchObject({ start, end });
  });

  it('reports a range it cannot read instead of dropping it', () => {
    expect(readServicePeriods(MID_JAN, 'Usage from 31/02/2030 - 31/03/2030.')).toEqual({
      periods: [],
      ambiguous: [],
      unreadable: ['31/02/2030 - 31/03/2030'],
    });
  });
});
