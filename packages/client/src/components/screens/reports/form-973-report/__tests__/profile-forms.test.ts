import { describe, expect, it } from 'vitest';
import { draftToInput, hasChanges, profileToDraft, type ProfileData } from '../profile-forms.js';

const STORED: ProfileData = {
  groupFigures: { groupRevenueBillions: 2, groupEmployees: 400, groupSalaries: null },
  partEBaseline: null,
  competitiveEnterprise: { indirect: true, directOverride: null },
  regulation10: null,
  declaration: { signerName: 'דנה לוי', signerRole: null, signedOn: '2025-06-30' },
  partFInputs: null,
};

describe('profileToDraft', () => {
  it('holds every field as text, an unset one empty, and a yes/no answer as yes or no', () => {
    const draft = profileToDraft(STORED);
    expect(draft.groupFigures).toEqual({
      groupRevenueBillions: '2',
      groupEmployees: '400',
      groupSalaries: '',
    });
    expect(draft.partEBaseline).toEqual({
      israelEmployees: '',
      groupEmployees: '',
      israelSalaries: '',
      groupSalaries: '',
    });
    expect(draft.competitiveEnterprise).toEqual({ indirect: 'yes', directOverride: '' });
    expect(draft.declaration.signedOn).toBe('2025-06-30');
  });

  it('gives an empty draft for a year with no profile', () => {
    const draft = profileToDraft(null);
    expect(Object.values(draft).flatMap(block => Object.values(block)).every(v => v === '')).toBe(
      true,
    );
  });

  it('keeps a stored false as no', () => {
    expect(profileToDraft({ regulation10: { applied: false } }).regulation10.applied).toBe('no');
  });
});

describe('draftToInput', () => {
  const initial = profileToDraft(STORED);

  it('omits every block when nothing changed, so the server keeps them all', () => {
    const result = draftToInput(structuredClone(initial), initial);
    expect(result).toEqual({ ok: true, input: {} });
    expect(hasChanges({})).toBe(false);
  });

  it('sends a changed block whole and leaves the others out', () => {
    const draft = structuredClone(initial);
    draft.groupFigures.groupEmployees = '450';
    const result = draftToInput(draft, initial);
    expect(result).toEqual({
      ok: true,
      input: {
        // the whole block: the fields that were not edited go along, unset ones as null
        groupFigures: { groupRevenueBillions: 2, groupEmployees: 450, groupSalaries: null },
      },
    });
    expect(Object.keys((result as { input: object }).input)).toEqual(['groupFigures']);
  });

  it('sends null for a changed block whose fields are all emptied, so the server clears it', () => {
    const draft = structuredClone(initial);
    draft.declaration = { signerName: '', signerRole: '', signedOn: '' };
    expect(draftToInput(draft, initial)).toEqual({ ok: true, input: { declaration: null } });
  });

  it('sends a block whose fields were all empty and now has one value, with the rest null', () => {
    const draft = structuredClone(initial);
    draft.partFInputs.productionAttribution = '1,000';
    expect(draftToInput(draft, initial)).toEqual({
      ok: true,
      input: { partFInputs: { productionAttribution: 1000, marketingAttribution: null } },
    });
  });

  it('turns yes and no into booleans, and not set into null', () => {
    const draft = structuredClone(initial);
    draft.competitiveEnterprise = { indirect: 'no', directOverride: 'yes' };
    draft.regulation10.applied = 'no';
    expect(draftToInput(draft, initial)).toEqual({
      ok: true,
      input: {
        competitiveEnterprise: { indirect: false, directOverride: true },
        regulation10: { applied: false },
      },
    });
  });

  it('trims the text and stores a blank one as null', () => {
    const draft = structuredClone(initial);
    draft.declaration.signerRole = '  מנכ״לית ';
    draft.declaration.signerName = '   ';
    expect(draftToInput(draft, initial)).toEqual({
      ok: true,
      input: { declaration: { signerName: null, signerRole: 'מנכ״לית', signedOn: '2025-06-30' } },
    });
  });

  it('never sends the cell overrides: they are edited on the sheet', () => {
    const draft = structuredClone(initial);
    draft.groupFigures.groupSalaries = '5';
    const result = draftToInput(draft, initial);
    expect(result.ok && 'cellOverrides' in result.input).toBe(false);
  });

  it('reports each field that cannot be saved, by block and field, and sends nothing', () => {
    const draft = structuredClone(initial);
    draft.groupFigures.groupEmployees = '12,5';
    draft.partEBaseline.israelSalaries = '-3';
    draft.declaration.signedOn = '30/06/2025';
    expect(draftToInput(draft, initial)).toEqual({
      ok: false,
      errors: {
        'groupFigures.groupEmployees': { key: 'errorPlainNumber' },
        'partEBaseline.israelSalaries': { key: 'errorNegative' },
        'declaration.signedOn': { key: 'errorPickDate' },
      },
    });
  });
});
