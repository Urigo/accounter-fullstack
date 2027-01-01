import { afterEach, describe, expect, it, vi } from 'vitest';
import { direction, inOneLine, isolated, language, ltr, t, tc } from '../index.js';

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

describe('isolated', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('leaves the text as it is in English', () => {
    expect(isolated('2010 Accounts payable')).toBe('2010 Accounts payable');
  });

  it('keeps the number before the Latin name in Hebrew', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => 'he' });
    vi.stubGlobal('__accounterHebrew', {});
    const hebrew = await import('../index.js');
    const text = hebrew.isolated('2010 Accounts payable');
    expect(text).toBe('\u20682010 Accounts payable\u2069');
    expect(hebrew.isolated(text)).toBe(text);
  });
});

describe('inOneLine', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('leaves out what is missing', () => {
    expect(inOneLine(['Hotel', null, false, '', undefined, '5 nights'])).toBe('Hotel · 5 nights');
  });

  it('isolates each part in Hebrew, so a number does not change places with a Latin word', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => 'he' });
    vi.stubGlobal('__accounterHebrew', {});
    const hebrew = await import('../index.js');
    const line = hebrew.inOneLine(['Japan', '5 nights']);
    expect(line).toBe('\u2068Japan\u2069 · \u20685 nights\u2069');
    expect(hebrew.inOneLine(['Hotel', line])).toBe(`\u2068Hotel\u2069 · ${line}`);
  });
});
