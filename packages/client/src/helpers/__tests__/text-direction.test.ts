import { describe, expect, it } from 'vitest';
import { textDirection } from '../text-direction.js';

describe('textDirection', () => {
  it('is left to right for a text whose only letters are Latin', () => {
    expect(textDirection('Example (UK) Ltd.', 'rtl')).toBe('ltr');
    expect(textDirection('1. Société Exemple', 'rtl')).toBe('ltr');
  });

  it('is right to left for Hebrew, also when it opens with a Latin word or a number', () => {
    expect(textDirection('חברה לדוגמה בע"מ', undefined)).toBe('rtl');
    expect(textDirection('Example Ltd. היא חברה קשורה.', undefined)).toBe('rtl');
    expect(textDirection('2. מזומנים', undefined)).toBe('rtl');
  });

  it('falls back for a text with no letters', () => {
    expect(textDirection('', 'rtl')).toBe('rtl');
    expect(textDirection(null, undefined)).toBeUndefined();
    expect(textDirection('(1,234)', 'rtl')).toBe('rtl');
  });
});
