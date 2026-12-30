import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Form1344Report } from '../index.js';

const { useQueryMock, navigateMock, updateMock, location } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  updateMock: vi.fn(async (_variables: unknown) => true),
  location: { search: '?year=2024' },
}));

vi.mock('../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../relay/testing.js')).mockedSectionQuery(
    useQueryMock,
  ),
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../../../hooks/use-update-report-1344.js', () => ({
  useUpdateReport1344: () => ({ fetching: false, updateReport1344: updateMock }),
}));

vi.mock('react-router', () => ({
  useNavigate: () => navigateMock,
  useSearchParams: () => [new URLSearchParams(location.search)],
  Link: ({ children }: { children: React.ReactNode }) => React.createElement('a', null, children),
}));

vi.mock('../../../../ui/select.js', () => ({
  Select: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

// The real popover renders in a portal: here it shows its content in place while it is open
vi.mock('../../../../ui/popover.js', async () => {
  const { cloneElement, createContext, useContext } = await import('react');
  const Context = createContext<{ open: boolean; onOpenChange: (open: boolean) => void }>({
    open: false,
    onOpenChange: () => {},
  });
  return {
    Popover: ({
      open,
      onOpenChange,
      children,
    }: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      children: React.ReactNode;
    }) => <Context.Provider value={{ open, onOpenChange }}>{children}</Context.Provider>,
    PopoverTrigger: ({ children }: { children: React.ReactElement<{ onClick?: () => void }> }) => {
      const { onOpenChange } = useContext(Context);
      return cloneElement(children, { onClick: () => onOpenChange(true) });
    },
    PopoverContent: ({ children }: { children: React.ReactNode }) =>
      useContext(Context).open ? <div>{children}</div> : null,
  };
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const COLUMNS = [
  ['BUSINESS', '086'],
  ['CAPITAL', '225'],
  ['SECURITIES_UNTIL_2005', '160'],
  ['REAL_SECURITIES', '096'],
  ['BUILDING_RENTAL', '126'],
  ['TECHNOLOGY_ENTERPRISE', '164'],
  ['OTHER', '065'],
] as const;

const emptyCell = {
  id: 'c',
  amount: null,
  computedAmount: null,
  suggestedAmount: null,
  suggestedFrom: null,
  source: 'EMPTY',
};
const emptyColumn = {
  opening: emptyCell,
  currentYear: emptyCell,
  total: null,
  utilized: emptyCell,
  carriedForward: null,
};

/** A form whose business column has a typed carried loss and a computed one of the year */
function report(overrides: Record<string, unknown> = {}) {
  return {
    id: 'owner:2024',
    year: 2024,
    required: true,
    isYearLocked: false,
    companyName: 'חברה לדוגמה',
    fileNumber: '514000009',
    otherLossDetails: null,
    issues: [],
    columns: COLUMNS.map(([column, field1214]) => ({
      id: column,
      column,
      field1214,
      ...emptyColumn,
      ...(column === 'BUSINESS' && {
        opening: { ...emptyCell, amount: 2000, suggestedAmount: 3000, suggestedFrom: 'FORM_1344', source: 'MANUAL' },
        currentYear: { ...emptyCell, amount: 1500, computedAmount: 1500, source: 'COMPUTED' },
        total: 3500,
        utilized: { ...emptyCell, amount: 0, computedAmount: 0, source: 'COMPUTED' },
        carriedForward: 3500,
      }),
    })),
    ...overrides,
  };
}

let root: Root | undefined;
let container: HTMLDivElement | undefined;

async function render(data: unknown, state: object = {}): Promise<HTMLElement> {
  useQueryMock.mockReturnValue([
    { data: data ? { report1344: data } : undefined, fetching: false, ...state },
  ]);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<Form1344Report />));
  return container;
}

const byTestId = (el: Element, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const cell = (el: Element, row: number, column: string) =>
  byTestId(byTestId(el, `loss-row-${row}`)!, `cell-${column}`)!;
const button = (el: Element, text: string) =>
  [...el.querySelectorAll('button')].find(candidate => candidate.textContent?.includes(text));
const click = (el: Element) =>
  act(async () => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('Form1344Report', () => {
  beforeEach(() => {
    window.print = vi.fn();
    window.confirm = vi.fn(() => false);
    navigateMock.mockClear();
    updateMock.mockClear();
    useQueryMock.mockReset();
    location.search = '?year=2024';
  });
  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = undefined;
  });

  it('prints the five rows of each column and where they go', async () => {
    const el = await render(report());
    expect(useQueryMock.mock.calls[0][0].variables).toEqual({ year: 2024 });
    expect([1, 2, 3, 4, 5].map(row => cell(el, row, 'BUSINESS').textContent)).toEqual([
      '2,000',
      '1,500',
      '3,500',
      '0',
      '3,500',
    ]);
    expect([1, 2, 3, 4, 5].map(row => cell(el, row, 'OTHER').textContent)).toEqual(Array(5).fill(''));
    const sheet = byTestId(el, 'form-1344-sheet')!.textContent!;
    expect(sheet).toContain('חברה לדוגמה');
    expect(sheet).toContain('הפסדים מועברים לשנת 2025');
    for (const [, field] of COLUMNS) {
      expect(sheet).toContain(`לטופס 1214 שדה ${field}`);
    }
  });

  it('keeps everything but the form off the paper', async () => {
    const el = await render(
      report({
        required: false,
        issues: [{ id: 'i', code: 'X', severity: 'WARNING', message: 'Check this' }],
      }),
    );
    for (const id of [
      'report-controls',
      'not-required-banner',
      'form-1344-issues',
      'form-1344-note',
      'typed-mark',
      'cell-edit',
    ]) {
      expect(byTestId(el, id)?.closest('.print\\:hidden'), id).toBeTruthy();
    }
    expect(byTestId(el, 'form-1344-sheet')!.closest('.print\\:hidden')).toBeNull();
  });

  it('marks the typed amounts only', async () => {
    const el = await render(report());
    expect(el.querySelectorAll('[data-testid="typed-mark"]')).toHaveLength(1);
    expect(byTestId(cell(el, 1, 'BUSINESS'), 'typed-mark')).not.toBeNull();
    // rows 3 and 5 are computed and cannot be typed: 3 rows of 7 columns, and the other loss's text
    expect(el.querySelectorAll('[data-testid="cell-edit"]')).toHaveLength(22);
    expect(byTestId(cell(el, 3, 'BUSINESS'), 'cell-edit')).toBeNull();
  });

  it('saves a typed amount, and refuses what is not one', async () => {
    const el = await render(report());
    const target = cell(el, 2, 'BUSINESS');
    await click(byTestId(target, 'cell-edit')!);
    const input = target.querySelector('input')!;
    expect(input.value).toBe('1500');
    // a computed amount has nothing typed to clear
    expect(button(target, 'Clear typed amount')).toBeUndefined();

    await type(input, '-5');
    await click(button(target, 'Save')!);
    expect(updateMock).not.toHaveBeenCalled();
    expect(target.querySelector('[role="alert"]')).not.toBeNull();

    await type(input, '1,700');
    await click(button(target, 'Save')!);
    expect(updateMock).toHaveBeenCalledWith({
      year: 2024,
      input: { cells: [{ column: 'BUSINESS', row: 'CURRENT_YEAR', amount: 1700 }] },
    });
    expect(byTestId(target, 'amount-form')).toBeNull();
  });

  it('keeps the editor open when the save fails', async () => {
    updateMock.mockResolvedValueOnce(false);
    const el = await render(report());
    const target = cell(el, 2, 'BUSINESS');
    await click(byTestId(target, 'cell-edit')!);
    await type(target.querySelector('input')!, '1700');
    await click(button(target, 'Save')!);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(byTestId(target, 'amount-form')).not.toBeNull();
  });

  it('does not store a computed amount that nobody changed', async () => {
    const el = await render(report());
    const target = cell(el, 2, 'BUSINESS');
    await click(byTestId(target, 'cell-edit')!);
    await click(button(target, 'Save')!);
    expect(updateMock).not.toHaveBeenCalled();
    expect(byTestId(target, 'amount-form')).toBeNull();
  });

  it('stores a computed amount that a person typed again', async () => {
    const el = await render(report());
    const target = cell(el, 2, 'BUSINESS');
    await click(byTestId(target, 'cell-edit')!);
    await type(target.querySelector('input')!, '');
    await type(target.querySelector('input')!, '1500');
    await click(button(target, 'Save')!);
    expect(updateMock).toHaveBeenCalledWith({
      year: 2024,
      input: { cells: [{ column: 'BUSINESS', row: 'CURRENT_YEAR', amount: 1500 }] },
    });
  });

  it('does not call the form unneeded while a loss of the year has no column', async () => {
    const el = await render(
      report({
        required: false,
        issues: [
          { id: 'i', code: 'REGULAR_RATE_LOSS_NOT_PLACED', severity: 'WARNING', message: 'A loss' },
        ],
      }),
    );
    expect(byTestId(el, 'not-required-banner')).toBeNull();
    expect(byTestId(el, 'form-1344-issues')!.textContent).toContain('A loss');
  });

  it('is read-only in a locked year, and says why', async () => {
    const el = await render(report({ isYearLocked: true }));
    expect(byTestId(el, 'cell-edit')).toBeNull();
    expect(byTestId(el, 'form-1344-note')!.textContent).toContain('locked');
    expect(cell(el, 1, 'BUSINESS').textContent).toBe('2,000');
  });

  it('marks the paper of a form with errors, and no other', async () => {
    const issue = { id: 'i', code: 'UTILIZED_ABOVE_TOTAL', severity: 'ERROR', message: 'Too much' };
    const marked = await render(report({ issues: [issue] }));
    const mark = byTestId(byTestId(marked, 'form-1344-sheet')!, 'invalid-mark')!;
    expect(mark.closest('.print\\:hidden')).toBeNull();
    act(() => root!.unmount());
    container!.remove();

    const warned = await render(report({ issues: [{ ...issue, severity: 'WARNING' }] }));
    expect(byTestId(warned, 'invalid-mark')).toBeNull();
  });

  it('prints an English company name left to right', async () => {
    const el = await render(report({ companyName: 'Example (UK) Ltd.' }));
    const name = [...el.querySelectorAll('[dir="ltr"]')].map(({ textContent }) => textContent);
    expect(name).toContain('Example (UK) Ltd.');
  });

  it("clears a typed amount, and offers what last year's form carried", async () => {
    const el = await render(report());
    const target = cell(el, 1, 'BUSINESS');
    await click(byTestId(target, 'cell-edit')!);
    expect(target.textContent).toContain('form 1344 carries 3,000');
    await click(button(target, 'Use this amount')!);
    expect(target.querySelector('input')!.value).toBe('3000');
    await click(button(target, 'Clear typed amount')!);
    expect(updateMock).toHaveBeenCalledWith({
      year: 2024,
      input: { cells: [{ column: 'BUSINESS', row: 'OPENING', amount: null }] },
    });
  });

  it('prints and saves what the other loss is', async () => {
    const el = await render(report({ otherLossDetails: 'הפסד ממיזוג' }));
    const heading = byTestId(el, 'heading-OTHER')!;
    expect(heading.textContent).toContain('הפסד ממיזוג');
    await click(byTestId(heading, 'cell-edit')!);
    await type(heading.querySelector('input')!, '  ');
    await click(button(heading, 'Save')!);
    expect(updateMock).toHaveBeenCalledWith({ year: 2024, input: { otherLossDetails: null } });
  });

  it('asks before printing a form with errors', async () => {
    const el = await render(
      report({ issues: [{ id: 'i', code: 'X', severity: 'ERROR', message: 'Too much' }] }),
    );
    await click(button(el, 'Print')!);
    expect(window.confirm).toHaveBeenCalled();
    expect(window.print).not.toHaveBeenCalled();
  });

  it('puts a valid year in the URL', async () => {
    location.search = '?year=1990';
    await render(null);
    expect(navigateMock).toHaveBeenCalledWith(`/reports/1344?year=${new Date().getFullYear() - 1}`, {
      replace: true,
    });
  });

  it('never shows one year as another', async () => {
    const el = await render(report({ year: 2023 }), { fetching: true });
    expect(byTestId(el, 'form-1344-sheet')).toBeNull();
  });
});
