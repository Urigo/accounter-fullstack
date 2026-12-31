import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createServerTranslator, type ServerDictionary } from '../server-text.js';
import { serverMessages } from './server-messages.js';

const dictionaryDir = join(import.meta.dirname, '..', 'server-he');
const packages = join(import.meta.dirname, '..', '..', '..', '..');

const files = readdirSync(dictionaryDir)
  .filter(name => name.endsWith('.json'))
  .map(name => ({
    name,
    entries: JSON.parse(readFileSync(join(dictionaryDir, name), 'utf8')) as ServerDictionary,
  }));
/** Words the server puts into its messages in ways the test cannot read from the source. */
const FRAGMENTS = 'fragments.json';
const hebrew: ServerDictionary = Object.assign({}, ...files.map(({ entries }) => entries));

const numbers = (text: string): string[] =>
  [...text.matchAll(/\{(\d+)\}/g)].map(([, index]) => index);

/** The text without the marks that keep a value in its own direction. */
const plain = (text: string): string => text.replace(/[\u2068\u2069]/g, '');

describe('Hebrew of the server messages', () => {
  const messages = serverMessages(packages);
  const written = new Set(messages.map(({ template }) => template));

  it('reads the messages from the source', () => {
    expect(written.size).toBeGreaterThan(1500);
    expect(written).toContain('Tax category not found');
  });

  it('covers every message the server can send', () => {
    const missing = messages
      .filter(({ template }) => !(template in hebrew))
      .map(({ template, file }) => `${file}: ${JSON.stringify(template)}`);
    expect(missing).toEqual([]);
  });

  it('holds no message the server no longer sends', () => {
    const keys = files
      .filter(({ name }) => name !== FRAGMENTS)
      .flatMap(({ entries }) => Object.keys(entries));
    expect(keys.filter(template => !written.has(template))).toEqual([]);
  });

  it('has each message in one file only', () => {
    const keys = files.flatMap(({ entries }) => Object.keys(entries));
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });

  it('is written, and uses only the values of the English message', () => {
    const broken = Object.entries(hebrew)
      .filter(
        ([english, text]) =>
          !/[\u05D0-\u05EA]/.test(text) ||
          numbers(text).some(index => !numbers(english).includes(index)),
      )
      .map(([english]) => english);
    expect(broken).toEqual([]);
  });

  it('recognises every message, whatever its values', () => {
    const translate = createServerTranslator(hebrew);
    const unrecognised = messages
      .map(({ template }) => template.replace(/\{(\d+)\}/g, (_, index) => `~${index}~`))
      // On its own or, for the name of a thing (`Charge {0}`), inside another message.
      .filter(
        message => translate(message) === message && translate(`~: ${message}`) === `~: ${message}`,
      );
    expect(unrecognised).toEqual([]);
  });
});

