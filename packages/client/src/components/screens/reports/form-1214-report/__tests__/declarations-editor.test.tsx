import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOK_ANSWERED_DECLARATIONS,
  OPTIONAL_YES_NO_DECLARATIONS,
  REQUIRED_DECLARATIONS,
  type BookDeclarationAnswers,
  type DeclarationsValue,
} from '../profile-forms.js';

type UpdateVariables = {
  year: number;
  input: {
    declarations?: Record<string, unknown> | null;
    qualifyingCompany?: Record<string, unknown> | null;
  };
};

const { updateMock } = vi.hoisted(() => ({
  updateMock: vi.fn<(variables: UpdateVariables, blockName: string) => Promise<boolean>>(),
}));

vi.mock('../../../../../hooks/use-update-report-1214-profile.js', () => ({
  useUpdateReport1214Profile: () => ({
    updateReport1214Profile: updateMock,
    fetching: false,
  }),
}));
vi.mock('../../../../common/index.js', () => ({
  DatePickerInput: ({ value }: { value?: string }) => <input aria-label="date" value={value} />,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import { Form1214DeclarationsEditor } from '../declarations-editor.js';
import { Form1214ReportProvider } from '../report-context.js';

const YEAR = 2025;
/** The printed form's wording of an item, which names its yes/no group. */
function wording(key: string): string {
  const item = [
    ...REQUIRED_DECLARATIONS,
    ...OPTIONAL_YES_NO_DECLARATIONS,
    ...BOOK_ANSWERED_DECLARATIONS,
  ].find(
    candidate => candidate.key === key,
  );
  if (!item) {
    throw new Error(`no "${key}" declaration`);
  }
  return item.labelHe;
}

const TAX_PLANNING = wording('hasTaxPlanningAction');
const REPORTABLE = wording('tookReportablePosition');
/** The options of a yes/no group, in order. "Yes" is worded per item ("כן, מצ"ב טופס 1213"). */
const OPTIONS = ['Yes', 'No', 'Not answered'] as const;
const POSITIONS_HEADING = 'Reportable positions (1034-1046)';

let container: HTMLDivElement;
let root: Root;
let refresh: ReturnType<typeof vi.fn<() => void>>;
let setDirty: ReturnType<typeof vi.fn<(section: string, dirty: boolean) => void>>;

function Harness({ declarations }: { declarations: DeclarationsValue | null }): ReactElement {
  return (
    <Form1214ReportProvider year={YEAR} refresh={refresh} setDirty={setDirty}>
      <Form1214DeclarationsEditor declarations={declarations} />
    </Form1214ReportProvider>
  );
}

function render(declarations: DeclarationsValue | null): void {
  act(() => root.render(<Harness declarations={declarations} />));
}

function renderWith(declarations: DeclarationsValue | null, qualifyingCompany: object): void {
  act(() =>
    root.render(
      <Form1214ReportProvider year={YEAR} refresh={refresh} setDirty={setDirty}>
        <Form1214DeclarationsEditor
          declarations={declarations}
          qualifyingCompany={qualifyingCompany}
        />
      </Form1214ReportProvider>,
    ),
  );
}

function button(text: string, scope: ParentNode = container): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find(
    candidate => candidate.textContent?.trim() === text,
  );
  if (!found) {
    throw new Error(`no "${text}" button`);
  }
  return found;
}

function group(label: string): Element {
  const found = [...container.querySelectorAll('[role="group"], [role="radiogroup"]')].find(
    candidate => candidate.getAttribute('aria-label') === label,
  );
  if (!found) {
    throw new Error(`no "${label}" group`);
  }
  return found;
}

function option(label: string, name: (typeof OPTIONS)[number]): HTMLButtonElement {
  return group(label).querySelectorAll('button')[OPTIONS.indexOf(name)];
}

function answer(label: string, name: (typeof OPTIONS)[number]): void {
  act(() => option(label, name).click());
}

function input(label: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (!found) {
    throw new Error(`no "${label}" input`);
  }
  return found;
}

function type(element: HTMLInputElement, value: string): void {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setValue?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function hasText(text: string): boolean {
  return container.textContent?.includes(text) ?? false;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  refresh = vi.fn<() => void>();
  setDirty = vi.fn<(section: string, dirty: boolean) => void>();
  updateMock.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Form1214DeclarationsEditor', () => {
  it('starts clean, with Save disabled and a hint', () => {
    render(null);
    expect(button('Save').disabled).toBe(true);
    expect(hasText('No changes to save')).toBe(true);
    expect(setDirty).toHaveBeenLastCalledWith('declarations', false);
  });

  it('saves the whole declarations block and refreshes the report', async () => {
    render({ hadRelatedPartyTransactions: false, isKibbutz: true });
    answer(TAX_PLANNING, 'Yes');
    answer(REPORTABLE, 'Yes');
    act(() => button('Add position').click());
    type(input('Reportable position 1'), '12');
    expect(hasText('Unsaved changes')).toBe(true);
    expect(setDirty).toHaveBeenLastCalledWith('declarations', true);

    updateMock.mockResolvedValue(true);
    await act(async () => button('Save').click());

    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0]).toEqual([
      {
        year: YEAR,
        input: {
          declarations: {
            hasTaxPlanningAction: true,
            hadRelatedPartyTransactions: false,
            tookReportablePosition: true,
            isKibbutz: true,
            reportablePositions: [12],
          },
        },
      },
      'declarations',
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(hasText('Unsaved changes')).toBe(false);
    expect(setDirty).toHaveBeenLastCalledWith('declarations', false);
  });

  it('is not dirty once an answer is reverted', () => {
    render({ hasTaxPlanningAction: false });
    answer(TAX_PLANNING, 'Yes');
    expect(setDirty).toHaveBeenLastCalledWith('declarations', true);
    answer(TAX_PLANNING, 'No');
    expect(hasText('Unsaved changes')).toBe(false);
    expect(button('Save').disabled).toBe(true);
    expect(setDirty).toHaveBeenLastCalledWith('declarations', false);
  });

  it('cancels back to the saved answers', () => {
    render({ hasTaxPlanningAction: false });
    answer(TAX_PLANNING, 'Not answered');
    act(() => button('Cancel').click());
    expect(option(TAX_PLANNING, 'No').getAttribute('data-state')).toBe('on');
    expect(option(TAX_PLANNING, 'Not answered').getAttribute('data-state')).toBe('off');
    expect(hasText('Unsaved changes')).toBe(false);
  });

  it('does not save an invalid position, and ties the error to its input', async () => {
    render(null);
    answer(REPORTABLE, 'Yes');
    act(() => button('Add position').click());
    type(input('Reportable position 1'), '1000');
    await act(async () => button('Save').click());

    expect(updateMock).not.toHaveBeenCalled();
    const field = input('Reportable position 1');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const message = document.getElementById(
      field.getAttribute('aria-describedby')!.split(' ').at(-1)!,
    );
    expect(message?.textContent).toBe('A whole number from 1 to 999');
  });

  it('allows more positions than the form holds, with a hint', () => {
    render({ tookReportablePosition: true, reportablePositions: [1, 2, 3, 4, 5, 6] });
    expect(hasText('The form has room for 5 positions')).toBe(true);
  });

  it('shows the reportable positions only once 1030 is answered yes', () => {
    render(null);
    expect(hasText(POSITIONS_HEADING)).toBe(false);
    expect(() => button('Add position')).toThrow();
    answer(REPORTABLE, 'No');
    expect(hasText(POSITIONS_HEADING)).toBe(false);
    answer(REPORTABLE, 'Yes');
    expect(hasText(POSITIONS_HEADING)).toBe(true);
    expect(button('Add position')).toBeTruthy();
  });

  it('keeps hidden positions while 1030 is toggled, and saves none unless it is yes', async () => {
    render(null);
    answer(REPORTABLE, 'Yes');
    act(() => button('Add position').click());
    type(input('Reportable position 1'), '12');

    answer(REPORTABLE, 'No');
    expect(hasText(POSITIONS_HEADING)).toBe(false);
    expect(container.querySelector('input[aria-label="Reportable position 1"]')).toBeNull();

    answer(REPORTABLE, 'Yes');
    expect(input('Reportable position 1').value).toBe('12');

    answer(REPORTABLE, 'No');
    updateMock.mockResolvedValue(true);
    await act(async () => button('Save').click());
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0]?.[0].input.declarations).toEqual({
      tookReportablePosition: false,
    });
  });

  it('does not let a hidden invalid position block Save', async () => {
    render(null);
    answer(REPORTABLE, 'Yes');
    act(() => button('Add position').click());
    type(input('Reportable position 1'), '1000');
    answer(REPORTABLE, 'No');

    updateMock.mockResolvedValue(true);
    await act(async () => button('Save').click());
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0]?.[0].input.declarations).toEqual({
      tookReportablePosition: false,
    });
  });

  it('hides stored positions while 1030 is no', () => {
    render({ tookReportablePosition: false, reportablePositions: [3] });
    expect(hasText(POSITIONS_HEADING)).toBe(false);
    expect(container.querySelector('input[aria-label="Reportable position 1"]')).toBeNull();
  });

  it('words every item as the printed form does, in its order, with the form to attach', () => {
    render(null);
    const text = container.textContent ?? '';
    const positions = ['hasTaxPlanningAction', 'hadRelatedPartyTransactions', 'tookReportablePosition']
      .map(key => text.indexOf(wording(key)));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(option(TAX_PLANNING, 'Yes').textContent).toBe('כן, מצ"ב טופס 1213');
    expect(option(TAX_PLANNING, 'No').textContent).toBe('לא');
  });

  it('saves item 26, the purchase of a qualifying company, with the declarations', async () => {
    render(null);
    answer('רכישה של "חברה מזכה" בהתאם לסעיף 5 לחוק לעידוד תעשייה עתירת ידע', 'Yes');
    updateMock.mockResolvedValue(true);
    await act(async () => button('Save').click());
    // the declarations were not edited, so they are not sent
    expect(updateMock.mock.calls[0]?.[0].input).toEqual({ qualifyingCompany: { purchased: true } });
  });

  it('leaves the stored qualifying company alone when only a declaration is edited', async () => {
    renderWith(
      { hasTaxPlanningAction: false, isKibbutz: true },
      { purchased: true, israeliPurchaseAmount: 1000, amortizationClaimed: false },
    );
    answer(TAX_PLANNING, 'Yes');
    updateMock.mockResolvedValue(true);
    await act(async () => button('Save').click());
    expect(updateMock.mock.calls[0]?.[0].input).toEqual({
      declarations: { hasTaxPlanningAction: true, isKibbutz: true },
    });
  });

  it('leaves the stored declarations alone when only item 26 is edited', async () => {
    renderWith(
      { hasTaxPlanningAction: false, isKibbutz: true },
      { purchased: true, israeliPurchaseAmount: 1000, amortizationClaimed: false },
    );
    answer('החברה הפחיתה בגין רכישה של "חברה מזכה"', 'Yes');
    updateMock.mockResolvedValue(true);
    await act(async () => button('Save').click());
    expect(updateMock.mock.calls[0]?.[0].input).toEqual({
      qualifyingCompany: { purchased: true, israeliPurchaseAmount: 1000, amortizationClaimed: true },
    });
  });

  it('keeps a flag stored as an explicit false when the declarations are saved', async () => {
    // set through the API: left out, the tax incentive regimes could turn 849 back on
    render({ claimsCapitalInvestmentLawBenefits: false, isKibbutz: true });
    answer(TAX_PLANNING, 'No');
    updateMock.mockResolvedValue(true);
    await act(async () => button('Save').click());
    expect(updateMock.mock.calls[0]?.[0].input.declarations).toEqual({
      hasTaxPlanningAction: false,
      claimsCapitalInvestmentLawBenefits: false,
      isKibbutz: true,
    });
  });

  describe('item 9 from the tax incentive regimes', () => {
    const HINT = "Marked from the business's tax incentive regimes for the year";
    const PREFERRED = { claimsCapitalInvestmentLawBenefits: true, preferredEnterprise: true };

    function renderWithRegimes(
      declarations: DeclarationsValue | null,
      regimeDefaults: typeof PREFERRED | null,
    ): void {
      act(() =>
        root.render(
          <Form1214ReportProvider year={YEAR} refresh={refresh} setDirty={setDirty}>
            <Form1214DeclarationsEditor
              declarations={declarations}
              regimeDefaults={regimeDefaults}
            />
          </Form1214ReportProvider>,
        ),
      );
    }

    /** The checkbox of a flag item, found by the printed form's wording. */
    function flag(wordingStart: string): HTMLButtonElement {
      const found = [...container.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')].find(
        candidate => candidate.parentElement?.textContent?.includes(wordingStart),
      );
      if (!found) {
        throw new Error(`no "${wordingStart}" checkbox`);
      }
      return found;
    }
    const checked = (box: HTMLButtonElement) => box.getAttribute('aria-checked') === 'true';
    const hints = () => container.textContent?.split(HINT).length ?? 1;

    it('marks 849 and 850 with a hint while unset, and stays clean', () => {
      renderWithRegimes(null, PREFERRED);
      expect(checked(flag('נתבעות הטבות לפי חוק לעידוד השקעות הון'))).toBe(true);
      expect(checked(flag('במפעל מועדף/טכנולוגי'))).toBe(true);
      expect(hints() - 1).toBe(2);
      expect(button('Save').disabled).toBe(true);
    });

    it('saves a no when the marked default is unmarked', async () => {
      renderWithRegimes(null, PREFERRED);
      act(() => flag('במפעל מועדף/טכנולוגי').click());
      expect(hints() - 1).toBe(1);
      updateMock.mockResolvedValue(true);
      await act(async () => button('Save').click());
      expect(updateMock.mock.calls[0]?.[0].input.declarations).toEqual({
        preferredEnterprise: false,
      });
    });

    it('shows a stored no unmarked, without a hint', () => {
      renderWithRegimes(
        { claimsCapitalInvestmentLawBenefits: true, preferredEnterprise: false },
        PREFERRED,
      );
      expect(checked(flag('נתבעות הטבות לפי חוק לעידוד השקעות הון'))).toBe(true);
      expect(checked(flag('במפעל מועדף/טכנולוגי'))).toBe(false);
      expect(hasText(HINT)).toBe(false);
    });

    it('marks nothing when no regime is recorded', () => {
      renderWithRegimes(null, {
        claimsCapitalInvestmentLawBenefits: false,
        preferredEnterprise: false,
      });
      expect(checked(flag('נתבעות הטבות לפי חוק לעידוד השקעות הון'))).toBe(false);
      expect(checked(flag('במפעל מועדף/טכנולוגי'))).toBe(false);
      expect(hasText(HINT)).toBe(false);
    });
  });

  describe.each(BOOK_ANSWERED_DECLARATIONS.map(({ key, field }) => ({ key, field })))(
    'item $field from the books',
    ({ key }) => {
      const label = wording(key);
      const chosen = () => OPTIONS.filter(name => option(label, name).dataset.state === 'on');
      const note = () => group(label).parentElement?.parentElement?.textContent ?? '';

      function renderWithBooks(
        declarations: DeclarationsValue | null,
        answerOfBooks: boolean | null,
      ): void {
        const bookAnswers: BookDeclarationAnswers = { [key]: answerOfBooks };
        act(() =>
          root.render(
            <Form1214ReportProvider year={YEAR} refresh={refresh} setDirty={setDirty}>
              <Form1214DeclarationsEditor declarations={declarations} bookAnswers={bookAnswers} />
            </Form1214ReportProvider>,
          ),
        );
      }

      it('follows the books while no answer is saved, and stays clean', () => {
        for (const [books, text] of [
          [true, 'From the books: yes.'],
          [false, 'From the books: no.'],
          [null, 'The books cannot answer this item.'],
        ] as const) {
          renderWithBooks(null, books);
          expect(chosen()).toEqual(['Not answered']);
          expect(option(label, 'Not answered').textContent).toBe('Follow the books');
          expect(note()).toContain(text);
          expect(button('Save').disabled).toBe(true);
        }
      });

      it('saves an answer against the books, either way, and says so', async () => {
        updateMock.mockResolvedValue(true);
        for (const [books, choice, saved, text] of [
          [true, 'No', false, 'Answered by hand. The books say yes.'],
          [false, 'Yes', true, 'Answered by hand. The books say no.'],
        ] as const) {
          updateMock.mockClear();
          renderWithBooks(null, books);
          answer(label, choice);
          expect(note()).toContain(text);
          await act(async () => button('Save').click());
          expect(updateMock.mock.calls[0]?.[0].input.declarations).toEqual({ [key]: saved });
          answer(label, 'Not answered');
        }
      });

      it('shows a saved answer as given by hand, and can go back to the books', async () => {
        renderWithBooks({ [key]: false }, true);
        expect(chosen()).toEqual(['No']);
        expect(note()).toContain('Answered by hand. The books say yes.');
        answer(label, 'Not answered');
        updateMock.mockResolvedValue(true);
        await act(async () => button('Save').click());
        expect(updateMock.mock.calls[0]?.[0].input.declarations).toBeNull();
      });

      it('does not claim a difference when the books agree or cannot tell', () => {
        for (const books of [true, null]) {
          renderWithBooks({ [key]: true }, books);
          expect(note()).toContain('Answered by hand.');
          expect(note()).not.toContain('The books say');
        }
      });
    },
  );

  it('clears its dirty mark when it unmounts', () => {
    render(null);
    answer(TAX_PLANNING, 'Yes');
    act(() => root.render(<div />));
    expect(setDirty).toHaveBeenLastCalledWith('declarations', false);
  });
});
