import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileEditorDialog, ProfileEditorForm } from '../profile-editor.js';
import type { ProfileData } from '../profile-forms.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { buttonByText, click, typeInto } from './dom.js';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const STORED: ProfileData = {
  groupFigures: { groupRevenueBillions: 2, groupEmployees: 400, groupSalaries: null },
  competitiveEnterprise: { indirect: true, directOverride: null },
  declaration: { signerName: 'דנה לוי', signerRole: 'מנהלת כספים', signedOn: '2025-06-30' },
};

function renderForm(profile: ProfileData = STORED, over: { saving?: boolean } = {}) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  return render(
    <ProfileEditorForm
      profile={profile}
      year={2024}
      saving={over.saving ?? false}
      onSave={onSave}
      onCancel={onCancel}
    />,
  ).then(el => ({ el, onSave, onCancel }));
}

const INHERITED = {
  sourceYear: 2022,
  values: {
    israelEmployees: 120,
    groupEmployees: 340,
    israelSalaries: 9_100_000,
    groupSalaries: 25_400_000,
  },
};

const field = (el: HTMLElement, id: string) =>
  el.querySelector(`input[id="${id}"]`) as HTMLInputElement;

describe('ProfileEditorForm', () => {
  it('shows the stored blocks, and an empty one for a block with nothing stored', async () => {
    const { el } = await renderForm();
    expect(field(el, 'groupFigures.groupRevenueBillions').value).toBe('2');
    expect(field(el, 'groupFigures.groupEmployees').value).toBe('400');
    expect(field(el, 'groupFigures.groupSalaries').value).toBe('');
    expect(field(el, 'partEBaseline.israelEmployees').value).toBe('');
    expect(field(el, 'declaration.signerName').value).toBe('דנה לוי');
    expect(field(el, 'declaration.signedOn').value).toBe('2025-06-30');
    const indirect = byTestId(el, 'field-competitiveEnterprise.indirect');
    expect(indirect.querySelector('[aria-checked="true"]')?.textContent).toBe('Yes');
  });

  it('cannot save until something changes', async () => {
    const { el, onSave } = await renderForm();
    expect(buttonByText(el, 'Save profile').disabled).toBe(true);
    await typeInto(field(el, 'groupFigures.groupEmployees'), '450');
    expect(buttonByText(el, 'Save profile').disabled).toBe(false);
    // typing the stored value back is no change
    await typeInto(field(el, 'groupFigures.groupEmployees'), '400');
    expect(buttonByText(el, 'Save profile').disabled).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('sends only the block that changed, whole: the others are omitted so the server keeps them', async () => {
    const { el, onSave } = await renderForm();
    await typeInto(field(el, 'groupFigures.groupEmployees'), '450');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      groupFigures: { groupRevenueBillions: 2, groupEmployees: 450, groupSalaries: null },
    });
    const sent = onSave.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(sent)).toEqual(['groupFigures']);
    expect('cellOverrides' in sent).toBe(false);
  });

  it('sends null for a block whose fields are all emptied, so the server clears it', async () => {
    const { el, onSave } = await renderForm();
    await typeInto(field(el, 'declaration.signerName'), '');
    await typeInto(field(el, 'declaration.signerRole'), '');
    await typeInto(field(el, 'declaration.signedOn'), '');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({ declaration: null });
  });

  it('sends a yes/no answer as a boolean, and clears one with Not set', async () => {
    const { el, onSave } = await renderForm();
    const regulation = byTestId(el, 'field-regulation10.applied');
    await click(buttonByText(regulation, 'No'));
    await click(buttonByText(byTestId(el, 'field-competitiveEnterprise.indirect'), 'Not set'));
    await click(buttonByText(byTestId(el, 'field-competitiveEnterprise.directOverride'), 'Yes'));
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      competitiveEnterprise: { indirect: null, directOverride: true },
      regulation10: { applied: false },
    });
  });

  it('saves a block that had nothing stored once a value is typed, the rest of it null', async () => {
    const { el, onSave } = await renderForm();
    await typeInto(field(el, 'partEBaseline.israelSalaries'), '1,200,000');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      partEBaseline: {
        israelEmployees: null,
        groupEmployees: null,
        israelSalaries: 1_200_000,
        groupSalaries: null,
      },
    });
  });

  it('shows what is wrong with a field and sends nothing', async () => {
    const { el, onSave } = await renderForm();
    await typeInto(field(el, 'groupFigures.groupSalaries'), '-5');
    await typeInto(field(el, 'partFInputs.productionAttribution'), '1e3');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).not.toHaveBeenCalled();
    expect(byTestId(el, 'field-groupFigures.groupSalaries').textContent).toContain(
      'Must not be negative',
    );
    expect(byTestId(el, 'field-partFInputs.productionAttribution').textContent).toContain(
      'Enter a plain number',
    );
    // fixing a field takes its message away
    await typeInto(field(el, 'groupFigures.groupSalaries'), '5');
    expect(byTestId(el, 'field-groupFigures.groupSalaries').querySelector('[role="alert"]')).toBeNull();
  });

  it('cancels, and locks the fields while it saves', async () => {
    const { el, onCancel } = await renderForm();
    await click(buttonByText(el, 'Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    cleanup();

    const saving = await renderForm(STORED, { saving: true });
    expect(saving.el.querySelector('fieldset')?.disabled).toBe(true);
    expect(buttonByText(saving.el, 'Save profile').disabled).toBe(true);
  });
});

