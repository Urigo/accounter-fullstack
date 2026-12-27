import { describe, expect, it } from 'vitest';
import {
  agorotOf,
  exactText,
  figureOf,
  fillVariables,
  hebrewLongDate,
  paragraphsOf,
  textVariables,
  wholeShekels,
  wholeText,
} from '../statements-text.helper.js';

describe('amounts of the statements', () => {
  it('turns a sum in shekels into whole agorot', () => {
    expect(agorotOf(0.1 + 0.2)).toBe(30);
    expect(agorotOf(-1234.56)).toBe(-123_456);
    expect(agorotOf(-0.001)).toBe(0);
    expect(Object.is(agorotOf(-0.001), 0)).toBe(true);
  });

  it('rounds to whole shekels, half away from zero', () => {
    expect([49, 50, 149, 150, 250].map(wholeShekels)).toEqual([0, 1, 1, 2, 3]);
    expect([-49, -50, -149, -150, -250].map(wholeShekels)).toEqual([0, -1, -1, -2, -3]);
    expect(Object.is(wholeShekels(-49), 0)).toBe(true);
  });

  it('prints a figure with thousands, brackets for a negative and a dash for zero', () => {
    expect(figureOf(123_456_789)).toEqual({ exact: 1_234_567.89, shown: 1_234_568, text: '1,234,568' });
    expect(figureOf(-99_950)).toEqual({ exact: -999.5, shown: -1000, text: '(1,000)' });
    expect(figureOf(0)).toEqual({ exact: 0, shown: 0, text: '-' });
    // less than half a shekel is an amount, and prints as none
    expect(figureOf(-30)).toEqual({ exact: -0.3, shown: 0, text: '-' });
    expect(figureOf(99_900).text).toBe('999');
  });

  it('writes exact and whole amounts for the checks', () => {
    expect(exactText(123_456_705)).toBe('1,234,567.05');
    expect(exactText(-5)).toBe('-0.05');
    expect(exactText(0)).toBe('0.00');
    expect(wholeText(-1234)).toBe('-1,234');
    expect(wholeText(0)).toBe('0');
  });
});

describe('texts of the statements', () => {
  it('writes a date as Hebrew does', () => {
    expect(hebrewLongDate('2025-12-31')).toBe('31 בדצמבר 2025');
    expect(hebrewLongDate('2026-03-05')).toBe('5 במרץ 2026');
    expect(hebrewLongDate('2026-01-01')).toBe('1 בינואר 2026');
    // not a date: left as it is
    expect(hebrewLongDate('soon')).toBe('soon');
  });

  it('knows the variables of a year', () => {
    expect(textVariables({ company: 'Example Ltd', year: 2025, approvalDate: '2026-03-31' })).toEqual({
      company: 'Example Ltd',
      year: '2025',
      priorYear: '2024',
      periodEnd: '31 בדצמבר 2025',
      priorPeriodEnd: '31 בדצמבר 2024',
      approvalDate: '31 במרץ 2026',
    });
    expect(textVariables({ company: '', year: 2025, approvalDate: null })).toMatchObject({
      company: null,
      approvalDate: null,
    });
  });

  it('fills the variables it knows and reports the others once, as written', () => {
    const variables = textVariables({ company: 'Example Ltd', year: 2025, approvalDate: null });
    expect(
      fillVariables('{{company}}, {{ year }}/{{priorYear}}: {{approvalDate}}, {{nope}}, {{nope}} {{toString}}', variables),
    ).toEqual({
      text: 'Example Ltd, 2025/2024: {{approvalDate}}, {{nope}}, {{nope}} {{toString}}',
      unresolved: ['{{approvalDate}}', '{{nope}}', '{{toString}}'],
    });
    expect(fillVariables('no variables, {single} braces', variables)).toEqual({
      text: 'no variables, {single} braces',
      unresolved: [],
    });
  });

  it('ends a paragraph at a blank line', () => {
    expect(paragraphsOf('first\nstill first\n\nsecond\n   \n\n\nthird\r\n\r\nfourth  ')).toEqual([
      'first\nstill first',
      'second',
      'third',
      'fourth',
    ]);
    expect(paragraphsOf(' \n\n ')).toEqual([]);
    expect(paragraphsOf('')).toEqual([]);
  });
});
