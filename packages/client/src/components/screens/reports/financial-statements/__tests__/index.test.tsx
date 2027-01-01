import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buttonByText, click, typeInto } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import {
  shouldBlockUnsavedChanges,
} from '../../../../../hooks/use-unsaved-changes-guard.js';
import { UserContext, type UserInfo } from '../../../../../providers/user-context.js';
import { FinancialStatements } from '../index.js';
import { serializeSettings } from '../settings-draft.js';
import type { StatementsSettings } from '../settings-types.js';
import { statementsFixture } from './document-fixture.js';
import {
  BALANCE_SHEET_NODES,
  PROFIT_AND_LOSS_NODES,
  reportOf,
  settingsFixture,
} from './fixtures.js';

const {
  useQueryMock,
  navigateMock,
  saveMock,
  initializeMock,
  refetchDocumentMock,
  refetchFinalMock,
  finalizeMock,
  location,
  selects,
} = vi.hoisted(() => ({
  selects: new Map<string, (value: string) => void>(),
  useQueryMock: vi.fn(),
  refetchDocumentMock: vi.fn(async () => undefined),
  refetchFinalMock: vi.fn(async () => undefined),
  finalizeMock: vi.fn(),
  navigateMock: vi.fn(),
  saveMock: vi.fn(),
  initializeMock: vi.fn(),
  location: { search: '?year=2025' },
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

vi.mock('relay-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('relay-runtime')>()),
  readInlineData: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('react-router', () => ({
  useNavigate: () => navigateMock,
  useSearchParams: () => [new URLSearchParams(location.search)],
  Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
    React.createElement('a', { href: to }, children),
}));

vi.mock('../../../../../hooks/use-save-financial-statements-settings.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSaveFinancialStatementsSettings: () => ({
    fetching: false,
    saveFinancialStatementsSettings: saveMock,
  }),
}));

vi.mock('../../../../../hooks/use-finalize-financial-statements.js', () => ({
  useFinalizeFinancialStatements: () => ({
    fetching: false,
    finalizeFinancialStatements: finalizeMock,
  }),
}));

vi.mock('../../../../../hooks/use-initialize-financial-statements-settings.js', () => ({
  useInitializeFinancialStatementsSettings: () => ({
    fetching: false,
    initializeFinancialStatementsSettings: initializeMock,
  }),
}));

vi.mock('../../../../../hooks/use-business-year-range.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../hooks/use-business-year-range.js')>()),
  useBusinessYearRange: () => ({ minYear: 2020, maxYear: 2026, fetching: false }),
}));

// Radix's select needs layout the test DOM does not have. The stand-in keeps each select's handler
// by its value, so a test can choose from one.
vi.mock('../../../../ui/select.js', () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange?: (value: string) => void;
  }) => {
    if (value !== undefined && onValueChange) {
      selects.set(value, onValueChange);
    }
    return React.createElement('div', null, children);
  },
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

type Info = {
  id: string;
  year: number;
  settings: string | null;
  inheritFromYear: number | null;
  balanceSheetTemplateName: string | null;
  profitAndLossTemplateName: string | null;
  finalizedAt: string | null;
  updatedAt: string | null;
};

function info(over: Partial<Info> = {}): Info {
  return {
    id: 'owner:2025',
    year: 2025,
    settings: serializeSettings(settingsFixture()),
    inheritFromYear: null,
    balanceSheetTemplateName: 'Balance sheet 2025',
    profitAndLossTemplateName: 'Profit and loss 2025',
    finalizedAt: null,
    updatedAt: '2026-03-01T10:00:00.000Z',
    ...over,
  };
}

type Variables = Record<string, unknown>;
let templateVariables: Variables[] = [];
let templatePauses: (boolean | undefined)[] = [];
/** What the server answers for the year's document: null when it built none */
let documentAnswer: ReturnType<typeof statementsFixture> | null = statementsFixture();
let documentPauses: (boolean | undefined)[] = [];
/** The copy stored when the year was finalized; null for a year that was not */
let finalAnswer: ReturnType<typeof statementsFixture> | null = null;
let finalPauses: (boolean | undefined)[] = [];
/** The years after the one shown that have settings, and what was asked about them */
let laterYearsWithSettings: number[] = [];
let laterYearsError: Error | undefined;
let laterYearsVariables: Variables[] = [];
let laterYearsPauses: (boolean | undefined)[] = [];

/** Answers each query by its document: the settings and the templates */
function answer(settingsInfo: Info, templatesError?: Error) {
  useQueryMock.mockImplementation(
    ({ query, variables, pause }: { query: string; variables: Variables; pause?: boolean }) => {
      if (query === 'FinancialStatementsQuery') {
        return [{ data: { financialStatementsSettings: settingsInfo }, fetching: false }, vi.fn()];
      }
      if (query === 'StartSettingsLaterYearsQuery') {
        laterYearsVariables.push(variables);
        laterYearsPauses.push(pause);
        const slot = (at: number) => {
          const slotYear = variables[`y${at}`] as number;
          return at > 1 && variables[`w${at}`] !== true
            ? undefined
            : {
                id: `owner:${slotYear}`,
                year: slotYear,
                updatedAt: laterYearsWithSettings.includes(slotYear)
                  ? '2026-02-01T10:00:00.000Z'
                  : null,
              };
        };
        if (laterYearsError) {
          return [{ data: undefined, fetching: false, error: laterYearsError }, vi.fn()];
        }
        return [
          {
            data: pause
              ? undefined
              : { y1: slot(1), y2: slot(2), y3: slot(3), y4: slot(4), y5: slot(5), y6: slot(6) },
            fetching: false,
          },
          vi.fn(),
        ];
      }
      if (query === 'UseStatementsDocumentQuery' && variables['version'] === 'FINAL') {
        finalPauses.push(pause);
        return [
          { data: pause ? undefined : { financialStatements: finalAnswer }, fetching: false },
          refetchFinalMock,
        ];
      }
      if (query === 'UseStatementsDocumentQuery') {
        documentPauses.push(pause);
        return [
          {
            data: pause ? undefined : { financialStatements: documentAnswer },
            fetching: false,
          },
          refetchDocumentMock,
        ];
      }
      if (query === 'StatementTemplatesQuery') {
        templateVariables.push(variables);
        templatePauses.push(pause);
        if (templatesError) {
          return [{ data: undefined, fetching: false, error: templatesError }, vi.fn()];
        }
        return [
          {
            data: pause
              ? undefined
              : {
                  balanceSheet: reportOf('Balance sheet 2025', BALANCE_SHEET_NODES),
                  profitAndLoss: reportOf('Profit and loss 2025', PROFIT_AND_LOSS_NODES),
                },
            fetching: false,
          },
          vi.fn(),
        ];
      }
      throw new Error(`Unexpected query ${query}`);
    },
  );
}

const sentSettings = (): StatementsSettings =>
  JSON.parse((saveMock.mock.calls[0]![0] as { settings: string }).settings) as StatementsSettings;

const rowOf = (el: HTMLElement, key: string): HTMLElement => {
  const row = el.querySelector<HTMLElement>(`[data-row-key="${key}"]`);
  if (!row) {
    throw new Error(`No row "${key}"`);
  }
  return row;
};

/** Opens a row's picker and toggles one template node in it; the list is portaled to the body */
async function toggleLink(el: HTMLElement, rowKey: string, nodeId: string): Promise<void> {
  await click(byTestId(el, `links-${rowKey}`).querySelector('button[aria-haspopup="dialog"]'));
  await click(document.body.querySelector(`[data-node-id="${nodeId}"]`));
}

