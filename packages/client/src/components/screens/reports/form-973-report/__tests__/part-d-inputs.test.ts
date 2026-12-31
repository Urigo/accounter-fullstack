import { describe, expect, it } from 'vitest';
import {
  acquisitionErrorKey,
  emptyAcquisition,
  partDInputsChanged,
  partDInputsToDraft,
  partDInputsToInput,
  toolsNote,
  toolsOnSwitchToList,
  toolsOptions,
  type PartDInputsDraft,
} from '../part-d-inputs.js';
import { rndToolsTaxCategoryOptions } from '../parts-bcd.js';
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
  const inherit: PartDInputsDraft = {
    unrelatedAbroad: '',
    acquisitionsMode: 'inherit',
    acquisitions: [],
    toolsMode: 'inherit',
    tools: [],
  };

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
      ...inherit,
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
    const result = partDInputsToInput({ ...inherit, acquisitionsMode: 'list', acquisitions: rows });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      for (let index = 0; index < rows.length; index++) {
        expect(translateMessage('en', result.errors[acquisitionErrorKey(index, 'year')])).toBe(
          'A year from 1959 to 2100',
        );
      }
    }
    const negative = partDInputsToInput({
      ...inherit,
      acquisitionsMode: 'list',
      acquisitions: [{ ...emptyAcquisition(), year: '2020', amount: '-5' }],
    });
    expect(negative).toMatchObject({ ok: false, errors: { [acquisitionErrorKey(0, 'amount')]: { key: 'errorNegative' } } });
  });

  it('needs an acquisition in list mode', () => {
    const result = partDInputsToInput({ ...inherit, acquisitionsMode: 'list', acquisitions: [] });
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

describe('the tax categories of R&D tools used in Israel', () => {
  const inherit = partDInputsToDraft(null);

  it('starts as inherit, none or the stored list', () => {
    expect(inherit).toMatchObject({ toolsMode: 'inherit', tools: [] });
    expect(partDInputsToDraft({ toolsInIsraelTaxCategoryIds: [] }).toolsMode).toBe('none');
    expect(partDInputsToDraft({ toolsInIsraelTaxCategoryIds: ['tc-1'] })).toMatchObject({
      toolsMode: 'list',
      tools: ['tc-1'],
    });
  });

  it('leaves the member out when it inherits, stores an empty list for none, and the ids of a list', () => {
    expect(partDInputsToInput(inherit)).toEqual({ ok: true, input: null });
    expect(partDInputsToInput({ ...inherit, toolsMode: 'none' })).toEqual({
      ok: true,
      input: { toolsInIsraelTaxCategoryIds: [] },
    });
    expect(partDInputsToInput({ ...inherit, toolsMode: 'list', tools: ['tc-1', 'tc-2'] })).toEqual({
      ok: true,
      input: { toolsInIsraelTaxCategoryIds: ['tc-1', 'tc-2'] },
    });
  });

  it('asks for a tax category in list mode', () => {
    const result = partDInputsToInput({ ...inherit, toolsMode: 'list' });
    expect(result.ok).toBe(false);
    expect(!result.ok && translateMessage('en', result.errors.tools)).toContain('Tick a tax category');
  });

  it('counts a change of the mode or of the ticked categories, whatever their order', () => {
    const initial = partDInputsToDraft({ toolsInIsraelTaxCategoryIds: ['tc-1', 'tc-2'] });
    expect(partDInputsChanged({ ...initial, tools: ['tc-2', 'tc-1'] }, initial)).toBe(false);
    expect(partDInputsChanged({ ...initial, tools: ['tc-1'] }, initial)).toBe(true);
    expect(partDInputsChanged({ ...initial, toolsMode: 'none' }, initial)).toBe(true);
    // a list kept while another mode is chosen does not count
    expect(partDInputsChanged({ ...inherit, tools: ['tc-1'] }, inherit)).toBe(false);
  });

  it('starts the list from the one in force, and offers its categories next to those of the books', () => {
    const effective = {
      knowledgeAcquisitions: [],
      toolsInIsraelTaxCategoryIds: ['tc-gone'],
      toolsInIsraelTaxCategoryIdsYear: 2022,
    };
    expect(toolsOnSwitchToList(inherit, effective)).toEqual(['tc-gone']);
    expect(toolsOnSwitchToList({ ...inherit, tools: ['tc-1'] }, effective)).toEqual(['tc-1']);
    expect(toolsOptions([{ id: 'tc-1', name: 'R&D Tools' }], inherit, effective)).toEqual([
      { id: 'tc-1', name: 'R&D Tools' },
      { id: 'tc-gone', name: null },
    ]);
    expect(translateMessage('en', toolsNote(effective))).toBe('In force: 1 tax category, from 2022.');
    expect(translateMessage('en', toolsNote(null))).toContain('No year up to this one');
  });

  it('offers the R&D tax categories of the classification table once each, without salaries', () => {
    expect(
      rndToolsTaxCategoryOptions([
        { taxCategoryId: 'tc-2', taxCategoryName: 'R&D Tools', sortCode: 922 },
        { taxCategoryId: 'tc-1', taxCategoryName: 'Dev subcontractors', sortCode: 924 },
        { taxCategoryId: 'tc-2', taxCategoryName: 'R&D Tools', sortCode: 922 },
        { taxCategoryId: 'tc-3', taxCategoryName: 'Salary expenses', sortCode: 930 },
      ]),
    ).toEqual([
      { id: 'tc-1', name: 'Dev subcontractors' },
      { id: 'tc-2', name: 'R&D Tools' },
    ]);
  });
});
