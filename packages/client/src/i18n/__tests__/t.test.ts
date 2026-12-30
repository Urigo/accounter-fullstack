import { describe, expect, it } from 'vitest';
import { direction, language, t, tc } from '../index.js';

// Tests run in English, the default: `t` then hands the sentence back, with its values filled in.
describe('t', () => {
  it('is English and left-to-right by default', () => {
    expect(language).toBe('en');
    expect(direction).toBe('ltr');
  });

  it('returns the sentence itself', () => {
    expect(t('Manage charges')).toBe('Manage charges');
  });

  it('fills in values', () => {
    expect(t('Showing {shown} of {total} charges', { shown: 2, total: 42 })).toBe(
      'Showing 2 of 42 charges',
    );
  });

  it('leaves a placeholder with no value as it is', () => {
    expect(t('Page {page} of {pages}', { page: 1 })).toBe('Page 1 of {pages}');
  });
});

describe('tc', () => {
  it('returns the English word, whatever the context', () => {
    expect(tc('action', 'Open')).toBe('Open');
    expect(tc('pay', 'Rate: {rate}', { rate: 3 })).toBe('Rate: 3');
  });
});