/** Radix tabs change on mouse down, not on click */
async function openTab(el: HTMLElement, name: string): Promise<void> {
  // by its own text: the Checks tab also holds the number of checks that fail
  const tab = [...el.querySelectorAll('[role="tab"]')].find(
    t => t.firstChild?.textContent === name,
  );
  if (!tab) {
    throw new Error(`No tab "${name}"`);
  }
  await act(async () => {
    tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
}

/** Mounts the screen on a root the test keeps, so it can render it again after the URL moved */
async function renderWithRoot(element: React.ReactElement): Promise<{ root: Root; el: HTMLElement }> {
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(element));
  return { root, el };
}

async function typeIntoArea(area: HTMLTextAreaElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('FinancialStatements', () => {
  beforeEach(() => {
    useQueryMock.mockReset();
    navigateMock.mockClear();
    selects.clear();
    saveMock.mockReset().mockImplementation(async ({ settings }: { settings: string }) => ({
      saved: info({ settings, updatedAt: '2026-03-02T10:00:00.000Z' }),
      refusal: null,
    }));
    initializeMock.mockReset();
    templateVariables = [];
    templatePauses = [];
    documentAnswer = statementsFixture();
    documentPauses = [];
    finalAnswer = null;
    finalPauses = [];
    laterYearsWithSettings = [];
    laterYearsError = undefined;
    laterYearsVariables = [];
    laterYearsPauses = [];
    refetchDocumentMock.mockClear();
    refetchFinalMock.mockClear();
    finalizeMock.mockReset();
    location.search = '?year=2025';
  });
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('shows the year, its templates and the tabs, the document first', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);

    expect(el.querySelector('h2')?.textContent).toBe('Financial statements 2025');
    const templates = byTestId(el, 'statement-templates').textContent;
    expect(templates).toContain('Balance sheet 2025');
    expect(templates).toContain('Profit and loss 2025');
    expect(el.querySelector('[data-testid="template-hint"]')).toBeNull();
    const tabs = [...el.querySelectorAll('[role="tab"]')];
    expect(tabs.map(tab => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([
      ['Document', 'true'],
      // with the number of checks that fail
      ['Checks2', 'false'],
      ['Settings', 'false'],
      ['Balance sheet', 'true'],
      ['Profit and loss', 'false'],
      ['Retained earnings', 'false'],
      ['Notes', 'false'],
      ['Prior year', 'false'],
      ['Wording', 'false'],
      ['Signing', 'false'],
    ]);
    expect(byTestId(el, 'failed-checks-count').textContent).toBe('2');
    expect(byTestId(el, 'statements-document')).toBeTruthy();
    expect(el.querySelector('[data-testid="statements-checks"]')).toBeNull();
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'UseStatementsDocumentQuery',
        variables: { year: 2025, version: 'DRAFT' },
      }),
    );
    expect(documentPauses.at(-1)).toBe(false);
    // the year was never finalized: no switch, and the final copy is not asked for
    expect(el.querySelector('[data-testid="version-switch"]')).toBeNull();
    expect(finalPauses.every(Boolean)).toBe(true);
    expect(byTestId(el, 'open-finalize').textContent).toBe('Finalize');
    expect([...el.querySelectorAll('[role="tab"]')].slice(3).map(tab => tab.textContent)).toEqual([
      'Balance sheet',
      'Profit and loss',
      'Retained earnings',
      'Notes',
      'Prior year',
      'Wording',
      'Signing',
    ]);
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'FinancialStatementsQuery', variables: { year: 2025 } }),
    );
    expect(templateVariables.at(-1)).toEqual({
      balanceSheet: 'Balance sheet 2025',
      profitAndLoss: 'Profit and loss 2025',
      withBalanceSheet: true,
      withProfitAndLoss: true,
    });
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('puts the year it falls back to in the URL', async () => {
    location.search = '?year=soon';
    answer(info({ year: new Date().getFullYear() - 1 }));
    await render(<FinancialStatements />);
    expect(navigateMock).toHaveBeenCalledWith(
      { search: `?year=${new Date().getFullYear() - 1}` },
      { replace: true },
    );
  });

  it('points at the annual audit when a template is missing, and asks for the one there is', async () => {
    answer(info({ profitAndLossTemplateName: null }));
    const el = await render(<FinancialStatements />);

    const hint = byTestId(el, 'template-hint');
    expect(hint.querySelector('a')?.getAttribute('href')).toBe('/workflows/annual-audit/2025');
    expect(byTestId(el, 'statement-templates').textContent).toContain('No template chosen');
    expect(templateVariables.at(-1)).toMatchObject({
      balanceSheet: 'Balance sheet 2025',
      withBalanceSheet: true,
      withProfitAndLoss: false,
    });
  });

  it('starts the settings of a year that has none, from the standard layout', async () => {
    answer(
      info({ settings: null, updatedAt: null, balanceSheetTemplateName: null, profitAndLossTemplateName: null }),
    );
    initializeMock.mockResolvedValue(info());
    const el = await render(<FinancialStatements />);

    expect(byTestId(el, 'no-settings').textContent).toContain('standard layout');
    expect(el.querySelector('[data-testid="settings-editor"]')).toBeNull();
    // a year with no settings has no document to ask for, and no tabs
    expect(documentPauses.every(Boolean)).toBe(true);
    expect(el.querySelector('[role="tab"]')).toBeNull();
    expect(el.querySelector('[data-testid="statements-document"]')).toBeNull();
    // no settings and no templates: nothing is asked about templates
    expect(templatePauses.every(Boolean)).toBe(true);

    await click(byTestId(el, 'start-settings'));
    expect(initializeMock).toHaveBeenCalledWith({ year: 2025, fromStandardLayout: true });
    // the answer of the start is shown without reading the year again
    expect(el.querySelector('[data-testid="no-settings"]')).toBeNull();
    expect(byTestId(el, 'settings-editor')).toBeTruthy();
    expect(byTestId(el, 'statement-templates').textContent).toContain('Balance sheet 2025');
    // and the year's document is asked for now
    expect(documentPauses.at(-1)).toBe(false);
    expect(byTestId(el, 'statements-document')).toBeTruthy();
  });

  it('says which year a start copies from', async () => {
    answer(info({ settings: null, inheritFromYear: 2024 }));
    const el = await render(<FinancialStatements />);
    expect(byTestId(el, 'no-settings').textContent).toContain('copied from 2024');
  });

  it('asks only about the years after the one shown, and offers no choice when none has settings', async () => {
    answer(info({ settings: null }));
    const el = await render(<FinancialStatements />);
    const asked = laterYearsVariables.at(-1)!;
    expect(asked['y1']).toBe(2026);
    // a slot with no year to ask about is switched off
    const current = new Date().getFullYear();
    expect(asked['w2']).toBe(current >= 2027);
    expect(asked['w6']).toBe(current >= 2031);
    expect(el.querySelector('[data-testid="start-source"]')).toBeNull();
    // a year that has settings asks nothing about the others
    cleanup();
    laterYearsPauses = [];
    answer(info());
    await render(<FinancialStatements />);
    expect(laterYearsPauses).toEqual([]);
  });

  it('starts an earlier year from a later year that has settings, or from the standard layout', async () => {
    laterYearsWithSettings = [2026];
    answer(info({ settings: null }));
    initializeMock.mockResolvedValue(undefined);
    const el = await render(<FinancialStatements />);

    const source = byTestId(el, 'start-source');
    const radios = [...source.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map(radio => [radio.value, radio.checked])).toEqual([
      ['later:2026', true],
      ['standard', false],
    ]);
    expect(source.textContent).toContain('Copy from 2026, a later year that has settings');
    // the business's own layout is the default, and the text says what will happen
    expect(byTestId(el, 'no-settings').textContent).toContain('copied from 2026');
    await click(byTestId(el, 'start-settings'));
    expect(initializeMock).toHaveBeenLastCalledWith({ year: 2025, fromYear: 2026 });

    await click(byTestId(el, 'start-from-standard'));
    expect(byTestId(el, 'no-settings').textContent).toContain('standard layout');
    await click(byTestId(el, 'start-settings'));
    expect(initializeMock).toHaveBeenLastCalledWith({ year: 2025, fromStandardLayout: true });
  });

  it('offers the latest earlier year first, then the later ones, and names the year it copies', async () => {
    laterYearsWithSettings = [2026];
    answer(info({ settings: null, inheritFromYear: 2023 }));
    initializeMock.mockResolvedValue(undefined);
    const el = await render(<FinancialStatements />);

    const radios = [
      ...byTestId(el, 'start-source').querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ];
    // the standard layout is offered whatever years have settings, after the business's own
    expect(radios.map(radio => [radio.value, radio.checked])).toEqual([
      ['earlier', true],
      ['later:2026', false],
      ['standard', false],
    ]);
    await click(byTestId(el, 'start-settings'));
    expect(initializeMock).toHaveBeenLastCalledWith({ year: 2025, fromYear: 2023 });
    await click(byTestId(el, 'start-from-later:2026'));
    await click(byTestId(el, 'start-settings'));
    expect(initializeMock).toHaveBeenLastCalledWith({ year: 2025, fromYear: 2026 });
    // the server copies the latest earlier year unless it is told not to
    await click(byTestId(el, 'start-from-standard'));
    expect(byTestId(el, 'no-settings').textContent).toContain('standard layout');
    await click(byTestId(el, 'start-settings'));
    expect(initializeMock).toHaveBeenLastCalledWith({ year: 2025, fromStandardLayout: true });
  });

  it('offers the standard layout beside the earlier year when only that one has settings', async () => {
    answer(info({ settings: null, inheritFromYear: 2024 }));
    const el = await render(<FinancialStatements />);
    const radios = [
      ...byTestId(el, 'start-source').querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ];
    expect(radios.map(radio => [radio.value, radio.checked])).toEqual([
      ['earlier', true],
      ['standard', false],
    ]);
  });

  it('says so when the later years could not be checked, and still starts', async () => {
    laterYearsError = new Error('Made-up failure');
    answer(info({ settings: null, inheritFromYear: 2024 }));
    initializeMock.mockResolvedValue(undefined);
    const el = await render(<FinancialStatements />);
    expect(byTestId(el, 'later-years-error').textContent).toBe(
      'Could not check which later years have settings, so none of them is offered here: Made-up failure',
    );
    await click(byTestId(el, 'start-settings'));
    expect(initializeMock).toHaveBeenLastCalledWith({ year: 2025, fromYear: 2024 });
  });

  it('keeps the empty state when the start failed', async () => {
    answer(info({ settings: null }));
    initializeMock.mockResolvedValue(undefined);
    const el = await render(<FinancialStatements />);
    await click(byTestId(el, 'start-settings'));
    expect(byTestId(el, 'no-settings')).toBeTruthy();
  });

  it('flags the rows with no links and the links the template no longer has', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);

    const flagsOf = (key: string) =>
      [...rowOf(el, key).querySelectorAll(':scope > div [data-flag]')].map(flag =>
        flag.getAttribute('data-flag'),
      );
    expect(flagsOf('cash')).toEqual(['unlinked']);
    expect(flagsOf('customers')).toEqual([]);
    expect(flagsOf('debtors.supplierAdvances')).toEqual(['unlinked']);
    expect(flagsOf('debtors.government')).toEqual([]);
    expect(flagsOf('suppliers')).toEqual(['missing']);
    expect(rowOf(el, 'suppliers').querySelector('[data-missing]')?.textContent).toContain(
      'Not in the template: bs-gone',
    );
    // a linked row shows its nodes by their path
    expect(byTestId(el, 'links-customers').textContent).toContain('נכסים שוטפים > לקוחות');
    const counts = byTestId(el, 'flag-counts').textContent;
    expect(counts).toContain('2 rows are not linked');
    expect(counts).toContain('1 row links to something the template no longer has');

    // the open list says how many accounts each heading has under it; an account says nothing
    await click(byTestId(el, 'links-customers').querySelector('button[aria-haspopup="dialog"]'));
    const factsOf = (nodeId: string) =>
      document.body.querySelector(`[data-node-id="${nodeId}"] [data-option-facts]`);
    expect(factsOf('bs-customers')?.textContent).toBe('1 account');
    expect(factsOf('acc-globex')).toBeNull();
  });

  it('links each statement tab to the dynamic report on its own template and period', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    const linkOf = (statement: string) => {
      const link = byTestId(el, `template-report-${statement}`).querySelector('a')!;
      return {
        name: link.textContent,
        ...Object.fromEntries(new URL(link.href, 'https://example.test').searchParams),
      };
    };
    expect(linkOf('balanceSheet')).toEqual({
      name: 'Balance sheet 2025',
      template: 'Balance sheet 2025',
      from: '1900-01-01',
      to: '2025-12-31',
      owner: 'owner',
    });
    await openTab(el, 'Profit and loss');
    expect(linkOf('profitAndLoss')).toEqual({
      name: 'Profit and loss 2025',
      template: 'Profit and loss 2025',
      from: '2025-01-01',
      to: '2025-12-31',
      owner: 'owner',
    });
  });

  it('says a statement has no template instead of linking to a report', async () => {
    answer(info({ profitAndLossTemplateName: null }));
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Profit and loss');
    const line = byTestId(el, 'template-report-profitAndLoss');
    expect(line.querySelector('a')).toBeNull();
    expect(line.textContent).toContain('No dynamic report template is chosen');
  });

  it('shows the terms of a subtotal read-only, and lets its caption be emptied', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    const subtotal = rowOf(el, 'currentAssets');
    expect(subtotal.textContent).toContain('+ מזומנים ושווי מזומנים');
    // the caption is the only thing to type in it
    expect(subtotal.querySelectorAll('input:not([type="checkbox"])')).toHaveLength(1);
    const label = byTestId(el, 'label-currentAssets') as HTMLInputElement;
    expect(label.value).toBe('סה"כ נכסים שוטפים');
    expect(label.placeholder).toBe('No caption: the figure prints alone');
    await typeInto(label, '');
    expect(el.querySelector('[data-testid="label-needed-currentAssets"]')).toBeNull();
    await click(byTestId(el, 'save-settings'));
    expect(
      sentSettings().statements.balanceSheet.find(row => row.key === 'currentAssets'),
    ).toMatchObject({ kind: 'subtotal', label: '' });
    // and the prior-year tab still has a name for the row
    await openTab(el, 'Prior year');
    expect(
      byTestId(el, 'prior-year').querySelector('[data-prior-key="currentAssets"]')?.textContent,
    ).toContain('Subtotal with no caption');
  });

  it('sets a subtotal to print only over several rows, and offers it on no total', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    const checkbox = rowOf(el, 'currentAssets').querySelector<HTMLElement>('[role="checkbox"]')!;
    expect(checkbox.getAttribute('aria-checked')).toBe('false');
    await click(checkbox);
    await click(byTestId(el, 'save-settings'));
    expect(
      sentSettings().statements.balanceSheet.find(row => row.key === 'currentAssets'),
    ).toMatchObject({ kind: 'subtotal', onlyWithSeveralRows: true });
    await openTab(el, 'Profit and loss');
    expect(rowOf(el, 'netProfit').querySelector('[role="checkbox"]')).toBeNull();
  });

  it('says that a total needs a caption', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Profit and loss');
    const label = byTestId(el, 'label-netProfit') as HTMLInputElement;
    expect(label.placeholder).toBe('');
    await typeInto(label, '');
    expect(byTestId(el, 'label-needed-netProfit').textContent).toContain('A total needs a caption');
  });

  it('chooses how a row that sends balances elsewhere decides, only when it sends them', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    // suppliers sends its debit balances to a note row; cash sends nothing
    await click(buttonByText(rowOf(el, 'suppliers'), 'More options'));
    await click(buttonByText(rowOf(el, 'cash'), 'More options'));
    expect(byTestId(el, 'split-cash')).toBeTruthy();
    const how = byTestId(el, 'split-by-suppliers');
    expect([...how.querySelectorAll('li')].map(line => line.textContent)).toEqual([
      'Per account: each account whose own balance is on the other side moves.',
      'The row as a whole: in a year when the net of the row is on the other side, all of it moves.',
    ]);
    expect(el.querySelector('[data-testid="split-by-cash"]')).toBeNull();
    const suppliers = () =>
      (
        JSON.parse((saveMock.mock.calls.at(-1)![0] as { settings: string }).settings) as StatementsSettings
      ).statements.balanceSheet.find(row => row.key === 'suppliers');

    await act(async () => selects.get('account')!('net'));
    await click(byTestId(el, 'save-settings'));
    expect(suppliers()).toMatchObject({ splitBySignTo: 'debtors.supplierAdvances', splitBy: 'net' });

    // per account is the default, and is not written
    await act(async () => selects.get('net')!('account'));
    await click(byTestId(el, 'save-settings'));
    expect(suppliers()).not.toHaveProperty('splitBy');

    // with no row to send to there is nothing to decide, and nothing is kept
    await act(async () => selects.get('account')!('net'));
    await act(async () => selects.get('debtors.supplierAdvances')!('__none__'));
    expect(el.querySelector('[data-testid="split-by-suppliers"]')).toBeNull();
    await click(byTestId(el, 'save-settings'));
    expect(suppliers()).not.toHaveProperty('splitBy');
    expect(suppliers()).not.toHaveProperty('splitBySignTo');
  });

  it('words the captions, the line under each statement and the zero', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Wording');
    const title = (key: string) => byTestId(el, `title-${key}`) as HTMLInputElement;
    // the standard captions are shown where nothing is typed
    expect(
      ['document', 'balanceSheet', 'profitAndLoss', 'notes', 'contents', 'note', 'currency'].map(
        key => [title(key).value, title(key).placeholder],
      ),
    ).toEqual([
      ['', 'דוחות כספיים'],
      ['', 'מאזן'],
      ['', 'דוח רווח והפסד'],
      ['', 'ביאורים לדוחות הכספיים'],
      ['', 'תוכן העניינים'],
      ['', 'ביאור'],
      ['', 'ש"ח'],
    ]);
    const line = () => byTestId(el, 'integral-line') as HTMLInputElement;
    expect(line().placeholder).toBe('הביאורים המצורפים מהווים חלק בלתי נפרד מהדוחות הכספיים.');
    expect(byTestId(el, 'integral-line-on').getAttribute('aria-checked')).toBe('true');

    await typeInto(title('balanceSheet'), 'דוח על המצב הכספי');
    await typeInto(title('note'), 'באור');
    await typeInto(title('contents'), 'תוכן');
    await typeInto(title('contents'), '  ');
    await typeInto(line(), 'הבאורים הם חלק מהדוחות.');
    await act(async () => selects.get('statements:-')!('statements:0'));
    await click(byTestId(el, 'save-settings'));
    const first = sentSettings();
    // a caption left blank is not sent, and the dash, the default, is not written
    expect(first.titles).toEqual({ balanceSheet: 'דוח על המצב הכספי', note: 'באור' });
    expect(first.texts).toEqual({ integralNotesLine: 'הבאורים הם חלק מהדוחות.' });
    expect(first.zeroText).toEqual({ statements: '0' });

    // an empty line is the standard one; switched off, it is sent as an empty text
    await typeInto(line(), '');
    await typeInto(title('balanceSheet'), '');
    await typeInto(title('note'), '');
    await act(async () => selects.get('statements:0')!('statements:-'));
    await act(async () => selects.get('notes:-')!('notes:0'));
    await click(byTestId(el, 'save-settings'));
    const second = JSON.parse(
      (saveMock.mock.calls[1]![0] as { settings: string }).settings,
    ) as StatementsSettings;
    expect(second).not.toHaveProperty('titles');
    expect(second).not.toHaveProperty('texts');
    expect(second.zeroText).toEqual({ notes: '0' });

    await click(byTestId(el, 'integral-line-on'));
    expect(el.querySelector('[data-testid="integral-line"]')).toBeNull();
    await click(byTestId(el, 'save-settings'));
    expect(
      (JSON.parse((saveMock.mock.calls[2]![0] as { settings: string }).settings) as StatementsSettings)
        .texts,
    ).toEqual({ integralNotesLine: '' });
    // and on again: the standard line
    await click(byTestId(el, 'integral-line-on'));
    expect(line().value).toBe('');
  });

  it('keeps a line of the person’s own while the line is switched off', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Wording');
    await typeInto(byTestId(el, 'integral-line') as HTMLInputElement, 'שורה בדויה.');
    await click(byTestId(el, 'integral-line-on'));
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings().texts).toEqual({ integralNotesLine: '' });
    await click(byTestId(el, 'integral-line-on'));
    expect((byTestId(el, 'integral-line') as HTMLInputElement).value).toBe('שורה בדויה.');
    await click(byTestId(el, 'save-settings'));
    expect(
      (JSON.parse((saveMock.mock.calls[1]![0] as { settings: string }).settings) as StatementsSettings)
        .texts,
    ).toEqual({ integralNotesLine: 'שורה בדויה.' });
  });

  it('lets the span of a header group be emptied and typed again', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Notes');
    const note = el.querySelector<HTMLElement>('[data-note-key="shareCapital"]')!;
    await click(note.querySelector('[data-testid="add-header-group"]'));
    const span = () =>
      note.querySelector<HTMLInputElement>('[data-header-group="0"] [aria-label^="Columns"]')!;
    expect(span().value).toBe('2');
    await typeInto(span(), '');
    // empty while typing: marked, and the group keeps its span
    expect(span().value).toBe('');
    expect(span().getAttribute('aria-invalid')).toBe('true');
    expect(note.querySelector('[data-testid="header-groups-mismatch"]')).toBeNull();
    await typeInto(span(), '1');
    expect(span().getAttribute('aria-invalid')).toBeNull();
    expect(note.querySelector('[data-testid="header-groups-mismatch"]')?.textContent).toBe(
      'The groups span 1 columns, and the table has 2.',
    );
    // not a span: nothing changes, and leaving the field shows the span again
    await typeInto(span(), '0');
    expect(span().getAttribute('aria-invalid')).toBe('true');
    await act(async () => {
      span().focus();
      span().blur();
    });
    expect(span().value).toBe('1');
  });

  it('opens with the wording the settings came with', async () => {
    const settings = settingsFixture();
    settings.titles = { currency: 'אלפי ש"ח' };
    settings.texts = { integralNotesLine: '' };
    settings.zeroText = { notes: '0' };
    answer(info({ settings: serializeSettings(settings) }));
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Wording');
    expect((byTestId(el, 'title-currency') as HTMLInputElement).value).toBe('אלפי ש"ח');
    expect(byTestId(el, 'integral-line-on').getAttribute('aria-checked')).toBe('false');
    expect(el.querySelector('[data-testid="integral-line"]')).toBeNull();
    expect(selects.has('notes:0')).toBe(true);
    expect(selects.has('statements:-')).toBe(true);
  });

  it('prints the dividend without brackets, and a line for the auditor to sign on', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Retained earnings');
    const brackets = byTestId(el, 'dividend-in-brackets');
    expect(brackets.getAttribute('aria-checked')).toBe('true');
    await click(brackets);
    await openTab(el, 'Signing');
    const signature = byTestId(el, 'auditor-signature-line');
    expect(signature.getAttribute('aria-checked')).toBe('false');
    await click(signature);
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings().retainedEarnings).toMatchObject({ dividendInBrackets: false });
    expect(sentSettings().auditorReport).toMatchObject({ signatureLine: true });

    // back to the defaults, which are not written
    await click(byTestId(el, 'auditor-signature-line'));
    await openTab(el, 'Retained earnings');
    await click(byTestId(el, 'dividend-in-brackets'));
    await click(byTestId(el, 'save-settings'));
    const second = JSON.parse(
      (saveMock.mock.calls[1]![0] as { settings: string }).settings,
    ) as StatementsSettings;
    expect(second.retainedEarnings).not.toHaveProperty('dividendInBrackets');
    expect(second.auditorReport).not.toHaveProperty('signatureLine');
  });

  it('marks the last row of a table as its total, and groups its columns', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Notes');
    const note = el.querySelector<HTMLElement>('[data-note-key="shareCapital"]')!;
    const within = (testId: string) => note.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
    expect(within('table-total-row').getAttribute('aria-checked')).toBe('false');
    await click(within('table-total-row'));

    // the first group takes every column, so the next one is too many
    await click(within('add-header-group'));
    expect(note.querySelector('[data-testid="header-groups-mismatch"]')).toBeNull();
    await click(within('add-header-group'));
    expect(within('header-groups-mismatch').textContent).toBe(
      'The groups span 3 columns, and the table has 2.',
    );
    const group = (at: number, name: string) =>
      note.querySelector<HTMLInputElement>(`[data-header-group="${at}"] [aria-label^="${name}"]`)!;
    await typeInto(group(0, 'Columns'), '1');
    expect(note.querySelector('[data-testid="header-groups-mismatch"]')).toBeNull();
    await typeInto(group(1, 'Caption'), 'ליום 31 בדצמבר');
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings().notes[2]!.blocks).toEqual([
      {
        type: 'table',
        columns: ['', 'רשום'],
        rows: [['מניות רגילות', '1,000']],
        totalRow: true,
        headerGroups: [
          { label: '', span: 1 },
          { label: 'ליום 31 בדצמבר', span: 1 },
        ],
      },
    ]);

    // without groups and without a total the table is as it was
    await click(note.querySelector('[aria-label="Remove group 2"]'));
    await click(note.querySelector('[aria-label="Remove group 1"]'));
    await click(within('table-total-row'));
    await click(byTestId(el, 'save-settings'));
    expect(
      (JSON.parse((saveMock.mock.calls[1]![0] as { settings: string }).settings) as StatementsSettings)
        .notes[2]!.blocks,
    ).toEqual([{ type: 'table', columns: ['', 'רשום'], rows: [['מניות רגילות', '1,000']] }]);
  });

  it("shows the server's refusal of header groups that do not cover the columns", async () => {
    const refusal =
      'Note "shareCapital": the header groups of its table span 3 columns, and the table has 2.';
    saveMock.mockResolvedValue({ saved: null, refusal: [refusal] });
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Notes');
    const note = el.querySelector<HTMLElement>('[data-note-key="shareCapital"]')!;
    await click(note.querySelector('[data-testid="add-header-group"]'));
    await click(note.querySelector('[data-testid="add-header-group"]'));
    await click(byTestId(el, 'save-settings'));
    expect(byTestId(el, 'save-refusal').textContent).toContain(refusal);
    // the draft is kept, with what the form says about it
    expect(byTestId(el, 'unsaved')).toBeTruthy();
    expect(note.querySelector('[data-testid="header-groups-mismatch"]')).toBeTruthy();
  });

  it('saves the whole settings with an edited label and new links', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    const save = byTestId(el, 'save-settings') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(el.querySelector('[data-testid="unsaved"]')).toBeNull();

    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'מזומנים בבנקים');
    await toggleLink(el, 'cash', 'bs-current');
    await toggleLink(el, 'debtors.supplierAdvances', 'bs-advances');
    expect(byTestId(el, 'unsaved')).toBeTruthy();
    expect(save.disabled).toBe(false);
    // the row is linked now, so its flag is gone
    expect(rowOf(el, 'cash').querySelector(':scope > div [data-flag]')).toBeNull();

    await click(save);
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect((saveMock.mock.calls[0]![0] as { year: number }).year).toBe(2025);
    const expected = settingsFixture();
    const [, cash, , debtors] = expected.statements.balanceSheet;
    if (cash?.kind !== 'item' || debtors?.kind !== 'item') {
      throw new Error('The fixture changed');
    }
    cash.label = 'מזומנים בבנקים';
    cash.nodeIds = ['bs-current'];
    debtors.noteRows![1]!.nodeIds = ['bs-advances'];
    expect(sentSettings()).toEqual(expected);

    // what the server stored is the new baseline
    expect(el.querySelector('[data-testid="unsaved"]')).toBeNull();
    expect(byTestId(el, 'all-saved')).toBeTruthy();
    expect((byTestId(el, 'label-cash') as HTMLInputElement).value).toBe('מזומנים בבנקים');
  });

  it('removes a link from its chip', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await click(byTestId(el, 'links-suppliers').querySelector('li button'));
    await click(byTestId(el, 'save-settings'));
    const suppliers = sentSettings().statements.balanceSheet.find(row => row.key === 'suppliers');
    expect(suppliers).toMatchObject({ nodeIds: [] });
  });

  it('adds a note row to an item', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await click(byTestId(el, 'add-note-row-customers'));
    expect(rowOf(el, 'customers.row1')).toBeTruthy();
    await click(byTestId(el, 'save-settings'));
    const customers = sentSettings().statements.balanceSheet.find(row => row.key === 'customers');
    expect(customers).toMatchObject({
      noteRows: [{ key: 'customers.row1', label: 'שורה חדשה', nodeIds: [] }],
    });
  });

  it("lists the server's sentences when it refuses the settings, and keeps the draft", async () => {
    answer(info());
    saveMock.mockResolvedValue({
      saved: null,
      refusal: [
        'The row "currentAssets" adds up "nothing", which is not an item, a subtotal or a total of the same statement.\nThe item "debtors" points at the note "gone", which does not exist.',
      ],
    });
    const el = await render(<FinancialStatements />);
    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    await click(byTestId(el, 'save-settings'));

    const sentences = [...byTestId(el, 'save-refusal').querySelectorAll('li')].map(
      li => li.textContent,
    );
    expect(sentences).toEqual([
      'The row "currentAssets" adds up "nothing", which is not an item, a subtotal or a total of the same statement.',
      'The item "debtors" points at the note "gone", which does not exist.',
    ]);
    expect(byTestId(el, 'unsaved')).toBeTruthy();
    expect((byTestId(el, 'label-cash') as HTMLInputElement).value).toBe('קופה');

    // a save that goes through clears the list
    saveMock.mockImplementation(async ({ settings }: { settings: string }) => ({
      saved: info({ settings }),
      refusal: null,
    }));
    await click(byTestId(el, 'save-settings'));
    expect(el.querySelector('[data-testid="save-refusal"]')).toBeNull();
  });

  it('edits the notes: a text, the reviewed mark, the order and a new note', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Notes');

    const text = byTestId(el, 'note-text-general-0') as HTMLTextAreaElement;
    expect(text.getAttribute('dir')).toBe('rtl');
    expect(text.parentElement?.textContent).toContain('{{company}} {{year}} {{priorYear}}');
    // a text all in English reads left to right while it is typed
    await typeIntoArea(text, 'Example (UK) Ltd. sells software.');
    expect(text.getAttribute('dir')).toBe('ltr');
    await typeIntoArea(text, '{{company}} עוסקת בפיתוח תוכנה.');
    expect(text.getAttribute('dir')).toBe('rtl');
    await click(byTestId(el, 'note-reviewed-general'));
    await click(buttonByText(el, 'Add a note'));
    await click(el.querySelector('[aria-label="Move כללי down"]'));
    await click(byTestId(el, 'save-settings'));

    const { notes } = sentSettings();
    expect(notes.map(note => note.key)).toEqual(['debtors', 'general', 'shareCapital', 'note1']);
    expect(notes[1]).toEqual({
      key: 'general',
      title: 'כללי',
      reviewed: true,
      blocks: [{ type: 'text', body: '{{company}} עוסקת בפיתוח תוכנה.' }],
    });
  });

  it('moves and removes the blocks of a note', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Notes');
    await typeIntoArea(byTestId(el, 'note-text-general-0') as HTMLTextAreaElement, 'טקסט');
    await click(byTestId(el, 'add-table-general'));
    await click(byTestId(el, 'add-text-general'));
    expect((byTestId(el, 'block-up-general-0') as HTMLButtonElement).disabled).toBe(true);
    expect((byTestId(el, 'block-down-general-2') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId(el, 'block-up-general-1').getAttribute('aria-label')).toBe(
      'Move the Table block up',
    );
    // the table goes above the text, and the empty text at the end is removed
    await click(byTestId(el, 'block-up-general-1'));
    await click(byTestId(el, 'block-remove-general-2'));
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings().notes[0]!.blocks).toEqual([
      { type: 'table', columns: [''], rows: [] },
      { type: 'text', body: 'טקסט' },
    ]);
    // and back down
    await click(byTestId(el, 'block-down-general-0'));
    await click(byTestId(el, 'save-settings'));
    expect(
      (JSON.parse((saveMock.mock.calls[1]![0] as { settings: string }).settings) as StatementsSettings)
        .notes[0]!.blocks.map(block => block.type),
    ).toEqual(['text', 'table']);
  });

  it('says how to write bold text in a note', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Notes');
    expect(byTestId(el, 'note-text-general-0').parentElement?.textContent).toContain(
      '**1. Heading**',
    );
  });

  it('chooses the note an item refers to, and none', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    expect(byTestId(el, 'note-of-debtors').textContent).toContain('Note that details it');
    // the debtors item names the debtors note; its select is the one that holds that value
    await act(async () => selects.get('debtors')!('general'));
    await click(byTestId(el, 'save-settings'));
    const debtors = () =>
      (
        JSON.parse((saveMock.mock.calls.at(-1)![0] as { settings: string }).settings) as StatementsSettings
      ).statements.balanceSheet.find(row => row.key === 'debtors');
    expect(debtors()).toMatchObject({ noteKey: 'general' });

    await act(async () => selects.get('general')!('__no_note__'));
    await click(byTestId(el, 'save-settings'));
    expect(debtors()).not.toHaveProperty('noteKey');
  });

  it('types, remarks and removes prior-year amounts', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Prior year');
    const section = byTestId(el, 'prior-year');
    const keysOf = (group: string) =>
      [...section.querySelectorAll(`[data-prior-group="${group}"] [data-prior-key]`)].map(row =>
        row.getAttribute('data-prior-key'),
      );
    // every row with a figure, in print order; a heading has none
    expect(keysOf('balanceSheet')).toEqual([
      'cash',
      'customers',
      'debtors',
      'debtors.government',
      'debtors.supplierAdvances',
      'currentAssets',
      'suppliers',
      'retainedEarnings',
    ]);
    expect(keysOf('profitAndLoss')).toEqual(['revenues', 'operatingExpenses', 'netProfit']);
    expect(keysOf('retainedEarnings')).toEqual([
      'retainedEarningsMovement.opening',
      'retainedEarningsMovement.profit',
      'retainedEarningsMovement.dividend',
      'retainedEarningsMovement.closing',
    ]);
    const amount = (key: string) => byTestId(el, `prior-amount-${key}`) as HTMLInputElement;
    const remark = (key: string) => byTestId(el, `prior-remark-${key}`) as HTMLInputElement;
    // the override the settings came with
    expect(amount('debtors.government').value).toBe('1200');
    expect(remark('debtors.government').value).toBe('reclassified');
    // a row with no amount has no remark to type yet
    expect(remark('customers').disabled).toBe(true);
    expect(el.querySelector('[data-testid="prior-remove-customers"]')).toBeNull();

    // an amount with no remark, one with a remark, and a negative one typed sign first
    await typeInto(amount('customers'), '1,500');
    expect(remark('customers').disabled).toBe(false);
    await typeInto(amount('retainedEarningsMovement.opening'), '30000.5');
    await typeInto(remark('retainedEarningsMovement.opening'), 'לפי הדוחות החתומים');
    await typeInto(amount('netProfit'), '-');
    expect(amount('netProfit').getAttribute('aria-invalid')).toBe('true');
    await typeInto(amount('netProfit'), '-250');
    // the remark of an existing override is cleared, and the override stays
    await typeInto(remark('debtors.government'), '');
    await click(byTestId(el, 'save-settings'));
    // a row with no remark is sent with none: the server then prints no footnote for it
    expect(sentSettings().priorOverrides).toEqual({
      'debtors.government': { amount: 1200 },
      customers: { amount: 1500 },
      'retainedEarningsMovement.opening': { amount: 30_000.5, remark: 'לפי הדוחות החתומים' },
      netProfit: { amount: -250 },
    });
    expect(byTestId(el, 'prior-year').textContent).toContain('The remark is optional');
    expect(byTestId(el, 'prior-year').textContent).not.toMatch(/refuse/i);

    // removing: by the button, and by emptying the amount
    await click(byTestId(el, 'prior-remove-customers'));
    await typeInto(amount('netProfit'), '');
    expect(amount('customers').value).toBe('');
    expect(remark('netProfit').disabled).toBe(true);
    await click(byTestId(el, 'save-settings'));
    expect(
      Object.keys(
        (JSON.parse((saveMock.mock.calls[1]![0] as { settings: string }).settings) as StatementsSettings)
          .priorOverrides,
      ),
    ).toEqual(['debtors.government', 'retainedEarningsMovement.opening']);
  });

  it('does not read a comma that is no thousands separator, and says so in the field', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Prior year');
    const amount = (key: string) => byTestId(el, `prior-amount-${key}`) as HTMLInputElement;
    const focus = (input: HTMLInputElement) => act(async () => input.focus());
    const blur = (input: HTMLInputElement) => act(async () => input.blur());

    // "1,5" may be a decimal comma: the row gets no amount, not 15, and not the 1 typed first
    await focus(amount('customers'));
    await typeInto(amount('customers'), '1');
    await typeInto(amount('customers'), '1,5');
    expect(amount('customers').getAttribute('aria-invalid')).toBe('true');
    expect(byTestId(el, 'prior-amount-customers-invalid').textContent).toBe(
      'Not an amount, so the row has none. Write 1500 or 1,500.',
    );
    // and it stays in sight after the field is left
    await blur(amount('customers'));
    expect(amount('customers').value).toBe('1,5');
    expect(amount('customers').getAttribute('aria-invalid')).toBe('true');

    // a row that had an amount keeps it, with its remark
    await focus(amount('debtors.government'));
    await typeInto(amount('debtors.government'), '1,20');
    expect(byTestId(el, 'prior-amount-debtors.government-invalid').textContent).toBe(
      'Not an amount, so the row keeps 1200. Write 1500 or 1,500.',
    );
    // nothing of the draft changed: neither row took a figure from the text
    expect(el.querySelector('[data-testid="unsaved"]')).toBeNull();

    // finished as a grouped figure, it is read
    await typeInto(amount('debtors.government'), '1,250');
    expect(el.querySelector('[data-testid="prior-amount-debtors.government-invalid"]')).toBeNull();
    await typeInto(amount('customers'), '1.5');
    expect(amount('customers').getAttribute('aria-invalid')).toBeNull();
    await click(byTestId(el, 'save-settings'));
    expect(
      sentSettings().priorOverrides,
    ).toEqual({
      'debtors.government': { amount: 1250, remark: 'reclassified' },
      customers: { amount: 1.5 },
    });
  });

  it('gives back the remark of an amount that was emptied and typed again', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Prior year');
    const amount = byTestId(el, 'prior-amount-debtors.government') as HTMLInputElement;
    const remark = () => byTestId(el, 'prior-remark-debtors.government') as HTMLInputElement;
    await typeInto(amount, '');
    // no amount: nothing of the row is saved, and the remark waits, shown but not editable
    expect(remark().disabled).toBe(true);
    expect(remark().value).toBe('reclassified');
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings().priorOverrides).toEqual({});
    await typeInto(amount, '900');
    expect(remark().disabled).toBe(false);
    await click(byTestId(el, 'save-settings'));
    expect(
      (JSON.parse((saveMock.mock.calls[1]![0] as { settings: string }).settings) as StatementsSettings)
        .priorOverrides,
    ).toEqual({ 'debtors.government': { amount: 900, remark: 'reclassified' } });

    // removed with its button, the remark is gone for good
    await click(byTestId(el, 'prior-remove-debtors.government'));
    expect(remark().value).toBe('');
    await typeInto(amount, '700');
    expect(remark().value).toBe('');
  });

  it('lists a prior-year amount whose row is gone, to be removed', async () => {
    const settings = settingsFixture();
    settings.priorOverrides = { gone: { amount: 5, remark: 'ישן' } };
    answer(info({ settings: serializeSettings(settings) }));
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Prior year');
    expect(byTestId(el, 'prior-orphans').textContent).toContain('gone');
    await click(byTestId(el, 'prior-remove-gone'));
    expect(el.querySelector('[data-testid="prior-orphans"]')).toBeNull();
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings().priorOverrides).toEqual({});
  });

  it('edits who signs', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Signing');
    await typeInto(byTestId(el, 'company-name') as HTMLInputElement, 'אקמה תוכנה בע"מ');
    await typeInto(byTestId(el, 'approval-date') as HTMLInputElement, '2026-03-15');
    await click(byTestId(el, 'add-signatory'));
    const [name, title] = byTestId(el, 'signing').querySelectorAll<HTMLInputElement>(
      '[data-signatory="0"] input',
    );
    await typeInto(name!, 'דנה לוי');
    await typeInto(title!, 'דירקטורית');
    await click(byTestId(el, 'save-settings'));

    const sent = sentSettings();
    expect(sent.company).toEqual({ nameOverride: 'אקמה תוכנה בע"מ' });
    expect(sent.approval).toEqual({
      date: '2026-03-15',
      signatories: [{ name: 'דנה לוי', title: 'דירקטורית' }],
    });
  });

  it('applies the structure dialog to the draft only when its JSON holds settings', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await click(byTestId(el, 'open-structure'));
    const area = document.body.querySelector<HTMLTextAreaElement>(
      '[data-testid="structure-json"]',
    )!;
    expect(JSON.parse(area.value)).toEqual(settingsFixture());

    await typeIntoArea(area, '{ broken');
    await click(document.body.querySelector('[data-testid="apply-structure"]'));
    expect(
      document.body.querySelector('[data-testid="structure-problem"]')?.textContent,
    ).toContain('not valid JSON');
    expect(el.querySelector('[data-testid="unsaved"]')).toBeNull();

    const next = settingsFixture();
    next.statements.profitAndLoss = next.statements.profitAndLoss.filter(
      row => row.key !== 'operatingExpenses',
    );
    await typeIntoArea(area, JSON.stringify(next));
    await click(document.body.querySelector('[data-testid="apply-structure"]'));
    expect(document.body.querySelector('[data-testid="structure-json"]')).toBeNull();
    expect(byTestId(el, 'unsaved')).toBeTruthy();
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings()).toEqual(next);
  });

  it('says so when the templates cannot be read', async () => {
    answer(info(), new Error('Template is gone'));
    const el = await render(<FinancialStatements />);
    expect(byTestId(el, 'templates-error').textContent).toContain('Template is gone');
    // without the template nothing can be called missing
    expect(el.querySelector('[data-flag="missing"]')).toBeNull();
  });

  it('keeps what was typed while a save was on its way, as changes not saved yet', async () => {
    answer(info());
    let finish!: (result: unknown) => void;
    saveMock.mockImplementation(
      ({ settings }: { settings: string }) =>
        new Promise(resolve => {
          finish = () =>
            resolve({ saved: info({ settings, updatedAt: '2026-03-02T10:00:00.000Z' }), refusal: null });
        }),
    );
    const el = await render(<FinancialStatements />);
    const cash = () => byTestId(el, 'label-cash') as HTMLInputElement;
    await typeInto(cash(), 'קופה');
    await click(byTestId(el, 'save-settings'));
    // typed before the server answered
    await typeInto(cash(), 'קופה ובנקים');
    await act(async () => finish(undefined));

    expect(cash().value).toBe('קופה ובנקים');
    expect(byTestId(el, 'unsaved')).toBeTruthy();
    expect((byTestId(el, 'save-settings') as HTMLButtonElement).disabled).toBe(false);
    // the next save sends it
    await click(byTestId(el, 'save-settings'));
    const second = JSON.parse(
      (saveMock.mock.calls[1]![0] as { settings: string }).settings,
    ) as StatementsSettings;
    expect(second.statements.balanceSheet[1]).toMatchObject({ key: 'cash', label: 'קופה ובנקים' });
  });

  it('drops the copy a save left when the year changes, so a later read of the year wins', async () => {
    const theirs = settingsFixture();
    const [, cashRow] = theirs.statements.balanceSheet;
    cashRow!.label = 'מזומנים של מישהו אחר';
    answer(info());
    const Screen = () => <FinancialStatements />;
    const { root, el } = await renderWithRoot(<Screen />);
    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    await click(byTestId(el, 'save-settings'));

    location.search = '?year=2024';
    answer(info({ id: 'owner:2024', year: 2024, settings: null }));
    await act(async () => root.render(<Screen key="a" />));
    expect(byTestId(el, 'no-settings')).toBeTruthy();

    // back in 2025, which someone else has saved since
    location.search = '?year=2025';
    answer(info({ settings: serializeSettings(theirs), updatedAt: '2026-04-01T10:00:00.000Z' }));
    await act(async () => root.render(<Screen key="a" />));
    expect((byTestId(el, 'label-cash') as HTMLInputElement).value).toBe('מזומנים של מישהו אחר');
    await act(async () => root.unmount());
    el.remove();
  });

  it('asks before another page of the app is opened over unsaved changes', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    const leaving = (pathname: string, search: string) =>
      shouldBlockUnsavedChanges({
        currentLocation: { pathname: '/reports/financial-statements', search: '?year=2025' },
        nextLocation: { pathname, search },
        historyAction: 'PUSH',
      } as Parameters<typeof shouldBlockUnsavedChanges>[0]);
    expect(leaving('/charges', '')).toBe(false);
    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    expect(leaving('/charges', '')).toBe(true);
    // another year is this screen's own state: the year picker asks about it
    expect(leaving('/reports/financial-statements', '?year=2024')).toBe(false);
    await click(byTestId(el, 'save-settings'));
    expect(leaving('/charges', '')).toBe(false);
  });

  it('never gives a new note row or note the key of one that was removed', async () => {
    const settings = settingsFixture();
    // an override that outlived its row, and a row the saved settings have
    settings.priorOverrides = { 'customers.row4': { amount: 5 } };
    const [, , customers] = settings.statements.balanceSheet;
    if (customers?.kind !== 'item') {
      throw new Error('The fixture changed');
    }
    customers.noteRows = [{ key: 'customers.row2', label: 'שורה ישנה', nodeIds: [] }];
    settings.notes.push({ key: 'note7', title: 'ביאור ישן', reviewed: true, blocks: [] });
    answer(info({ settings: serializeSettings(settings) }));
    const el = await render(<FinancialStatements />);

    // remove the saved row, then add one: not row2 again, and not the override's row4
    await click(rowOf(el, 'customers').querySelector('[aria-label="Remove שורה ישנה"]'));
    await click(buttonByText(rowOf(el, 'customers'), 'Add a note row'));
    await click(buttonByText(rowOf(el, 'customers'), 'Add a note row'));
    await openTab(el, 'Notes');
    await click(el.querySelector('[aria-label="Remove ביאור ישן"]'));
    await click(buttonByText(document.body, 'Remove'));
    await click(buttonByText(el, 'Add a note'));
    await click(byTestId(el, 'save-settings'));
    const sent = sentSettings();
    expect(
      sent.statements.balanceSheet.flatMap(row =>
        row.kind === 'item' && row.key === 'customers' ? row.noteRows!.map(r => r.key) : [],
      ),
    ).toEqual(['customers.row5', 'customers.row6']);
    expect(sent.notes.at(-1)!.key).toBe('note8');
  });

  it('asks before a note, or a block that holds something, is removed', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await openTab(el, 'Notes');
    const dialogText = () => document.body.querySelector('[role="dialog"]')?.textContent ?? '';

    // a table with a row: asked, and kept on Cancel
    await click(byTestId(el, 'block-remove-shareCapital-0'));
    expect(dialogText()).toContain('Remove the Table block of הון מניות?');
    await click(buttonByText(document.body, 'Cancel'));
    expect(byTestId(el, 'block-remove-shareCapital-0')).toBeTruthy();
    // the note itself: asked, and removed on Remove
    await click(el.querySelector('[aria-label="Remove הון מניות"]'));
    expect(dialogText()).toContain('Remove the note הון מניות?');
    await click(buttonByText(document.body, 'Remove'));
    expect(el.querySelector('[data-note-key="shareCapital"]')).toBeNull();
    // an empty text is nothing to ask about
    await click(byTestId(el, 'block-remove-general-0'));
    await click(byTestId(el, 'save-settings'));
    expect(sentSettings().notes.map(note => [note.key, note.blocks.length])).toEqual([
      ['general', 0],
      ['debtors', 1],
    ]);
  });

  it('says in the settings that the year is finalized, and what a change then means', async () => {
    answer(info());
    const draftOnly = await render(<FinancialStatements />);
    expect(draftOnly.querySelector('[data-testid="settings-finalized"]')).toBeNull();
    cleanup();
    documentAnswer = statementsFixture(finalized({ differsFromFinal: false }));
    finalAnswer = statementsFixture(finalized({ status: 'FINAL' }));
    answer(info({ finalizedAt: '2026-04-01T09:00:00.000Z' }));
    const el = await render(<FinancialStatements />);
    expect(byTestId(el, 'settings-finalized').textContent).toContain(
      'The statements of 2025 are finalized.',
    );
    expect(byTestId(el, 'settings-finalized').textContent).toContain('finalized again');
  });

  it('names the business the statements belong to when the user has several', async () => {
    answer(info());
    const context = (memberships: { businessId: string; businessName: string }[]) =>
      ({
        userContext: {
          context: {
            memberships: memberships.map(membership => ({ ...membership, role: 'business_owner' })),
            activeReadScope: memberships.map(membership => membership.businessId),
          },
        } as unknown as UserInfo,
        setUserContext: () => undefined,
      }) satisfies React.ContextType<typeof UserContext>;
    const one = await render(
      <UserContext.Provider value={context([{ businessId: 'owner', businessName: 'אקמה תוכנה' }])}>
        <FinancialStatements />
      </UserContext.Provider>,
    );
    expect(one.querySelector('[data-testid="statements-business"]')).toBeNull();
    cleanup();
    const el = await render(
      <UserContext.Provider
        value={context([
          { businessId: 'other', businessName: 'גלובקס מדיה' },
          { businessId: 'OWNER', businessName: 'אקמה תוכנה' },
        ])}
      >
        <FinancialStatements />
      </UserContext.Provider>,
    );
    // the business the settings came from, not the first in the list
    expect(byTestId(el, 'statements-business').textContent).toContain('אקמה תוכנה');
  });

  it('shows a document that could not be read again as an earlier read, not to be printed', async () => {
    answer(info());
    const answerAll = useQueryMock.getMockImplementation()!;
    const retry = vi.fn(async () => undefined);
    useQueryMock.mockImplementation((options: { query: string }) =>
      options.query === 'UseStatementsDocumentQuery'
        ? [
            {
              data: { financialStatements: documentAnswer },
              fetching: false,
              error: new Error('The ledger is busy'),
            },
            retry,
          ]
        : answerAll(options),
    );
    const el = await render(<FinancialStatements />);
    const stale = byTestId(el, 'document-stale');
    expect(stale.textContent).toContain('Could not read the financial statements again');
    expect(stale.textContent).toContain('The ledger is busy');
    expect(stale.className).toContain('print:hidden');
    expect(byTestId(el, 'statements-document')).toBeTruthy();
    expect((byTestId(el, 'print') as HTMLButtonElement).disabled).toBe(true);
    await click(byTestId(el, 'document-retry'));
    expect(retry).toHaveBeenCalledTimes(1);
    // the checks are of the same earlier read, and say so too
    await openTab(el, 'Checks');
    expect(byTestId(el, 'document-stale')).toBeTruthy();
  });

  it('sends each save with when the settings it changes were stored, and chains the saves', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    const cash = byTestId(el, 'label-cash') as HTMLInputElement;
    await typeInto(cash, 'קופה');
    await click(byTestId(el, 'save-settings'));
    // the read the draft started from
    expect(saveMock.mock.calls[0]![0]).toMatchObject({
      year: 2025,
      expectedUpdatedAt: info().updatedAt,
    });
    await typeInto(cash, 'קופה ובנקים');
    await click(byTestId(el, 'save-settings'));
    // then what the first save answered
    expect(saveMock.mock.calls[1]![0]).toMatchObject({
      expectedUpdatedAt: '2026-03-02T10:00:00.000Z',
    });
  });

  describe('a save refused because the settings changed since they were read', () => {
    const changed =
      'The settings of the financial statements of 2025 were changed since they were read; read them again and make your change to what they are now.';
    const cash = (el: HTMLElement) => byTestId(el, 'label-cash') as HTMLInputElement;
    const customers = (el: HTMLElement) => byTestId(el, 'label-customers') as HTMLInputElement;
    /** What someone else saved meanwhile, from the next read on */
    const someoneElseSaves = (change: (settings: StatementsSettings) => void) => {
      const theirs = settingsFixture();
      change(theirs);
      answer(info({ settings: serializeSettings(theirs), updatedAt: '2026-05-01T08:00:00.000Z' }));
    };
    const acceptSaves = () =>
      saveMock.mockImplementation(async ({ settings }: { settings: string }) => ({
        saved: info({ settings, updatedAt: '2026-05-01T09:00:00.000Z' }),
        refusal: null,
      }));

    /** The label of the cash row is typed, and its save refused */
    async function refusedSave(): Promise<HTMLElement> {
      answer(info());
      saveMock.mockResolvedValue({ saved: null, refusal: [changed] });
      const el = await render(<FinancialStatements />);
      await typeInto(cash(el), 'קופה');
      await click(byTestId(el, 'save-settings'));
      // its own choice, not a list of problems; nothing was sent again, and the draft is whole
      expect(byTestId(el, 'save-conflict').textContent).toContain(changed);
      expect(el.querySelector('[data-testid="save-refusal"]')).toBeNull();
      expect(saveMock).toHaveBeenCalledTimes(1);
      expect(cash(el).value).toBe('קופה');
      expect(byTestId(el, 'unsaved')).toBeTruthy();
      return el;
    }

    it('adds what the other person saved to the draft, and the next save holds both', async () => {
      const el = await refusedSave();
      someoneElseSaves(theirs => {
        theirs.statements.balanceSheet[2]!.label = 'לקוחות של מישהו אחר';
      });
      await click(byTestId(el, 'merge-stored'));
      expect(cash(el).value).toBe('קופה');
      expect(customers(el).value).toBe('לקוחות של מישהו אחר');
      expect(el.querySelector('[data-testid="save-conflict"]')).toBeNull();
      expect(byTestId(el, 'settings-merged').textContent).toContain('nothing is saved yet');
      expect(el.querySelector('[data-testid="merge-conflicts"]')).toBeNull();
      // nothing is sent until the person saves
      expect(saveMock).toHaveBeenCalledTimes(1);
      expect(byTestId(el, 'unsaved')).toBeTruthy();

      acceptSaves();
      await click(byTestId(el, 'save-settings'));
      const sent = saveMock.mock.calls.at(-1)![0];
      expect(sent.expectedUpdatedAt).toBe('2026-05-01T08:00:00.000Z');
      expect(
        (JSON.parse(sent.settings) as StatementsSettings).statements.balanceSheet
          .slice(1, 3)
          .map(row => row.label),
      ).toEqual(['קופה', 'לקוחות של מישהו אחר']);
      expect(byTestId(el, 'all-saved')).toBeTruthy();
      expect(el.querySelector('[data-testid="settings-merged"]')).toBeNull();
    });

    it('shows the other text where both changed the same one, until it is closed', async () => {
      const el = await refusedSave();
      someoneElseSaves(theirs => {
        theirs.statements.balanceSheet[1]!.label = 'מזומנים של מישהו אחר';
      });
      await click(byTestId(el, 'merge-stored'));
      expect(cash(el).value).toBe('קופה');
      const listed = () => el.querySelector('[data-testid="merge-conflicts"]')?.textContent;
      expect(listed()).toContain('מזומנים של מישהו אחר');
      acceptSaves();
      await click(byTestId(el, 'save-settings'));
      expect(listed()).toContain('מזומנים של מישהו אחר');
      await click(byTestId(el, 'close-merged'));
      expect(listed()).toBeUndefined();
    });

    it('says what the changes together leave broken', async () => {
      const el = await refusedSave();
      someoneElseSaves(theirs => {
        Object.assign(theirs.statements.balanceSheet[1]!, { noteKey: 'gone' });
      });
      await click(byTestId(el, 'merge-stored'));
      expect(byTestId(el, 'merge-problems').textContent).toContain(
        'The item "cash" points at the note "gone", which does not exist.',
      );
    });

    it('drops the draft only when asked to, and after a yes', async () => {
      window.confirm ??= () => true;
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const el = await refusedSave();
      someoneElseSaves(theirs => {
        theirs.statements.balanceSheet[1]!.label = 'מזומנים של מישהו אחר';
      });
      await click(byTestId(el, 'read-stored'));
      expect(confirm.mock.calls[0]![0]).toContain('your unsaved changes are lost');
      expect(cash(el).value).toBe('קופה');

      confirm.mockReturnValue(true);
      await click(byTestId(el, 'read-stored'));
      expect(cash(el).value).toBe('מזומנים של מישהו אחר');
      expect(el.querySelector('[data-testid="save-conflict"]')).toBeNull();
      expect(byTestId(el, 'all-saved')).toBeTruthy();

      // and the next save is a change of what was read now
      acceptSaves();
      await typeInto(cash(el), 'מזומנים');
      await click(byTestId(el, 'save-settings'));
      expect(saveMock.mock.calls.at(-1)![0]).toMatchObject({
        expectedUpdatedAt: '2026-05-01T08:00:00.000Z',
      });
    });
  });

  it('lists the other problems of a refused save beside the changed-since-read choice', async () => {
    answer(info());
    saveMock.mockResolvedValue({
      saved: null,
      refusal: [
        'The settings of the financial statements of 2025 were changed since they were read; read them again and make your change to what they are now.',
        'The item "debtors" points at the note "gone", which does not exist.',
      ],
    });
    const el = await render(<FinancialStatements />);
    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    await click(byTestId(el, 'save-settings'));
    expect(byTestId(el, 'save-conflict')).toBeTruthy();
    expect([...byTestId(el, 'save-refusal').querySelectorAll('li')].map(li => li.textContent)).toEqual(
      ['The item "debtors" points at the note "gone", which does not exist.'],
    );
  });

  it('asks for a reason to finalize a year that has not ended', async () => {
    // The page goes by the date in Israel, where the year ends two hours before it does on UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15') });
    location.search = '?year=2026';
    documentAnswer = statementsFixture({
      id: 'owner:2026',
      year: 2026,
      periodEnd: '2026-12-31',
      checks: [],
    });
    answer(info({ id: 'owner:2026', year: 2026 }));
    const el = await render(<FinancialStatements />);
    await click(byTestId(el, 'open-finalize'));
    const inBody = (testId: string) =>
      document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    expect(inBody('finalize-not-ended')!.textContent).toContain('The year 2026 has not ended');
    expect(inBody('finalize-failed-checks')).toBeNull();
    expect((inBody('confirm-finalize') as HTMLButtonElement).disabled).toBe(true);
    finalizeMock.mockResolvedValue(undefined);
    await typeIntoArea(inBody('finalize-reason') as HTMLTextAreaElement, 'An interim copy');
    await click(inBody('confirm-finalize'));
    expect(finalizeMock).toHaveBeenCalledWith({ year: 2026, reason: 'An interim copy' });
  });

  it('asks before leaving a year with unsaved changes', async () => {
    answer(info());
    window.confirm ??= () => true;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const el = await render(<FinancialStatements />);
    const chooseYear = (year: string) => act(async () => selects.get('2025')!(year));

    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    await chooseYear('2024');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(navigateMock).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    await chooseYear('2024');
    expect(navigateMock).toHaveBeenCalledWith({ search: '?year=2024' }, { replace: true });
  });

  it('shows the checks in their tab, and no count when none fails', async () => {
    documentAnswer = statementsFixture({
      checks: [{ key: 'links', status: 'PASS', message: 'Made-up sentence.', details: [] }],
    });
    answer(info());
    const el = await render(<FinancialStatements />);
    expect(el.querySelector('[data-testid="failed-checks-count"]')).toBeNull();

    await openTab(el, 'Checks');
    expect(byTestId(el, 'checks-summary').textContent).toBe('All checks pass');
    expect(byTestId(el, 'check-links').dataset['status']).toBe('PASS');
    expect(el.querySelector('[data-testid="statements-document"]')).toBeNull();
  });

  it('keeps an unsaved settings draft while the other tabs are looked at', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    const settingsPanel = () => byTestId(el, 'settings-editor').closest('[role="tabpanel"]')!;
    // the editor is there behind the document, hidden and never printed
    expect(settingsPanel().getAttribute('data-state')).toBe('inactive');
    expect(settingsPanel().className).toContain('data-[state=inactive]:hidden');
    expect(settingsPanel().className).toContain('print:hidden');
    expect(el.querySelector('[data-testid="settings-unsaved-mark"]')).toBeNull();

    await openTab(el, 'Settings');
    expect(settingsPanel().getAttribute('data-state')).toBe('active');
    expect(el.querySelector('[data-testid="statements-document"]')).toBeNull();
    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    expect(byTestId(el, 'unsaved')).toBeTruthy();
    // the tab says so wherever the person goes
    expect(byTestId(el, 'settings-unsaved-mark')).toBeTruthy();

    await openTab(el, 'Document');
    expect(byTestId(el, 'statements-document')).toBeTruthy();
    expect(byTestId(el, 'settings-unsaved-mark')).toBeTruthy();
    await openTab(el, 'Checks');
    expect(byTestId(el, 'statements-checks')).toBeTruthy();

    await openTab(el, 'Settings');
    expect((byTestId(el, 'label-cash') as HTMLInputElement).value).toBe('קופה');
    expect(byTestId(el, 'unsaved')).toBeTruthy();
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('reads the document and the checks again after the settings are saved', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    expect(refetchDocumentMock).not.toHaveBeenCalled();

    await click(byTestId(el, 'save-settings'));
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(refetchDocumentMock).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[data-testid="settings-unsaved-mark"]')).toBeNull();
  });

  it('does not read the document again when the save was refused', async () => {
    answer(info());
    saveMock.mockResolvedValue({ saved: null, refusal: ['The key "cash" is used twice.'] });
    const el = await render(<FinancialStatements />);
    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    await click(byTestId(el, 'save-settings'));
    expect(refetchDocumentMock).not.toHaveBeenCalled();
  });

  it('points at the settings when the server built no document', async () => {
    documentAnswer = null;
    answer(info());
    const el = await render(<FinancialStatements />);
    expect(byTestId(el, 'no-document').textContent).toContain(
      'There are no statements for 2025 yet',
    );
    expect(el.querySelector('[data-testid="statements-document"]')).toBeNull();
    expect(el.querySelector('[data-testid="failed-checks-count"]')).toBeNull();
    await openTab(el, 'Checks');
    expect(byTestId(el, 'no-document')).toBeTruthy();
  });

  it('says so when the document cannot be read', async () => {
    answer(info());
    const answerSettings = useQueryMock.getMockImplementation()!;
    useQueryMock.mockImplementation((options: { query: string }) =>
      options.query === 'UseStatementsDocumentQuery'
        ? [{ data: undefined, fetching: false, error: new Error('The ledger is busy') }, vi.fn()]
        : answerSettings(options),
    );
    const el = await render(<FinancialStatements />);
    expect(byTestId(el, 'document-error').textContent).toContain('The ledger is busy');
    // the settings are still there to work on
    expect(byTestId(el, 'settings-editor')).toBeTruthy();
  });

  it('never shows the document of another year as this one', async () => {
    documentAnswer = statementsFixture({ year: 2024 });
    answer(info());
    const el = await render(<FinancialStatements />);
    expect(el.querySelector('[data-testid="statements-document"]')).toBeNull();
    expect(el.querySelector('[data-testid="no-document"]')).toBeNull();
  });

  it('leaves the app around the document off the printed page', async () => {
    answer(info({ profitAndLossTemplateName: null }));
    const el = await render(<FinancialStatements />);
    for (const hidden of [
      el.querySelector('h2')!.parentElement!.parentElement!,
      byTestId(el, 'report-controls'),
      byTestId(el, 'template-hint'),
      el.querySelector('[role="tablist"]')!,
    ]) {
      expect(hidden.className).toContain('print:hidden');
    }
  });

  const finalized = (over: Record<string, unknown> = {}) => ({
    finalizedAt: '2026-04-01T09:00:00.000Z',
    finalizeReason: 'The notes are reviewed on paper',
    ...over,
  });
  const pressed = (el: HTMLElement) =>
    [...byTestId(el, 'version-switch').querySelectorAll('button')].map(button => [
      button.textContent,
      button.getAttribute('aria-pressed'),
    ]);
  const versionButton = (el: HTMLElement, version: string) =>
    byTestId(el, 'version-switch').querySelector(`[data-version="${version}"]`);

  it('shows the final copy of a finalized year, with when and why, and no draft mark', async () => {
    documentAnswer = statementsFixture(finalized({ differsFromFinal: false }));
    finalAnswer = statementsFixture(finalized({ status: 'FINAL', id: 'owner:2025:final' }));
    answer(info());
    const el = await render(<FinancialStatements />);

    expect(pressed(el)).toEqual([
      ['Draft', 'false'],
      ['Final', 'true'],
    ]);
    expect(finalPauses.at(-1)).toBe(false);
    expect(el.querySelector('[data-testid="draft-mark"]')).toBeNull();
    expect(byTestId(el, 'finalized-line').textContent).toContain('Finalized on April 1, 2026');
    expect(byTestId(el, 'finalize-reason-line').textContent).toBe(
      'Reason: The notes are reviewed on paper',
    );
    expect(byTestId(el, 'finalized-line').parentElement?.className).toContain('print:hidden');
    expect(byTestId(el, 'open-finalize').textContent).toBe('Finalize again');
    expect(el.querySelector('[data-testid="differs-from-final"]')).toBeNull();
  });

  it('switches between the draft and the final copy', async () => {
    documentAnswer = statementsFixture(finalized({ differsFromFinal: false }));
    finalAnswer = statementsFixture(finalized({ status: 'FINAL', finalizeReason: null }));
    answer(info());
    const el = await render(<FinancialStatements />);
    expect(el.querySelector('[data-testid="finalize-reason-line"]')).toBeNull();

    await click(versionButton(el, 'DRAFT'));
    expect(pressed(el)).toEqual([
      ['Draft', 'true'],
      ['Final', 'false'],
    ]);
    expect(el.querySelectorAll('[data-testid="draft-mark"]').length).toBeGreaterThan(0);
    expect(el.querySelector('[data-testid="finalized-line"]')).toBeNull();
    // the draft equals the final copy: nothing to say
    expect(el.querySelector('[data-testid="differs-by-rounding"]')).toBeNull();
    expect(el.querySelector('[data-testid="differs-from-final"]')).toBeNull();
    expect(finalPauses.at(-1)).toBe(true);

    await click(versionButton(el, 'FINAL'));
    expect(byTestId(el, 'finalized-line')).toBeTruthy();
    expect(el.querySelector('[data-testid="draft-mark"]')).toBeNull();
  });

  it('opens on the draft, with a hint, when it has moved on from the final copy', async () => {
    documentAnswer = statementsFixture(finalized({ differsFromFinal: true }));
    finalAnswer = statementsFixture(finalized({ status: 'FINAL' }));
    answer(info());
    const el = await render(<FinancialStatements />);
    expect(pressed(el)).toEqual([
      ['Draft', 'true'],
      ['Final', 'false'],
    ]);
    expect(byTestId(el, 'differs-from-final').textContent).toBe(
      'The books or settings changed since the statements were finalized',
    );
    expect(el.querySelector('[data-testid="differs-by-rounding"]')).toBeNull();
    expect(byTestId(el, 'open-finalize').textContent).toBe('Finalize again');
    expect(el.querySelectorAll('[data-testid="draft-mark"]').length).toBeGreaterThan(0);
  });

  it('says quietly, on both copies, that they differ only by rounding', async () => {
    documentAnswer = statementsFixture(
      finalized({ differsFromFinal: false, differsFromFinalByRounding: true }),
    );
    finalAnswer = statementsFixture(finalized({ status: 'FINAL' }));
    answer(info());
    const el = await render(<FinancialStatements />);
    // the final copy still opens first, as for a year with no difference
    expect(pressed(el)[1]).toEqual(['Final', 'true']);
    const note = 'The final copy differs from the draft only by rounding';
    expect(byTestId(el, 'finalized-line').textContent).toContain(note);
    expect(byTestId(el, 'differs-by-rounding').closest('.print\\:hidden')).not.toBeNull();

    await click(versionButton(el, 'DRAFT'));
    expect(byTestId(el, 'differs-by-rounding').textContent).toBe(note);
    expect(byTestId(el, 'differs-by-rounding').closest('.print\\:hidden')).not.toBeNull();
    expect(byTestId(el, 'differs-by-rounding').closest('[role="alert"]')).toBeNull();
    expect(el.querySelector('[data-testid="differs-from-final"]')).toBeNull();
  });

  it("always shows the draft's checks, whichever copy the document shows", async () => {
    documentAnswer = statementsFixture(finalized({ differsFromFinal: false }));
    finalAnswer = statementsFixture(finalized({ status: 'FINAL', checks: [] }));
    answer(info());
    const el = await render(<FinancialStatements />);
    expect(pressed(el)[1]).toEqual(['Final', 'true']);
    expect(byTestId(el, 'failed-checks-count').textContent).toBe('2');
    await openTab(el, 'Checks');
    expect(byTestId(el, 'checks-summary').textContent).toBe('2 checks fail');
  });

  it('finalizes with a reason, then shows the final copy and reads both again', async () => {
    answer(info());
    finalizeMock.mockImplementation(async () => {
      documentAnswer = statementsFixture(finalized({ differsFromFinal: false }));
      finalAnswer = statementsFixture(finalized({ status: 'FINAL' }));
      return { id: 'owner:2025', year: 2025, status: 'FINAL', ...finalized() };
    });
    const el = await render(<FinancialStatements />);

    await click(byTestId(el, 'open-finalize'));
    const reason = document.body.querySelector<HTMLTextAreaElement>(
      '[data-testid="finalize-reason"]',
    )!;
    await typeIntoArea(reason, 'The notes are reviewed on paper');
    await click(document.body.querySelector('[data-testid="confirm-finalize"]'));

    expect(finalizeMock).toHaveBeenCalledWith({
      year: 2025,
      reason: 'The notes are reviewed on paper',
    });
    expect(document.body.querySelector('[data-testid="finalize-dialog"]')).toBeNull();
    // the draft is read when the dialog opens, for its checks, and again once it is finalized
    expect(refetchDocumentMock).toHaveBeenCalledTimes(2);
    expect(refetchFinalMock).toHaveBeenCalledTimes(1);
    expect(pressed(el)[1]).toEqual(['Final', 'true']);
    expect(byTestId(el, 'finalized-line')).toBeTruthy();
    expect(el.querySelector('[data-testid="draft-mark"]')).toBeNull();
  });

  it('cannot finalize while the settings have unsaved changes, and says why', async () => {
    answer(info());
    const el = await render(<FinancialStatements />);
    expect((byTestId(el, 'open-finalize') as HTMLButtonElement).disabled).toBe(false);
    expect(el.querySelector('[data-testid="finalize-blocked"]')).toBeNull();

    await typeInto(byTestId(el, 'label-cash') as HTMLInputElement, 'קופה');
    expect((byTestId(el, 'open-finalize') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId(el, 'finalize-blocked').textContent).toBe(
      'Save the settings before finalizing the statements',
    );

    await click(byTestId(el, 'save-settings'));
    expect((byTestId(el, 'open-finalize') as HTMLButtonElement).disabled).toBe(false);
  });

  it('changes the year without asking when nothing was changed', async () => {
    answer(info());
    window.confirm ??= () => true;
    const confirm = vi.spyOn(window, 'confirm');
    await render(<FinancialStatements />);
    await act(async () => selects.get('2025')!('2024'));
    expect(confirm).not.toHaveBeenCalled();
    expect(navigateMock).toHaveBeenCalledWith({ search: '?year=2024' }, { replace: true });
  });
});