describe('ProfileEditorForm in a year that inherits its Part E baseline', () => {
  const renderInheriting = () => {
    const onSave = vi.fn();
    return render(
      <ProfileEditorForm
        profile={STORED}
        effectiveBaseline={INHERITED}
        year={2024}
        saving={false}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    ).then(el => ({ el, onSave }));
  };

  it('prefills the baseline with the inherited figures and names the year they come from', async () => {
    const { el } = await renderInheriting();
    expect(field(el, 'partEBaseline.israelEmployees').value).toBe('120');
    expect(field(el, 'partEBaseline.groupEmployees').value).toBe('340');
    expect(field(el, 'partEBaseline.israelSalaries').value).toBe('9100000');
    expect(field(el, 'partEBaseline.groupSalaries').value).toBe('25400000');
    const note = byTestId(el, 'effective-baseline').textContent ?? '';
    expect(note).toContain('inherited from 2022');
    expect(note).toContain('stores all four figures for 2024');
    // nothing is edited yet
    expect(buttonByText(el, 'Save profile').disabled).toBe(true);
  });

  it('sends all four figures when one is edited, so the others are not lost', async () => {
    const { el, onSave } = await renderInheriting();
    await typeInto(field(el, 'partEBaseline.groupSalaries'), '26,000,000');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      partEBaseline: {
        israelEmployees: 120,
        groupEmployees: 340,
        israelSalaries: 9_100_000,
        groupSalaries: 26_000_000,
      },
    });
  });

  it('sends no baseline when another section is saved, so the year keeps following the source year', async () => {
    const { el, onSave } = await renderInheriting();
    await typeInto(field(el, 'groupFigures.groupEmployees'), '450');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      groupFigures: { groupRevenueBillions: 2, groupEmployees: 450, groupSalaries: null },
    });
    expect('partEBaseline' in (onSave.mock.calls[0][0] as object)).toBe(false);
  });

  it('sends no baseline when an inherited figure is edited and then put back', async () => {
    const { el } = await renderInheriting();
    await typeInto(field(el, 'partEBaseline.israelEmployees'), '130');
    expect(buttonByText(el, 'Save profile').disabled).toBe(false);
    await typeInto(field(el, 'partEBaseline.israelEmployees'), '120');
    expect(buttonByText(el, 'Save profile').disabled).toBe(true);
  });

  it('treats emptying every inherited figure as no change: there is no own baseline to clear', async () => {
    const { el, onSave } = await renderInheriting();
    for (const name of ['israelEmployees', 'groupEmployees', 'israelSalaries', 'groupSalaries']) {
      await typeInto(field(el, `partEBaseline.${name}`), '');
    }
    expect(buttonByText(el, 'Save profile').disabled).toBe(true);
    expect(byTestId(el, 'effective-baseline').textContent).toContain(
      'To stop inheriting, clear the baseline in 2022.',
    );
    // with another section edited, the save carries that section only
    await typeInto(field(el, 'groupFigures.groupEmployees'), '450');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      groupFigures: { groupRevenueBillions: 2, groupEmployees: 450, groupSalaries: null },
    });
  });

  it('still clears a year’s own baseline when every figure is emptied', async () => {
    const onSave = vi.fn();
    const el = await render(
      <ProfileEditorForm
        profile={{ ...STORED, partEBaseline: { israelEmployees: 3, groupSalaries: 7 } }}
        effectiveBaseline={INHERITED}
        year={2024}
        saving={false}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    await typeInto(field(el, 'partEBaseline.israelEmployees'), '');
    await typeInto(field(el, 'partEBaseline.groupSalaries'), '');
    await click(buttonByText(el, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({ partEBaseline: null });
  });

  it('starts from the year’s own baseline, not the inherited one, when it has one', async () => {
    const onSave = vi.fn();
    const el = await render(
      <ProfileEditorForm
        profile={{ ...STORED, partEBaseline: { israelEmployees: 3 } }}
        effectiveBaseline={INHERITED}
        year={2024}
        saving={false}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    expect(field(el, 'partEBaseline.israelEmployees').value).toBe('3');
    expect(field(el, 'partEBaseline.groupSalaries').value).toBe('');
  });
});

describe('ProfileEditorDialog', () => {
  const dialog = (
    profile: Parameters<typeof ProfileEditorDialog>[0]['profile'],
    onSave = vi.fn(async () => true),
  ) => render(<ProfileEditorDialog year={2024} profile={profile} saving={false} onSave={onSave} />);

  it('is disabled while the profile loads', async () => {
    const el = await dialog(null);
    expect(buttonByText(el, 'Form 973 profile').disabled).toBe(true);
  });

  it('opens the editor, and closes it once the profile is saved', async () => {
    const onSave = vi.fn(async () => true);
    const el = await dialog(STORED, onSave);
    await click(buttonByText(el, 'Form 973 profile'));
    const form = document.body.querySelector('[data-testid="profile-editor-form"]') as HTMLElement;
    expect(form).not.toBeNull();

    await typeInto(field(form, 'groupFigures.groupEmployees'), '500');
    await click(buttonByText(form, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      groupFigures: { groupRevenueBillions: 2, groupEmployees: 500, groupSalaries: null },
    });
    expect(document.body.querySelector('[data-testid="profile-editor-form"]')).toBeNull();
  });

  it('stays open when the save fails', async () => {
    const el = await dialog(STORED, vi.fn(async () => false));
    await click(buttonByText(el, 'Form 973 profile'));
    const form = document.body.querySelector('[data-testid="profile-editor-form"]') as HTMLElement;
    await typeInto(field(form, 'groupFigures.groupEmployees'), '500');
    await click(buttonByText(form, 'Save profile'));
    expect(document.body.querySelector('[data-testid="profile-editor-form"]')).not.toBeNull();
  });

  it('opens an inheriting year with the inherited figures, and saves them whole once one is edited', async () => {
    const onSave = vi.fn(async () => true);
    const el = await dialog({ ...STORED, effectivePartEBaseline: INHERITED }, onSave);
    await click(buttonByText(el, 'Form 973 profile'));
    const form = document.body.querySelector('[data-testid="profile-editor-form"]') as HTMLElement;
    expect(field(form, 'partEBaseline.groupEmployees').value).toBe('340');
    await typeInto(field(form, 'partEBaseline.groupEmployees'), '350');
    await click(buttonByText(form, 'Save profile'));
    expect(onSave).toHaveBeenCalledWith({
      partEBaseline: {
        israelEmployees: 120,
        groupEmployees: 350,
        israelSalaries: 9_100_000,
        groupSalaries: 25_400_000,
      },
    });
  });

  it('says when the baseline in force comes from an earlier year’s profile', async () => {
    const inherited = await dialog({ ...STORED, effectivePartEBaseline: INHERITED });
    await click(buttonByText(inherited, 'Form 973 profile'));
    expect(document.body.querySelector('[data-testid="effective-baseline"]')?.textContent).toContain(
      '2022',
    );
    cleanup();
    document.body.innerHTML = '';

    // a baseline of this year's own needs no note, and neither does one from this year
    const own = await dialog({
      ...STORED,
      partEBaseline: { israelEmployees: 3 },
      effectivePartEBaseline: INHERITED,
    });
    await click(buttonByText(own, 'Form 973 profile'));
    expect(document.body.querySelector('[data-testid="effective-baseline"]')).toBeNull();
  });

  it('switches the editor to Hebrew, right to left, and keeps the language when it opens again', async () => {
    const el = await dialog({ ...STORED, effectivePartEBaseline: INHERITED });
    await click(buttonByText(el, 'Form 973 profile'));
    const content = () => document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(content().getAttribute('dir')).toBeNull();
    expect(content().textContent).toContain('Form 973 profile, 2024');

    await click(buttonByText(content(), 'עב'));
    expect(content().getAttribute('dir')).toBe('rtl');
    expect(content().getAttribute('lang')).toBe('he');
    expect(content().textContent).toContain('פרופיל טופס 973 לשנת 2024');
    const form = document.body.querySelector('[data-testid="profile-editor-form"]') as HTMLElement;
    expect(byTestId(form, 'block-groupFigures').querySelector('legend')?.textContent).toBe(
      'נתוני הקבוצה',
    );
    expect(byTestId(form, 'effective-baseline').textContent).toContain('עוברים בירושה מ-2022');
    expect(
      byTestId(form, 'field-competitiveEnterprise.indirect').querySelector('[aria-checked="true"]')
        ?.textContent,
    ).toBe('כן');
    expect(buttonByText(form, 'שמירת הפרופיל').disabled).toBe(true);

    // an error on screen follows the language
    await typeInto(field(form, 'groupFigures.groupSalaries'), '-1');
    await click(buttonByText(form, 'שמירת הפרופיל'));
    expect(byTestId(form, 'field-groupFigures.groupSalaries').textContent).toContain(
      'לא יכול להיות שלילי',
    );
    await click(buttonByText(content(), 'EN'));
    expect(byTestId(form, 'field-groupFigures.groupSalaries').textContent).toContain(
      'Must not be negative',
    );

    await click(buttonByText(content(), 'עב'));
    await click(buttonByText(form, 'ביטול'));
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await click(buttonByText(el, 'Form 973 profile'));
    expect(content().getAttribute('dir')).toBe('rtl');
  });
});
