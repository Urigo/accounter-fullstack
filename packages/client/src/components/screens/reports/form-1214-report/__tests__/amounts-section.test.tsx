import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AmountsSection_report$key } from '../../../../../relay/__generated__/AmountsSection_report.graphql.js';
import { Form1214ReportProvider } from '../report-context.js';
import { Form1214AmountsSection } from '../sections/amounts-section.js';
import {
  buttonByText,
  byLabel,
  clickAndSettle,
  clickOn,
  describedText,
  leave,
  mountRoot,
  pressKey,
  typeInto,
} from './editor-test-dom.js';

type Override = { code: string; amount: number };

type UpdateVariables = {
  year: number;
  input: Record<string, unknown> & { amountOverrides?: Override[] | null };
};

const { updateMock, hookState } = vi.hoisted(() => ({
  updateMock: vi.fn<(variables: UpdateVariables, blockName: string) => Promise<boolean>>(),
  hookState: { fetching: false },
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../../../hooks/use-update-report-1214-profile.js', () => ({
  useUpdateReport1214Profile: () => ({
    updateReport1214Profile: updateMock,
    fetching: hookState.fetching,
  }),
}));

// The choice lines as native selects: the real one opens a popover happy-dom cannot drive
vi.mock('../../../../ui/select.js', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) =>
    React.createElement(
      'select',
      { value, onChange: (event: { target: { value: string } }) => onValueChange(event.target.value) },
      children,
    ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) =>
    React.createElement('option', { value }, children),
}));

type Declarations = {
  directorsReceivedOpinion: boolean | null;
  tookReportablePosition: boolean | null;
  appliesAccountingStandards: boolean | null;
};

function report(overrides: Override[], declarations?: Declarations): AmountsSection_report$key {
  return {
    id: 'report',
    profile: {
      id: 'profile',
      amountOverrides: overrides,
      attachments: null,
      otherTaxableIncome: null,
      capitalGainsSummary: null,
      declarations: declarations ?? null,
    },
    amounts: [
      { code: '020', amount: 0, source: 'OVERRIDE', computedAmount: 500, label: 'Income' },
      { code: '030', amount: 12.5, source: 'COMPUTED', computedAmount: 12.5, label: 'Other' },
      { code: '102', amount: 2, source: 'REGIME', computedAmount: null, label: null },
      { code: '165', amount: 2001, source: 'COMPUTED', computedAmount: 2001, label: 'R&D total' },
      { code: '263', amount: 9, source: 'DEFAULT', computedAmount: null, defaultAmount: 9 },
    ],
  } as unknown as AmountsSection_report$key;
}

/** What a save sends for the three small blocks while they are empty. */
const NO_BLOCKS = { attachments: null, otherTaxableIncome: null, capitalGainsSummary: null };

const SAVED: Override[] = [{ code: '020', amount: 0 }];

let mounted: ReturnType<typeof mountRoot>;
let refresh: ReturnType<typeof vi.fn<() => void>>;
let setDirty: ReturnType<typeof vi.fn<(section: string, dirty: boolean) => void>>;

function render(overrides: Override[], year = 2025, declarations?: Declarations): void {
  act(() =>
    mounted.root.render(
      <Form1214ReportProvider year={year} refresh={refresh} setDirty={setDirty}>
        <Form1214AmountsSection data={report(overrides, declarations)} />
      </Form1214ReportProvider>,
    ),
  );
}

const container = (): HTMLDivElement => mounted.container;
const input = (label: string): HTMLInputElement | null => byLabel(container(), label);
const button = (text: string): HTMLButtonElement => buttonByText(container(), text);

/** The row of a code: the element that holds its code chip, its wording and its control. */
function row(code: string): HTMLElement | null {
  const chip = [...container().querySelectorAll<HTMLElement>('span[dir="ltr"]')].find(
    candidate => candidate.textContent === code,
  );
  return chip?.closest<HTMLElement>('[data-slot="form-item"]') ?? chip?.parentElement ?? null;
}

const lineInput = (code: string): HTMLInputElement =>
  row(code)!.querySelector<HTMLInputElement>('input')!;
const lineSelect = (code: string): HTMLSelectElement =>
  row(code)!.querySelector<HTMLSelectElement>('select')!;