describe('the refusal of a classification change in the locked period', () => {
  const translate = createServerTranslator(hebrew);
  const rest =
    'The change would affect the reports of every year from its first record on, not only the last locked year. To make it anyway: in the annual audit screen, step 8 (Lock Ledger), reopen the ledger with 2024-06-29 as the new lock date and a reason (unlockLedger, which is logged), make the change, then lock the ledger again. Or keep the locked years as they were reported: make the change from the tax year 2025 on (classificationFromYear).';

  it.each([
    ['Business "Acme"', 'sort code', 'עסק "Acme"', 'קוד המיון'],
    ['Tax category "Fees"', 'tax-excluded flag', 'קטגוריית המס', 'מוחרג ממס'],
    ['Sort code 990 (Financing)', 'default IRS code', 'קוד המיון', 'ברירת מחדל'],
    ['Business "Acme"', 'sort code and IRS code', 'עסק "Acme"', 'קוד המיון וקוד 6111'],
  ])('is whole in Hebrew for %s and its %s', (subject, what, hebrewSubject, hebrewWhat) => {
    const translated = plain(
      translate(
        `${subject} is used by ledger records in the locked period (the ledger is locked until 2024-12-31), so its ${what} cannot be changed. ${rest}`,
      ),
    );

    expect(translated).toContain(hebrewSubject);
    expect(translated).toContain(hebrewWhat);
    expect(translated).toContain('2024-06-29');
    expect(translated).toContain('2025');
    // only the names, the mutation and the input field are left in Latin letters
    expect(translated.replace(/"[^"]*"|\(Financing\)|unlockLedger|classificationFromYear/g, '')).not.toMatch(/[A-Za-z]/);
  });

  it('is whole in Hebrew for several businesses', () => {
    const translated = plain(
      translate(
        `Businesses "Acme", "Beta" and 3 more are used by ledger records in the locked period (the ledger is locked until 2024-12-31), so their IRS code cannot be changed. ${rest.replaceAll(' its ', ' their ')}`,
      ),
    );

    expect(translated).toContain('העסקים "Acme", "Beta" ועוד 3');
    expect(translated).toContain('קוד 6111');
    expect(translated.replace(/"[^"]*"|unlockLedger|classificationFromYear/g, '')).not.toMatch(/[A-Za-z]/);
  });
});

describe('the end of a cut list of uniform format warnings', () => {
  const translate = createServerTranslator(hebrew);

  // each warning is translated on its own, and one with too few fixed letters would stay English
  it.each([
    ['And one more charge from before the period', 'ועוד חיוב אחד מלפני התקופה'],
    ['And 3 more charges from before the period', 'ועוד 3 חיובים מלפני התקופה'],
  ])('is in Hebrew on its own: %s', (english, expected) => {
    expect(plain(translate(english))).toBe(expected);
  });
});

describe('the refusal of a settings change in the locked period', () => {
  const translate = createServerTranslator(hebrew);

  it.each([
    ['fines', 'קנסות'],
    ['Gain from sale of foreign securities', 'רווח ממכירת ניירות ערך זרים'],
    ['pension fund expenses', 'הוצאות קרן פנסיה'],
  ])('is whole in Hebrew for the %s setting', (label, hebrewLabel) => {
    const translated = plain(
      translate(
        [
          `The ${label} tax category setting cannot be changed: tax category "Parking fines" has ledger records in the locked period (the ledger is locked until 2024-12-31).`,
          'The reports of the locked years are computed from this setting as it is now, so changing it would change years that were already reported. To keep them as they were reported, leave the setting as it is and change the classification of the tax category itself from a tax year on (classificationFromYear), or choose a tax category that has no ledger records in the locked years.',
        ].join('\n'),
      ),
    );

    expect(translated).toContain(hebrewLabel);
    expect(translated).toContain('"Parking fines"');
    expect(translated).toContain('2024-12-31');
    // only the name and the input field are left in Latin letters
    expect(translated.replace(/"[^"]*"|classificationFromYear/g, '')).not.toMatch(/[A-Za-z]/);
  });
});

describe('createServerTranslator', () => {
  const translate = createServerTranslator({
    'Tax category not found': 'קטגוריית המס לא נמצאה',
    'Failed to {0}': 'הפעולה {0} נכשלה',
    'Failed to book {0} on {1}': 'רישום {0} בתאריך {1} נכשל',
    'Deposit "{0}": {1}': 'פיקדון "{0}": {1}',
    'the sale of {0}': 'המכירה של {0}',
    'Business {0}': 'עסק {0}',
  });

  it('puts the values where the Hebrew wants them, each in its own direction', () => {
    expect(translate('Failed to book ACME on 2026-01-15')).toBe(
      'רישום \u2068ACME\u2069 בתאריך \u20682026-01-15\u2069 נכשל',
    );
  });

  it('prefers the more specific of two messages that fit', () => {
    expect(plain(translate('Failed to book A on B'))).toBe('רישום A בתאריך B נכשל');
    expect(plain(translate('Failed to sync'))).toBe('הפעולה sync נכשלה');
  });

  it('translates a value that is a message or a phrase itself', () => {
    expect(plain(translate('Deposit "12-34": Tax category not found'))).toBe(
      'פיקדון "12-34": קטגוריית המס לא נמצאה',
    );
    expect(plain(translate('Failed to book the sale of 5 units on 2026-01-15'))).toBe(
      'רישום המכירה של 5 units בתאריך 2026-01-15 נכשל',
    );
  });

  it('translates messages joined into one string', () => {
    expect(plain(translate('Tax category not found\nFailed to sync'))).toBe(
      'קטגוריית המס לא נמצאה\nהפעולה sync נכשלה',
    );
    expect(plain(translate('Row 7: Tax category not found'))).toBe('Row 7: קטגוריית המס לא נמצאה');
  });

  it('takes the name of a thing for a value, not for a whole message', () => {
    expect(plain(translate('Failed to book Business ACME on 2026-01-15'))).toBe(
      'רישום עסק ACME בתאריך 2026-01-15 נכשל',
    );
    expect(translate('Business ACME did something new')).toBe('Business ACME did something new');
  });

  it('leaves a message it does not know, and one already in Hebrew, as they are', () => {
    expect(translate('Something else happened: twice')).toBe('Something else happened: twice');
    expect(translate('קטגוריית המס לא נמצאה')).toBe('קטגוריית המס לא נמצאה');
  });
});
