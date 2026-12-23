import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dictionaryScript, loaderScript } from '../../hebrew-dictionary.js';

const directory = path.resolve(import.meta.dirname, '../i18n/he');
const page = globalThis as { __accounterHebrew?: Record<string, string> };

afterEach(() => {
  delete page.__accounterHebrew;
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
  vi.restoreAllMocks();
  vi.resetModules();
});

/** The script as the browser runs it. */
function run(script: string): void {
  // eslint-disable-next-line no-new-func, sonarjs/code-eval -- the script under test
  new Function(script)();
}

describe('the Hebrew dictionary script', () => {
  it('holds every file of the folder', () => {
    run(dictionaryScript(directory));
    for (const file of ['shell.json', 'payroll.json']) {
      const entries = JSON.parse(readFileSync(path.join(directory, file), 'utf8'));
      expect(page.__accounterHebrew).toMatchObject(entries);
    }
  });

  it('turns the app Hebrew and right-to-left', async () => {
    localStorage.setItem('accounter-lang', 'he');
    run(dictionaryScript(directory));
    vi.resetModules();
    const { direction, language, t } = await import('../i18n/index.js');
    expect(language).toBe('he');
    expect(direction).toBe('rtl');
    expect(document.documentElement.dir).toBe('rtl');
    expect(t('Save')).toBe('שמירה');
  });

  it('leaves the app in English when it did not load', async () => {
    localStorage.setItem('accounter-lang', 'he');
    vi.resetModules();
    const { direction, language, t } = await import('../i18n/index.js');
    expect(language).toBe('en');
    expect(direction).toBe('ltr');
    expect(t('Save')).toBe('Save');
  });
});

describe('dates in Hebrew', () => {
  it('spell out the month in Hebrew, and keep digits as dd/MM/yyyy', async () => {
    localStorage.setItem('accounter-lang', 'he');
    run(dictionaryScript(directory));
    vi.resetModules();
    const { dateLocale, numericDateLocale } = await import('../i18n/index.js');
    const { formatLongDate, formatMonthYear } = await import('../helpers/dates.js');
    const day = new Date(2026, 9, 5);
    expect(formatMonthYear(day, 'long')).toBe('אוקטובר 2026');
    expect(formatLongDate(day)).toBe('5 באוקטובר 2026');
    expect(day.toLocaleDateString(dateLocale, { weekday: 'long' })).toBe('יום שני');
    expect(day.toLocaleDateString(numericDateLocale)).toBe('05/10/2026');
  });
});

describe('dates in English', () => {
  it('read as they did', async () => {
    const { formatLongDate, formatMonthYear } = await import('../helpers/dates.js');
    const day = new Date(2026, 9, 5);
    expect(formatMonthYear(day)).toBe('Oct 2026');
    expect(formatMonthYear(day, 'long')).toBe('October 2026');
    expect(formatMonthYear(day, 'compact')).toBe("Oct '26");
    // The order of day and month is the reader's own region's.
    expect(formatLongDate(day)).toMatch(/^(October 5, 2026|5 October 2026)$/);
  });
});

describe('the page script that loads it', () => {
  const script = loaderScript('/assets/he-1234.js');

  it('writes the tag in Hebrew', () => {
    const write = vi.spyOn(document, 'write').mockImplementation(() => undefined);
    localStorage.setItem('accounter-lang', 'he');
    run(script);
    expect(write).toHaveBeenCalledExactlyOnceWith('<script src="/assets/he-1234.js"></script>');
  });

  it('loads nothing in English', () => {
    const write = vi.spyOn(document, 'write').mockImplementation(() => undefined);
    run(script);
    expect(write).not.toHaveBeenCalled();
  });
});
