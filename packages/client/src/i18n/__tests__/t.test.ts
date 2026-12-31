import { afterEach, describe, expect, it, vi } from 'vitest';
import { direction, language, ltr, t, tc } from '../index.js';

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

describe('ltr', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('leaves the text as it is in English', () => {
    expect(ltr('$ -468.00')).toBe('$ -468.00');
  });

  it('isolates it in Hebrew, so the sign and the symbol stay on the left', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => 'he' });
    vi.stubGlobal('__accounterHebrew', {});
    const hebrew = await import('../index.js');
    expect(hebrew.ltr('$ -468.00')).toBe('\u2066$ -468.00\u2069');
  });
});
