import { describe, expect, it } from 'vitest';
import { LABELS, parseReportLang, t, type LabelKey } from '../i18n.js';

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

describe('depreciation report labels', () => {
  const entries = Object.entries(LABELS) as [LabelKey, { en: string; he: string }][];

  it.each(entries)('%s has non-empty English and Hebrew text', (_key, label) => {
    expect(label.en.trim()).not.toBe('');
    expect(label.he.trim()).not.toBe('');
    expect(label.he).toMatch(/[֐-׿]/);
  });

  it.each(entries)('%s uses the same placeholders in both languages', (_key, label) => {
    expect(placeholders(label.he)).toEqual(placeholders(label.en));
  });
});

describe('t', () => {
  it('returns the label in the requested language', () => {
    expect(t('en', 'netBookValue')).toBe('Net Book Value');
    expect(t('he', 'netBookValue')).toBe('עלות מופחתת');
  });

  it('fills placeholders', () => {
    expect(t('en', 'category', { n: 3 })).toBe('Category 3');
    expect(t('he', 'category', { n: 3 })).toBe('קבוצה 3');
    expect(t('he', 'pageDescription', { year: 2025 })).toBe('דוח פחת לשנת 2025');
  });

  it('leaves placeholders without a value untouched', () => {
    expect(t('en', 'category')).toBe('Category {n}');
    expect(t('en', 'category', {})).toBe('Category {n}');
  });
});

describe('parseReportLang', () => {
  it('accepts he and en, and falls back to the interface language (English here)', () => {
    expect(parseReportLang('he')).toBe('he');
    expect(parseReportLang('en')).toBe('en');
    expect(parseReportLang(null)).toBe('en');
    expect(parseReportLang('fr')).toBe('en');
  });
});
