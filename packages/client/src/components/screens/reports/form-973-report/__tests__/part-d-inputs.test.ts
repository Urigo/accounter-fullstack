import { describe, expect, it } from 'vitest';
import {
  acquisitionErrorKey,
  emptyAcquisition,
  partDInputsChanged,
  partDInputsToDraft,
  partDInputsToInput,
  type PartDInputsDraft,
} from '../part-d-inputs.js';
import { translateMessage } from '../i18n.js';

const ACQUISITION = {
  description: 'רכישת ידע לדוגמה',
  year: 2020,
  amount: 500_000,
  location: 'ISRAEL',
  qualifying: true,
};

describe('partDInputsToDraft', () => {
  it('treats what this year does not store as inherited', () => {
    expect(partDInputsToDraft(null)).toMatchObject({ unrelatedAbroad: '', acquisitionsMode: 'inherit' });
    expect(
      partDInputsToDraft({ unrelatedAbroadQualifying: null, knowledgeAcquisitions: null }),
    ).toMatchObject({ unrelatedAbroad: '', acquisitionsMode: 'inherit' });
  });

  it('reads a stored empty list as "none from this year on", not as inherited', () => {
    expect(partDInputsToDraft({ knowledgeAcquisitions: [] }).acquisitionsMode).toBe('none');
  });

  it('reads a stored list as its rows', () => {
    const draft = partDInputsToDraft({ unrelatedAbroadQualifying: false, knowledgeAcquisitions: [ACQUISITION] });
    expect(draft.unrelatedAbroad).toBe('no');
    expect(draft.acquisitionsMode).toBe('list');
    expect(draft.acquisitions[0]).toMatchObject({ year: '2020', amount: '500000', location: 'ISRAEL' });
  });
});

describe('partDInputsToInput', () => {
  const inherit: PartDInputsDraft = { unrelatedAbroad: '', acquisitionsMode: 'inherit', acquisitions: [] };

  it('clears the block when both members inherit', () => {
    expect(partDInputsToInput(inherit)).toEqual({ ok: true, input: null });
  });

  it('leaves out a member that inherits, so the server inherits it', () => {
    expect(partDInputsToInput({ ...inherit, unrelatedAbroad: 'no' })).toEqual({
      ok: true,
      input: { unrelatedAbroadQualifying: false },
    });
  });

  it('sends an empty list for "none from this year on"', () => {
    expect(partDInputsToInput({ ...inherit, acquisitionsMode: 'none' })).toEqual({
      ok: true,
      input: { knowledgeAcquisitions: [] },
    });
  });

  it('sends the list, with the year of each acquisition', () => {
    const draft: PartDInputsDraft = {
      unrelatedAbroad: 'yes',
      acquisitionsMode: 'list',
      acquisitions: [
        { description: ' ידע ', year: '2021', amount: '1250.5', location: 'ABROAD', qualifying: false },
        { ...emptyAcquisition(), year: '1959', amount: '0' },
      ],
    };
    expect(partDInputsToInput(draft)).toEqual({
      ok: true,
      input: {
        unrelatedAbroadQualifying: true,
        knowledgeAcquisitions: [
          { description: 'ידע', year: 2021, amount: 1250.5, location: 'ABROAD', qualifying: false },
          { year: 1959, amount: 0, location: 'ISRAEL', qualifying: true },
        ],
      },
    });
  });

  it('requires a year from 1959 to 2100 and an amount that is not negative', () => {
    const rows = ['', '1958', '2101', '2020.5', 'abc'].map(year => ({ ...emptyAcquisition(), year, amount: '10' }));
    const result = partDInputsToInput({ unrelatedAbroad: '', acquisitionsMode: 'list', acquisitions: rows });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      for (let index = 0; index < rows.length; index++) {
        expect(translateMessage('en', result.errors[acquisitionErrorKey(index, 'year')])).toBe(
          'A year from 1959 to 2100',
        );
      }
    }
    const negative = partDInputsToInput({
      unrelatedAbroad: '',
      acquisitionsMode: 'list',
      acquisitions: [{ ...emptyAcquisition(), year: '2020', amount: '-5' }],
    });
    expect(negative).toMatchObject({ ok: false, errors: { [acquisitionErrorKey(0, 'amount')]: { key: 'errorNegative' } } });
  });

  it('needs an acquisition in list mode', () => {
    const result = partDInputsToInput({ unrelatedAbroad: '', acquisitionsMode: 'list', acquisitions: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(translateMessage('en', result.errors.acquisitions)).toContain('None from this year on');
      expect(translateMessage('he', result.errors.acquisitions)).toContain('אין, משנה זו ואילך');
    }
  });
});

describe('partDInputsChanged', () => {
  const initial = partDInputsToDraft({ knowledgeAcquisitions: [ACQUISITION] });

  it('is false for the starting state, and for a list typed back as it was', () => {
    expect(partDInputsChanged(initial, initial)).toBe(false);
    expect(partDInputsChanged({ ...initial, acquisitions: initial.acquisitions.map(row => ({ ...row })) }, initial)).toBe(false);
  });

  it('sees an edited row, a switched mode and a changed answer', () => {
    expect(partDInputsChanged({ ...initial, acquisitions: [{ ...initial.acquisitions[0], year: '2019' }] }, initial)).toBe(true);
    expect(partDInputsChanged({ ...initial, acquisitionsMode: 'none' }, initial)).toBe(true);
    expect(partDInputsChanged({ ...initial, unrelatedAbroad: 'yes' }, initial)).toBe(true);
  });

  it('ignores a list that is not used', () => {
    const inheriting = partDInputsToDraft(null);
    expect(partDInputsChanged({ ...inheriting, acquisitions: [emptyAcquisition()] }, inheriting)).toBe(false);
  });
});
