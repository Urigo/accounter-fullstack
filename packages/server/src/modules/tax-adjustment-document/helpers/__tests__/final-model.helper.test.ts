import { describe, expect, it } from 'vitest';
import { buildDocument } from '../document-builder.helper.js';
import {
  differsFromFinal,
  documentId,
  finalizeConflict,
  parseStoredModel,
  printedContentOf,
} from '../final-model.helper.js';
import { AMOUNTS, documentInput, NO_AMOUNTS, readySettings } from './document-fixture.js';

describe('the final copy', () => {
  it('reads back what was stored', () => {
    const model = buildDocument(documentInput());
    expect(parseStoredModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('refuses what is not a document', () => {
    expect(parseStoredModel({ version: 2 })).toBeNull();
    expect(parseStoredModel(null)).toBeNull();
  });

  it('keeps a loss year finalized before the baskets were printed apart as it was stored', () => {
    const line = (key: string, kind: string, label: string, shown: number | null) => ({
      key,
      kind,
      label,
      figure: shown === null ? null : { exact: shown, shown, text: String(shown) },
    });
    const live = buildDocument(
      documentInput({ amounts: { ...NO_AMOUNTS, profitBeforeTax: -500, taxableIncome: -500 } }),
    );
    // version 1, as it was stored then: a split captioned as income, and nothing carried forward
    const stored = JSON.parse(JSON.stringify(live));
    stored.table.rows = [
      line('profit', 'opening', 'הפסד לפי דוח רווח והפסד', -500),
      line('taxableIncome', 'total', 'הפסד לצורכי מס', -500),
      line('splitHeading', 'heading', 'ההכנסה החייבת מורכבת מ:', null),
      line('incomeAtTaxRate', 'split', 'הכנסה חייבת בשיעור מס של 23%', -500),
    ];
    const final = parseStoredModel(stored)!;
    expect(final).toEqual(stored);
    expect(printedContentOf(final).table.rows).toHaveLength(4);
    expect(differsFromFinal(live, final)).toBe(true);
    // and a copy with the new rows reads back too
    expect(parseStoredModel(JSON.parse(JSON.stringify(live)))).toEqual(live);
  });

  it('does not differ when only the checks or the agorot moved', () => {
    const final = buildDocument(documentInput());
    const live = buildDocument(
      documentInput({
        amounts: { ...AMOUNTS, fines: 1500.05, taxableIncome: AMOUNTS.taxableIncome + 0.05 },
        warnings: ['A warning of the tax report.'],
      }),
    );
    expect(differsFromFinal(live, final)).toBe(false);
  });

  it('differs when a printed figure, the letter or who signs changed', () => {
    const final = buildDocument(documentInput());
    const figure = buildDocument(
      documentInput({
        amounts: { ...AMOUNTS, fines: 2500, taxableIncome: AMOUNTS.taxableIncome + 1000 },
      }),
    );
    expect(differsFromFinal(figure, final)).toBe(true);

    const reworded = readySettings();
    reworded.letter.body = 'נוסח אחר';
    expect(differsFromFinal(buildDocument(documentInput({ settings: reworded })), final)).toBe(
      true,
    );

    const resigned = readySettings();
    resigned.signature.signatories = [{ name: 'Noa Sample', title: 'מנהל' }];
    expect(differsFromFinal(buildDocument(documentInput({ settings: resigned })), final)).toBe(
      true,
    );
  });

  it('keeps a copy finalized before the donations row as it was stored', () => {
    // a year with donations as it was computed then: no row, and a taxable income without them
    const stored = JSON.parse(JSON.stringify(buildDocument(documentInput())));
    const final = parseStoredModel(stored)!;
    expect(final).toEqual(stored);
    expect(final.table.rows.map(row => row.key)).not.toContain('donations');

    const live = buildDocument(documentInput({
 amounts: { ...AMOUNTS, donations: 700, taxableIncome: AMOUNTS.taxableIncome + 700 },
 }));
    expect(live.table.rows.map(row => row.key)).toContain('donations');
    expect(differsFromFinal(live, final)).toBe(true);
    // and in a year without donations nothing printed changed
    expect(differsFromFinal(buildDocument(documentInput()), final)).toBe(false);
  });

  describe('finalized when a half was rounded another way', () => {
    // 1,000.50 with a fine of 0.50: 1,001 and nothing, or 1,000 and 1, beside 1,001
    const live = buildDocument(
      documentInput({
        amounts: { ...NO_AMOUNTS, profitBeforeTax: 1000.5, fines: 0.5, taxableIncome: 1001 },
      }),
    );
    const final = structuredClone(live);
    const { rows } = final.table;
    rows[0]!.figure = { ...rows[0]!.figure!, shown: 1000, text: '1,000' };
    const fine = { exact: 0.5, shown: 1, text: '1' };
    rows.splice(
      1,
      0,
      { key: 'addHeading', kind: 'heading', label: 'Added', figure: null },
      { key: 'fines', kind: 'item', label: 'Fines', figure: fine },
      { key: 'addTotal', kind: 'subtotal', label: 'Total added', figure: fine },
    );

    it('does not differ, also by a row that then printed a shekel', () => {
      expect(live.table.rows.map(row => [row.key, row.figure?.shown])).toEqual([
        ['profit', 1001],
        ['taxableIncome', 1001],
        ['splitHeading', undefined],
        ['incomeAtTaxRate', 1001],
      ]);
      expect(differsFromFinal(live, final)).toBe(false);
      expect(differsFromFinal(final, live)).toBe(false);
    });

    it('differs when the amount beside the other shekel is another one', () => {
      const changed = structuredClone(final);
      changed.table.rows[0]!.figure!.exact = 1000.4;
      expect(differsFromFinal(live, changed)).toBe(true);
    });
  });

  it('gives the draft and the final copy two ids', () => {
    expect(documentId('owner', 2025, 'DRAFT')).toBe('owner:2025');
    expect(documentId('owner', 2025, 'FINAL')).toBe('owner:2025:final');
  });
});

describe('finalizeConflict', () => {
  const read = { settings: { version: 1, letter: { body: 'א' } }, finalId: null };

  it('finds none when the year is as it was read', () => {
    expect(finalizeConflict(read, structuredClone(read))).toBeNull();
    const replaced = { ...read, finalId: '00000000-0000-0000-0000-00000000000a' };
    expect(finalizeConflict(replaced, structuredClone(replaced))).toBeNull();
  });

  it('refuses settings that were changed meanwhile', () => {
    const locked = { settings: { version: 1, letter: { body: 'ב' } }, finalId: null };
    expect(finalizeConflict(read, locked)).toBe('settings');
  });

  it('refuses a year another request finalized meanwhile, the first time and a later one', () => {
    const first = { ...read, finalId: '00000000-0000-0000-0000-00000000000a' };
    expect(finalizeConflict(read, first)).toBe('finalized');
    const second = { ...read, finalId: '00000000-0000-0000-0000-00000000000b' };
    expect(finalizeConflict(first, second)).toBe('finalized');
  });
});
