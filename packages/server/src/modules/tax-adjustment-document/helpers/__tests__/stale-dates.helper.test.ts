import { describe, expect, it } from 'vitest';
import { staleDatesIn } from '../stale-dates.helper.js';

describe('staleDatesIn', () => {
  it('finds a year of the books that is not the report year', () => {
    expect(staleDatesIn('לשנה שהסתיימה ביום 31 בדצמבר 2024', 2025)).toEqual(['2024']);
    expect(staleDatesIn('לשנה שהסתיימה ביום 31 בדצמבר 2025', 2025)).toEqual([]);
  });

  it('finds a numeric date of another year, with two or four digits', () => {
    expect(staleDatesIn('ליום 31.12.2024 וליום 31/12/24 וליום 31-12-2025', 2025)).toEqual([
      '31.12.2024',
      '31/12/24',
    ]);
  });

  it('leaves the year of a law alone', () => {
    expect(
      staleDatesIn('פקודת מס הכנסה (נוסח חדש), התשכ"א-1961 ותקנות משנת 1972', 2025),
    ).toEqual([]);
  });

  it('leaves the civil year after a Hebrew law year alone, however near it is', () => {
    expect(staleDatesIn('חוק לדוגמה, התשפ"א-2021 ותקנות לדוגמה, התשפ״ג - 2023', 2025)).toEqual(
      [],
    );
    // a year that follows no Hebrew year is still found
    expect(staleDatesIn('התשפ"א-2021, וכן בשנת 2021', 2025)).toEqual(['2021']);
  });

  it('does not read a section or a standard number as a date', () => {
    expect(staleDatesIn('לפי סעיף 3.2.10, תקן 1.1.19 וסעיף 1.3.2.10', 2025)).toEqual([]);
    // no day 45 and no month 13: not a date, so not flagged as one
    expect(staleDatesIn('גרסה 45.13.24', 2025)).toEqual([]);
  });

  it('still reads short dates written as dates', () => {
    expect(staleDatesIn('ליום 31.12.24, 1/1/24 וגם 1.1.2024', 2025)).toEqual([
      '31.12.24',
      '1/1/24',
      '1.1.2024',
    ]);
  });

  it('reads the civil year after a Hebrew date as the year of that date', () => {
    expect(staleDatesIn('ביום כ"ט בטבת התשפ"ה - 2024', 2025)).toEqual(['2024']);
    expect(staleDatesIn('ביום א\' באדר ב\' התשפ"ד, 2024', 2025)).toEqual(['2024']);
  });

  it('leaves a law year in parentheses or after a comma alone', () => {
    expect(staleDatesIn('חוק לדוגמה, התשפ"א (2021), ותקנות לדוגמה, התשפ"ג, 2023', 2025)).toEqual(
      [],
    );
  });

  it('reads a short date of a year next to the report year', () => {
    expect(staleDatesIn('ליום 1.1.24', 2025)).toEqual(['1.1.24']);
    expect(staleDatesIn('ליום 1.1.25', 2025)).toEqual([]);
  });

  it('leaves the number after a word such as section or standard alone', () => {
    expect(staleDatesIn('סעיף 10.01.12, תקן 1.1.24 וגרסה 31.12.2024', 2025)).toEqual([]);
  });

  it('skips variables, amounts and longer numbers', () => {
    expect(staleDatesIn('{{year}} {{ periodEnd }} 2,024 20245 2024.50 12024', 2025)).toEqual([]);
  });

  it('names each thing once', () => {
    expect(staleDatesIn('2024, 2024 ושוב 2026', 2025)).toEqual(['2024', '2026']);
  });

  it('allows the years it is told to, such as the prior year of comparatives', () => {
    expect(staleDatesIn('2025 לעומת 2024 ו-2023, 31.12.2024', 2025, [2025, 2024])).toEqual([
      '2023',
    ]);
  });
});
