import { describe, expect, it } from 'vitest';
import { buildDocument } from '../document-builder.helper.js';
import { differsFromFinal, documentId, parseStoredModel } from '../final-model.helper.js';
import { AMOUNTS, documentInput, readySettings } from './document-fixture.js';

describe('the final copy', () => {
  it('reads back what was stored', () => {
    const model = buildDocument(documentInput());
    expect(parseStoredModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('refuses what is not a document', () => {
    expect(parseStoredModel({ version: 2 })).toBeNull();
    expect(parseStoredModel(null)).toBeNull();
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

  it('gives the draft and the final copy two ids', () => {
    expect(documentId('owner', 2025, 'DRAFT')).toBe('owner:2025');
    expect(documentId('owner', 2025, 'FINAL')).toBe('owner:2025:final');
  });
});