function choose(select: HTMLSelectElement, value: string): void {
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

beforeEach(() => {
  mounted = mountRoot();
  refresh = vi.fn<() => void>();
  setDirty = vi.fn<(section: string, dirty: boolean) => void>();
  updateMock.mockReset();
  hookState.fetching = false;
});

afterEach(() => {
  mounted.unmount();
});

describe('Form1214AmountsSection', () => {
  it('lays the lines out as the printed form: its parts in order, each line with its wording', () => {
    render(SAVED);
    const titles = [...container().querySelectorAll('section > h2')].map(title =>
      title.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(titles.slice(0, 3)).toEqual([
      'והכנסה חייבת(לאחר תיאומים הדרושים על פי כל דין)',
      'זרווח הון ושבח מקרקעין',
      'חמוסד כספי',
    ]);
    expect(titles).toContain('לשימוש המשדר');
    expect(row('020')?.textContent).toContain('רגילה בשיעור של 23%');
    // the saved override of 0 is in its line, and the computed amount stays visible beside it
    expect(lineInput('020').value).toBe('0');
    expect(row('020')?.textContent).toContain('Computed by Accounter: 500');
    expect(lineInput('030').value).toBe('');
    expect(lineInput('030').placeholder).toBe('12.5');
    expect(button('Save').disabled).toBe(true);
  });

  it('offers a choice line with the wording of each value, not only its code', async () => {
    render(SAVED);
    const options = [...lineSelect('162').options].map(option => option.textContent);
    expect(options).toEqual(['Not filled in', '1 - קבוצה רב לאומית סעיף 85א', '9 - אין']);

    choose(lineSelect('162'), '9');
    updateMock.mockResolvedValue(true);
    await clickAndSettle(button('Save'));
    expect(updateMock.mock.calls[0][0].input.amountOverrides).toEqual([
      { code: '020', amount: 0 },
      { code: '162', amount: 9 },
    ]);
  });

  it('labels a code filled in from the tax incentive regimes, with the wording of its value', () => {
    render(SAVED);
    expect(row('102')?.textContent).toContain("Filled in from the business's tax incentive regimes");
    expect(lineSelect('102').value).toBe('__unset__');
    expect(lineSelect('102').options[0].textContent).toBe('2 - שנת הדו"ח היא שנת הבחירה');
  });

  it('labels a code the report fills by default, and marks a line that replaces it', () => {
    render(SAVED);
    expect(row('263')?.textContent).toContain("The code's default");
    expect(lineSelect('263').options[0].textContent).toBe('9 - אין');
    const hint = (): HTMLElement => row('263')!.querySelector<HTMLElement>('p')!;
    expect(hint().className).not.toContain('amber');

    choose(lineSelect('263'), '1');
    expect(hint().textContent).toBe("The code's default: 9 - אין");
    expect(hint().className).toContain('amber');
  });

  it('shows code 165 read-only, from the R&D investments', () => {
    render(SAVED);
    expect(row('165')?.querySelector('input')).toBeNull();
    expect(row('165')?.textContent).toContain('2,001');
    expect(row('165')?.querySelector('a')?.getAttribute('href')).toBe('#rd-investments');
  });

  it('shows the codes that follow the answers of part א with their wording', () => {
    render(SAVED, 2025, {
      directorsReceivedOpinion: true,
      tookReportablePosition: false,
      appliesAccountingStandards: true,
    });
    expect(row('273')?.querySelector('select')).toBeNull();
    expect(row('273')?.textContent).toContain('1 - חוות דעת חייבת');
    expect(row('008')?.textContent).toContain('1 - IFRS');
  });

  it('leaves out the lines the file takes only from 2025 in an earlier year', () => {
    render(SAVED, 2024);
    expect(row('166')).toBeNull();
    expect(row('020')).not.toBeNull();
  });

  it('saves the filled-in lines as the whole overrides list, keeping 0, and refreshes', async () => {
    render(SAVED);
    typeInto(lineInput('030'), '-5');
    expect(setDirty).toHaveBeenLastCalledWith('amounts', true);

    updateMock.mockResolvedValue(true);
    await clickAndSettle(button('Save'));

    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith(
      {
        year: 2025,
        input: {
          amountOverrides: [
            { code: '020', amount: 0 },
            { code: '030', amount: -5 },
          ],
          ...NO_BLOCKS,
        },
      },
      'amounts',
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(setDirty).toHaveBeenLastCalledWith('amounts', false);
    // the saved line stays on screen until the refreshed report arrives
    expect(lineInput('030').value).toBe('-5');
  });

  it('removes the override of a line that is emptied', async () => {
    render(SAVED);
    typeInto(lineInput('020'), '');
    await leave(lineInput('020'));
    expect(lineInput('020').getAttribute('aria-invalid')).toBe('false');

    updateMock.mockResolvedValue(true);
    await clickAndSettle(button('Save'));
    expect(updateMock.mock.calls[0][0].input).toEqual({ amountOverrides: [], ...NO_BLOCKS });
  });

  it('saves the number of attached receipts beside its line and the other taxable income', async () => {
    render(SAVED);
    typeInto(row('070')!.querySelectorAll<HTMLInputElement>('input')[0], '3');
    const income = container().querySelector<HTMLElement>(
      '[aria-labelledby="form-1214-other-taxable-income"]',
    )!;
    const [source, amount, rate] = income.querySelectorAll<HTMLInputElement>('input');
    typeInto(source, 'Royalties');
    typeInto(amount, '100');
    typeInto(rate, '4');

    updateMock.mockResolvedValue(true);
    await clickAndSettle(button('Save'));
    expect(updateMock.mock.calls[0][0].input).toMatchObject({
      attachments: { donationReceiptsCount: 3 },
      otherTaxableIncome: { source: 'Royalties', amount: 100, ratePercent: 4 },
      capitalGainsSummary: null,
    });
  });

  it('adds a code that has no line on the form, on Enter too, without saving the block', () => {
    render(SAVED);
    typeInto(input('New code')!, '021');
    const amount = input('Amount of the new code')!;
    typeInto(amount, '4');
    const event = pressKey(amount, 'Enter');

    expect(event.defaultPrevented).toBe(true);
    expect(lineInput('021').value).toBe('4');
    expect(input('New code')?.value).toBe('');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('removes an added code and focuses "Add code"', async () => {
    render([...SAVED, { code: '021', amount: 7 }]);
    expect(lineInput('021').value).toBe('7');
    clickOn(byLabel<HTMLButtonElement>(container(), 'Remove code 021')!);
    expect(row('021')).toBeNull();
    expect(document.activeElement).toBe(button('Add code'));

    updateMock.mockResolvedValue(true);
    await clickAndSettle(button('Save'));
    expect(updateMock.mock.calls[0][0].input.amountOverrides).toEqual(SAVED);
  });

  it('refuses to add code 165 or a code of a line, with the error tied to the code input', () => {
    render(SAVED);
    const code = input('New code')!;
    typeInto(input('Amount of the new code')!, '1');

    typeInto(code, '165');
    clickOn(button('Add code'));
    expect(code.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(code)).toMatch(/R&D investments/);

    typeInto(code, '020');
    clickOn(button('Add code'));
    expect(describedText(code)).toContain('Code 020 has a line on the form');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('keeps an API-set override of 165 read-only, round-trips it and lets it be removed', async () => {
    render([...SAVED, { code: '165', amount: 999 }]);
    expect(row('165')?.querySelector('input')).toBeNull();
    expect(row('165')?.textContent).toContain('999');

    typeInto(lineInput('020'), '1');
    updateMock.mockResolvedValue(true);
    await clickAndSettle(button('Save'));
    expect(updateMock.mock.calls[0][0].input.amountOverrides).toEqual([
      { code: '020', amount: 1 },
      { code: '165', amount: 999 },
    ]);

    clickOn(byLabel<HTMLButtonElement>(container(), 'Remove the override of code 165')!);
    await clickAndSettle(button('Save'));
    expect(updateMock.mock.calls[1][0].input.amountOverrides).toEqual([{ code: '020', amount: 1 }]);
  });

  it('keeps the draft when the server rejects the save, without refreshing', async () => {
    render(SAVED);
    typeInto(lineInput('030'), '1');

    // The hook shows the server's message as a toast and resolves to false
    updateMock.mockResolvedValue(false);
    await clickAndSettle(button('Save'));

    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(lineInput('030').value).toBe('1');
    expect(container().textContent).toContain('Unsaved changes');
    expect(setDirty).toHaveBeenLastCalledWith('amounts', true);
  });

  it('is not dirty once an edit is reverted', () => {
    render(SAVED);
    typeInto(lineInput('020'), '10');
    expect(setDirty).toHaveBeenLastCalledWith('amounts', true);
    typeInto(lineInput('020'), '0');
    expect(setDirty).toHaveBeenLastCalledWith('amounts', false);
    expect(button('Save').disabled).toBe(true);
  });

  it('validates on Save: shows the errors, focuses the first invalid field and sends nothing', async () => {
    render(SAVED);
    typeInto(lineInput('020'), 'abc');
    expect(button('Save').disabled).toBe(false);
    await clickAndSettle(button('Save'));

    expect(updateMock).not.toHaveBeenCalled();
    const amount = lineInput('020');
    expect(amount.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(amount)).toContain('Enter a number, or leave it empty');
    expect(document.activeElement).toBe(amount);
  });

  it('resets to a refreshed report only while it has no unsaved edits', () => {
    render(SAVED);
    render([{ code: '020', amount: 7 }]);
    expect(lineInput('020').value).toBe('7');

    typeInto(lineInput('020'), '8');
    render([{ code: '020', amount: 9 }]);
    expect(lineInput('020').value).toBe('8');
  });
});
