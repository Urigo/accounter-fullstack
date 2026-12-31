import { describe, expect, it } from 'vitest';
import {
  settingsAnAgentMaySave,
  settingsForAnotherYear,
  starterDocumentSettings,
  validateDocumentSettings,
} from '../settings.helper.js';
import { readySettings } from './document-fixture.js';

describe('validateDocumentSettings', () => {
  it('accepts the starter settings and the ready ones', () => {
    expect(validateDocumentSettings(starterDocumentSettings()).errors).toEqual([]);
    expect(validateDocumentSettings(readySettings()).errors).toEqual([]);
  });

  it('names where a problem is', () => {
    const settings = readySettings() as unknown as Record<string, Record<string, unknown>>;
    settings.letter!.date = '15/03/2026';
    settings.table!.labels = { profit: 'רווח', nothing: 'x' };
    const { errors } = validateDocumentSettings(settings);
    expect(errors.some(error => error.startsWith('letter.date:'))).toBe(true);
    expect(errors.some(error => error.startsWith('table.labels:'))).toBe(true);
  });

  it('refuses a key it does not know', () => {
    expect(validateDocumentSettings({ ...readySettings(), amounts: {} }).settings).toBeNull();
  });
});

describe('starterDocumentSettings', () => {
  it('names the company, the year and the period end through variables only', () => {
    const { letter } = starterDocumentSettings();
    expect(letter.body).toContain('{{company}}');
    expect(letter.body).toContain('{{periodEnd}}');
    expect(`${letter.title}${letter.addressee}${letter.body}`).not.toMatch(/\d{4}/);
    expect(letter.reviewed).toBe(false);
  });
});

describe('settingsForAnotherYear', () => {
  it('copies the text and who signs, not the review or the dates', () => {
    const source = readySettings(2024);
    source.table.labels = { fines: 'קנסות ועיצומים' };
    const copy = settingsForAnotherYear(source);
    expect(copy.letter.body).toBe(source.letter.body);
    expect(copy.letter.signerName).toBe('Example & Co.');
    expect(copy.signature.signatories).toEqual(source.signature.signatories);
    expect(copy.table.labels).toEqual({ fines: 'קנסות ועיצומים' });
    expect(copy.letter.reviewed).toBe(false);
    expect(copy.letter.date).toBeNull();
    expect(copy.signature.date).toBeNull();
    // the source is not changed
    expect(source.letter.reviewed).toBe(true);
  });
});

describe('settingsAnAgentMaySave', () => {
  it('lets an agent send the settings back as they are', () => {
    const stored = readySettings();
    expect(settingsAnAgentMaySave(structuredClone(stored), stored).settings).toEqual(stored);
  });

  it('stores a letter an agent reworded as not reviewed', () => {
    const stored = readySettings();
    const sent = structuredClone(stored);
    sent.letter.body = 'נוסח חדש של {{company}}';
    const result = settingsAnAgentMaySave(sent, stored);
    expect(result.errors).toEqual([]);
    expect(result.settings?.letter.reviewed).toBe(false);
    expect(result.settings?.letter.body).toBe('נוסח חדש של {{company}}');
  });

  it('stores captions or a table title an agent changed as not reviewed', () => {
    const stored = readySettings();
    const captions = structuredClone(stored);
    captions.table.labels = { fines: 'קנסות ועיצומים' };
    expect(settingsAnAgentMaySave(captions, stored).settings?.letter.reviewed).toBe(false);
    const title = structuredClone(stored);
    title.table.title = 'כותרת אחרת';
    expect(settingsAnAgentMaySave(title, stored).settings?.letter.reviewed).toBe(false);
  });

  it('refuses an agent that marks the letter as reviewed', () => {
    const stored = readySettings();
    stored.letter.reviewed = false;
    const sent = structuredClone(stored);
    sent.letter.reviewed = true;
    const unchanged = settingsAnAgentMaySave(sent, stored);
    expect(unchanged.settings).toBeNull();
    expect(unchanged.errors[0]).toContain('letter.reviewed');

    sent.letter.body = 'נוסח אחר';
    const reworded = settingsAnAgentMaySave(sent, stored);
    expect(reworded.settings).toBeNull();
    expect(reworded.errors[0]).toContain('cannot mark the covering letter');
  });

  it('refuses an agent that removes the review of an unchanged letter', () => {
    const stored = readySettings();
    const sent = structuredClone(stored);
    sent.letter.reviewed = false;
    expect(settingsAnAgentMaySave(sent, stored).settings).toBeNull();
  });

  it('refuses an agent that changes who signs or when', () => {
    const stored = readySettings();
    for (const change of [
      (s: typeof stored) => (s.letter.signerName = 'Someone Else'),
      (s: typeof stored) => (s.letter.date = '2026-04-01'),
      (s: typeof stored) => (s.signature.date = '2026-04-01'),
      (s: typeof stored) => s.signature.signatories.push({ name: 'Another', title: 'מנהל' }),
    ]) {
      const sent = structuredClone(stored);
      change(sent);
      const result = settingsAnAgentMaySave(sent, stored);
      expect(result.settings).toBeNull();
      expect(result.errors[0]).toContain('cannot change who signs');
    }
  });

  it('holds a year with no settings to the same rules', () => {
    const first = starterDocumentSettings();
    expect(settingsAnAgentMaySave(first, null).settings).toEqual(first);
    expect(settingsAnAgentMaySave(readySettings(), null).settings).toBeNull();
  });
});
