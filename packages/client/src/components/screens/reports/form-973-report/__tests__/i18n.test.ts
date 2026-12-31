import { describe, expect, it } from 'vitest';
import { LABELS, t, translateMessage, type LabelKey } from '../i18n.js';
import { PROFILE_BLOCKS } from '../profile-forms.js';

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

describe('form 973 profile labels', () => {
  const entries = Object.entries(LABELS) as [LabelKey, { en: string; he: string }][];

  it.each(entries)('%s has non-empty English and Hebrew text', (_key, label) => {
    expect(label.en.trim()).not.toBe('');
    expect(label.he.trim()).not.toBe('');
    expect(label.he).toMatch(/[֐-׿]/);
  });

  it.each(entries)('%s uses the same placeholders in both languages', (_key, label) => {
    expect(placeholders(label.he)).toEqual(placeholders(label.en));
  });

  it('names every block and field of the profile in both languages', () => {
    for (const block of PROFILE_BLOCKS) {
      expect(LABELS[block.title]).toBeDefined();
      expect(LABELS[block.description]).toBeDefined();
      for (const field of block.fields) {
        expect(LABELS[field.label]).toBeDefined();
        if (field.hint) {
          expect(LABELS[field.hint]).toBeDefined();
        }
      }
    }
  });
});

describe('t', () => {
  it('returns the label in the requested language and fills placeholders', () => {
    expect(t('en', 'dialogTitle', { year: 2024 })).toBe('Form 973 profile, 2024');
    expect(t('he', 'dialogTitle', { year: 2024 })).toBe('פרופיל טופס 973 לשנת 2024');
  });

  it('leaves placeholders without a value untouched', () => {
    expect(t('en', 'acquisitionN')).toBe('Acquisition {n}');
  });

  it('translates a message', () => {
    const message = { key: 'errorAcquisitionYear', params: { min: 1959, max: 2100 } } as const;
    expect(translateMessage('en', message)).toBe('A year from 1959 to 2100');
    expect(translateMessage('he', message)).toBe('שנה מ-1959 עד 2100');
  });
});
