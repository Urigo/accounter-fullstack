import { describe, expect, it } from 'vitest';
import {
  withLabel,
  withLetterText,
  withTableTitle,
  type DocumentSettings,
} from '../settings.js';

/** Dummy data only. */
const reviewed = (): DocumentSettings => ({
  version: 1,
  letter: {
    title: 'מכתב לדוגמה',
    addressee: 'לכבוד\nנמען לדוגמה',
    body: 'נוסח לדוגמה של {{company}}',
    signerName: 'חותם לדוגמה',
    signerTitle: 'מנהל',
    date: '2026-03-01',
    reviewed: true,
  },
  table: { title: 'דוח התאמה למס', labels: { fines: 'קנסות' } },
  signature: { date: '2026-03-01', signatories: [{ name: 'חותם לדוגמה', title: 'מנהל' }] },
});

describe('texts that print on the signed pages', () => {
  it('a changed letter is not reviewed', () => {
    const changed = withLetterText(reviewed(), { body: 'נוסח אחר' });
    expect(changed.letter.reviewed).toBe(false);
    expect(changed.letter.body).toBe('נוסח אחר');
  });

  it('a changed table title is not reviewed', () => {
    const changed = withTableTitle(reviewed(), 'כותרת אחרת');
    expect(changed.letter.reviewed).toBe(false);
    expect(changed.table.title).toBe('כותרת אחרת');
  });

  it('a changed caption is not reviewed, and an emptied one goes back to the standard', () => {
    const changed = withLabel(reviewed(), 'fines', 'קנסות ועיצומים');
    expect(changed.letter.reviewed).toBe(false);
    expect(changed.table.labels).toEqual({ fines: 'קנסות ועיצומים' });
    const emptied = withLabel(reviewed(), 'fines', '  ');
    expect(emptied.letter.reviewed).toBe(false);
    expect(emptied.table.labels).toEqual({});
  });

  it('leaves the settings it was given as they were', () => {
    const settings = reviewed();
    withTableTitle(settings, 'כותרת אחרת');
    withLabel(settings, 'fines', 'אחר');
    expect(settings).toEqual(reviewed());
  });
});
