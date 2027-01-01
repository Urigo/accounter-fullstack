import { describe, expect, it } from 'vitest';
import {
  form1344FileName,
  parseLossAmount,
  resolveForm1344Year,
  selectableForm1344Years,
} from '../helpers.js';

const today = new Date(2026, 5, 1);

describe('form 1344 years', () => {
  it('takes the year of the URL, or the year being closed', () => {
    expect(resolveForm1344Year('2023', today)).toBe(2023);
    for (const param of [null, '', 'abc', '1999', '2027']) {
      expect(resolveForm1344Year(param, today)).toBe(2025);
    }
  });

  it('lists the years of the business, and the selected one', () => {
    expect(selectableForm1344Years(today, { firstYear: 2024 })).toEqual([2026, 2025, 2024]);
    expect(selectableForm1344Years(today, { firstYear: 2025, selectedYear: 2020 })).toContain(2020);
  });

  it('names the PDF by its year', () => {
    expect(form1344FileName(2025)).toBe('form-1344-2025');
  });
});

describe('parseLossAmount', () => {
  it.each([
    ['1234', 1234],
    [' 1,234,567 ', 1_234_567],
    ['10.5', 10],
    ['0.5', 0],
    ['10.51', 11],
    ['0', 0],
  ])('reads %j', (text, amount) => {
    expect(parseLossAmount(text)).toBe(amount);
  });

  it.each(['', '-5', 'abc', '1e5', '1.2.3', '.'])('refuses %j', text => {
    expect(parseLossAmount(text)).toBeNull();
  });
});
