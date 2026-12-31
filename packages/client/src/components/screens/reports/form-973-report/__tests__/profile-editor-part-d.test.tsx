import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileEditorForm } from '../profile-editor.js';
import type { EffectivePartDInputs, StoredPartDInputs } from '../part-d-inputs.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { buttonByText, click, typeInto } from './dom.js';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

// invented acquisitions
const ACQUISITION = {
  description: 'רכישת ידע לדוגמה',
  year: 2021,
  amount: 400_000,
  location: 'ISRAEL',
  qualifying: true,
};

function renderForm(
  partDInputs: StoredPartDInputs = null,
  effectivePartDInputs: EffectivePartDInputs | null = null,
) {
  const onSave = vi.fn();
  return render(
    <ProfileEditorForm
      profile={{ partDInputs }}
      effectivePartDInputs={effectivePartDInputs}
      rndTaxCategories={[
        { id: 'tc-tools', name: 'R&D Tools' },
        { id: 'tc-subs', name: 'Foreign Development Subcontracts' },
      ]}
      year={2024}
      saving={false}
      onSave={onSave}
      onCancel={vi.fn()}
    />,
  ).then(el => ({ el, onSave }));
}

const input = (el: HTMLElement, id: string) => el.querySelector(`input[id="${id}"]`) as HTMLInputElement;
const mode = (el: HTMLElement) =>
  byTestId(el, 'field-partDInputs.acquisitions').querySelector('[role="radiogroup"] [aria-checked="true"]')
    ?.textContent;

