import { describe, expect, it } from 'vitest';
import { detectDirection, hasRtl, resolveLevels, toVisual } from '../src/index.js';

describe('bidi', () => {
  it('reverses a Hebrew run', () => {
    expect(toVisual('שלום')).toBe('םולש');
  });

  it('keeps Latin text as is', () => {
    expect(toVisual('Example Ltd')).toBe('Example Ltd');
    expect(toVisual('Example Ltd', 'rtl')).toBe('Example Ltd');
  });

  it('keeps numbers left to right inside Hebrew', () => {
    expect(toVisual('שכר 1,234.56 ש"ח')).toBe('ח"ש 1,234.56 רכש');
    expect(toVisual('תאריך 31/12/2026')).toBe('31/12/2026 ךיראת');
    expect(toVisual('טלפון 03-1234567')).toBe('03-1234567 ןופלט');
    expect(toVisual('שיעור 6.5%')).toBe('6.5% רועיש');
  });

  it('places a Latin run as one block in RTL text', () => {
    expect(toVisual('חברת Example Ltd בע"מ')).toBe('מ"עב Example Ltd תרבח');
    expect(toVisual('Example Ltd בע"מ', 'rtl')).toBe('מ"עב Example Ltd');
  });

  it('orders an RTL run inside an LTR paragraph', () => {
    expect(toVisual('Example Ltd בע"מ', 'ltr')).toBe('Example Ltd מ"עב');
  });

  it('mirrors brackets in RTL runs', () => {
    expect(toVisual('(א)')).toBe('(א)');
    expect(toVisual('הכנסה (חייבת)')).toBe('(תבייח) הסנכה');
    expect(toVisual('סעיף 9(5)')).toBe('(5)9 ףיעס');
  });

  it('keeps a sign with its number but not a Hebrew prefix', () => {
    expect(toVisual('הפרש -1,234.56')).toBe('-1,234.56 שרפה');
    expect(toVisual('רשומות 30 ו-40')).toBe('40-ו 30 תומושר');
    expect(toVisual('גיל 1-2')).toBe('1-2 ליג');
  });

  it('resolves levels per UAX #9', () => {
    expect(resolveLevels('אב 12 cd', 'rtl')).toEqual([1, 1, 1, 2, 2, 1, 2, 2]);
    expect(resolveLevels('ab אב', 'ltr')).toEqual([0, 0, 0, 1, 1]);
  });

  it('puts trailing spaces at the paragraph level', () => {
    expect(resolveLevels('ab ', 'rtl')).toEqual([2, 2, 1]);
  });

  it('detects direction and RTL content', () => {
    expect(detectDirection('123 שלום')).toBe('rtl');
    expect(detectDirection('Hello שלום')).toBe('ltr');
    expect(detectDirection('123')).toBe('rtl');
    expect(hasRtl('abc')).toBe(false);
    expect(hasRtl('abc א')).toBe(true);
  });

  it('handles empty text', () => {
    expect(toVisual('')).toBe('');
    expect(toVisual('', 'rtl')).toBe('');
  });
});
