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