describe('the Part D inputs of the profile editor', () => {
  it('starts inheriting, and shows what is inherited and from which year', async () => {
    const { el } = await renderForm(null, {
      unrelatedAbroadQualifying: false,
      unrelatedAbroadQualifyingYear: 2022,
      knowledgeAcquisitions: [ACQUISITION],
      knowledgeAcquisitionsYear: 2023,
    });
    const unrelated = byTestId(el, 'field-partDInputs.unrelatedAbroad');
    expect(unrelated.querySelector('[aria-checked="true"]')?.textContent).toBe('Inherit');
    expect(byTestId(el, 'unrelated-abroad-note').textContent).toBe('In force: no, from 2022.');
    expect(mode(el)).toBe('Inherit');
    expect(byTestId(el, 'acquisitions-note').textContent).toBe(
      'In force: 1 acquisition, from 2023.',
    );
    expect(buttonByText(el, 'Save profile').disabled).toBe(true);
  });

  it('says the default applies when no year states the answer', async () => {
    const { el } = await renderForm();
    expect(byTestId(el, 'unrelated-abroad-note').textContent).toContain('the default');
    expect(byTestId(el, 'acquisitions-note').textContent).toBe('No year up to this one lists acquisitions.');
  });

  it('saves the tri-state answer alone, leaving the acquisitions to inherit', async () => {
    const { el, onSave } = await renderForm();
    await click(buttonByText(byTestId(el, 'field-partDInputs.unrelatedAbroad'), 'No'));
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({ partDInputs: { unrelatedAbroadQualifying: false } });
  });

  it('stores an empty list for "none from this year on", which stops the inheritance', async () => {
    const { el, onSave } = await renderForm(null, {
      knowledgeAcquisitions: [ACQUISITION],
      knowledgeAcquisitionsYear: 2023,
    });
    await click(buttonByText(byTestId(el, 'field-partDInputs.acquisitions'), 'None from this year on'));
    expect(byTestId(el, 'acquisitions-note').textContent).toContain('An earlier year’s list stops applying');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({ partDInputs: { knowledgeAcquisitions: [] } });
  });

  it('clears the block when a stored answer goes back to inherit', async () => {
    const { el, onSave } = await renderForm({ unrelatedAbroadQualifying: true, knowledgeAcquisitions: null });
    expect(byTestId(el, 'unrelated-abroad-note').textContent).toContain('Saved for 2024');
    await click(buttonByText(byTestId(el, 'field-partDInputs.unrelatedAbroad'), 'Inherit'));
    expect(byTestId(el, 'unrelated-abroad-note').textContent).toContain('removes 2024’s answer');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({ partDInputs: null });
  });

  it('edits the list, each acquisition with its year, and sends the whole list', async () => {
    const { el, onSave } = await renderForm({ knowledgeAcquisitions: [ACQUISITION] });
    expect(mode(el)).toBe('List');
    expect(input(el, 'acq-0-year').value).toBe('2021');
    await click(buttonByText(el, 'Add acquisition'));
    await typeInto(input(el, 'acq-1-year'), '2023');
    await typeInto(input(el, 'acq-1-amount'), '90,000'.replace(',', ''));
    await typeInto(input(el, 'acq-1-description'), 'ידע נוסף');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      partDInputs: {
        knowledgeAcquisitions: [
          ACQUISITION,
          { description: 'ידע נוסף', year: 2023, amount: 90_000, location: 'ISRAEL', qualifying: true },
        ],
      },
    });
  });

  it('asks for the year of an acquisition, from 1959 to 2100, and sends nothing without it', async () => {
    const { el, onSave } = await renderForm();
    await click(buttonByText(byTestId(el, 'field-partDInputs.acquisitions'), 'List'));
    await typeInto(input(el, 'acq-0-amount'), '1000');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).not.toHaveBeenCalled();
    expect(byTestId(el, 'acquisition-0').textContent).toContain('A year from 1959 to 2100');
    await typeInto(input(el, 'acq-0-year'), '1958');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).not.toHaveBeenCalled();
    await typeInto(input(el, 'acq-0-year'), '1959');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      partDInputs: {
        knowledgeAcquisitions: [{ year: 1959, amount: 1000, location: 'ISRAEL', qualifying: true }],
      },
    });
  });

  it('starts the list from the one in force when switching from inherit, and can start empty', async () => {
    const { el, onSave } = await renderForm(null, {
      knowledgeAcquisitions: [ACQUISITION, { ...ACQUISITION, year: 2022 }],
      knowledgeAcquisitionsYear: 2023,
    });
    await click(buttonByText(byTestId(el, 'field-partDInputs.acquisitions'), 'List'));
    expect(input(el, 'acq-0-year').value).toBe('2021');
    expect(input(el, 'acq-1-year').value).toBe('2022');
    expect(byTestId(el, 'acquisitions-prefilled-note').textContent).toContain('from 2023');
    // saving as is stores the inherited list as this year's own
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      partDInputs: { knowledgeAcquisitions: [ACQUISITION, { ...ACQUISITION, year: 2022 }] },
    });
    // start empty: one blank row
    await click(byTestId(el, 'start-empty-acquisitions'));
    expect(input(el, 'acq-0-year').value).toBe('');
    expect(el.querySelector('[data-testid="acquisition-1"]')).toBeNull();
    // the copy button brings the list in force back
    await click(byTestId(el, 'copy-inherited-acquisitions'));
    expect(input(el, 'acq-1-year').value).toBe('2022');
    await click(buttonByText(el, 'Remove'));
    expect(el.querySelector('[data-testid="acquisition-1"]')).toBeNull();
  });

  it('keeps the rows already typed when the mode is switched away and back', async () => {
    const { el } = await renderForm(null, {
      knowledgeAcquisitions: [ACQUISITION],
      knowledgeAcquisitionsYear: 2023,
    });
    const field = byTestId(el, 'field-partDInputs.acquisitions');
    await click(buttonByText(field, 'List'));
    await typeInto(input(el, 'acq-0-year'), '2020');
    await click(buttonByText(field, 'None from this year on'));
    await click(buttonByText(field, 'List'));
    expect(input(el, 'acq-0-year').value).toBe('2020');
  });

  it('starts from one blank row when nothing is in force, or this year says none', async () => {
    const { el } = await renderForm(
      { knowledgeAcquisitions: [] },
      { knowledgeAcquisitions: [], knowledgeAcquisitionsYear: 2024 },
    );
    expect(mode(el)).toBe('None from this year on');
    await click(buttonByText(byTestId(el, 'field-partDInputs.acquisitions'), 'List'));
    expect(input(el, 'acq-0-year').value).toBe('');
    expect(el.querySelector('[data-testid="acquisition-1"]')).toBeNull();
  });

  it('saves the tax categories of R&D tools used in Israel, starting from the list in force', async () => {
    const { el, onSave } = await renderForm(null, {
      knowledgeAcquisitions: [],
      toolsInIsraelTaxCategoryIds: ['tc-tools'],
      toolsInIsraelTaxCategoryIdsYear: 2022,
    });
    const tools = byTestId(el, 'field-partDInputs.tools');
    expect(byTestId(el, 'tools-note').textContent).toBe('In force: 1 tax category, from 2022.');
    await click(buttonByText(tools, 'List'));
    const tick = (id: string) => byTestId(el, `tools-option-${id}`);
    expect(tick('tc-tools').getAttribute('aria-checked')).toBe('true');
    expect(tick('tc-subs').getAttribute('aria-checked')).toBe('false');
    await click(tick('tc-subs'));
    await click(buttonByText(el, 'Save profile'));
    expect(onSave.mock.calls[0][0]).toEqual({
      partDInputs: { toolsInIsraelTaxCategoryIds: ['tc-tools', 'tc-subs'] },
    });
  });

  it('stops the inherited tools list with "None from this year on"', async () => {
    const { el, onSave } = await renderForm();
    await click(buttonByText(byTestId(el, 'field-partDInputs.tools'), 'None from this year on'));
    await click(buttonByText(el, 'Save profile'));
    expect(onSave.mock.calls[0][0]).toEqual({ partDInputs: { toolsInIsraelTaxCategoryIds: [] } });
  });

  it('keeps the other blocks out of the input when only Part D changes', async () => {
    const { el, onSave } = await renderForm();
    await click(buttonByText(byTestId(el, 'field-partDInputs.unrelatedAbroad'), 'Yes'));
    await click(buttonByText(el, 'Save profile'));
    expect(Object.keys(onSave.mock.calls[0][0])).toEqual(['partDInputs']);
  });
});
