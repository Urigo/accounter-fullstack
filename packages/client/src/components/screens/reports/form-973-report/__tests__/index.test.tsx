import React, { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Form973Report } from '../index.js';
import { buttonByText, click, typeInto } from './dom.js';
import { pfeAreaACells, PTE_ROWS, sheetData } from './fixtures.js';

const { useQueryMock, navigateMock, updateMock, reloadReportMock, reloadProfileMock, location } =
  vi.hoisted(() => ({
    useQueryMock: vi.fn(),
    navigateMock: vi.fn(),
    updateMock: vi.fn(),
    reloadReportMock: vi.fn(),
    reloadProfileMock: vi.fn(),
    location: { search: '?year=2024' },
  }));

vi.mock('../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../relay/testing.js')).mockedSectionQuery(
    useQueryMock,
  ),
}));

vi.mock('relay-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('relay-runtime')>()),
  readInlineData: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('react-router', () => ({
  useNavigate: () => navigateMock,
  useSearchParams: () => [new URLSearchParams(location.search)],
  Link: ({ children }: { children: React.ReactNode }) => React.createElement('a', null, children),
}));

vi.mock('../../../../../hooks/use-update-report-973-profile.js', () => ({
  useUpdateReport973Profile: () => ({ fetching: false, updateReport973Profile: updateMock }),
}));

vi.mock('../../../../../hooks/use-business-year-range.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../hooks/use-business-year-range.js')>()),
  useBusinessYearRange: () => ({ minYear: 2017, maxYear: 2025, fetching: false }),
}));
vi.mock('../../../../ui/select.js', () => ({
  Select: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

type Result = { data?: unknown; fetching?: boolean; error?: unknown };
type SavedInput = {
  cellOverrides?: { cellId: string; numberValue?: number | null; textValue?: string | null }[];
};

const issue = (id: string, severity: string, message: string, path: string | null = null) => ({
  id,
  ruleId: `973.test.${id}`,
  severity,
  message,
  path,
  part: 'F',
});

function report(over: Record<string, unknown> = {}) {
  return {
    ...(sheetData({ cells: pfeAreaACells() }) as unknown as Record<string, unknown>),
    required: true,
    issues: [],
    ...over,
  };
}

const PROFILE = {
  id: 'p',
  year: 2024,
  groupFigures: null,
  partEBaseline: null,
  effectivePartEBaseline: null,
  competitiveEnterprise: null,
  regulation10: null,
  declaration: null,
  partFInputs: null,
  rndClassificationOverrides: [],
  effectiveRndClassificationOverrides: [],
  cellOverrides: [{ cellId: 'A.address', numberValue: null, textValue: 'כתובת אחרת' }],
};

/** Answers each query by its document: the report and the profile */
function answer(
  reportResult: Result,
  profileResult: Result = { data: { report973Profile: PROFILE } },
) {
  useQueryMock.mockImplementation(({ query }: { query: string }) => {
    if (query === 'Form973ReportQuery') {
      return [reportResult, reloadReportMock];
    }
    if (query === 'Form973ReportProfileQuery') {
      return [profileResult, reloadProfileMock];
    }
    throw new Error('Unexpected query');
  });
}

const reportResult = (over: Record<string, unknown> = {}): Result => ({
  data: { report973: report(over) },
  fetching: false,
});

const printButton = (el: HTMLElement) => buttonByText(el, 'Print');

describe('Form973Report', () => {
  let printSpy: MockInstance<typeof window.print>;
  let confirmSpy: MockInstance<typeof window.confirm>;
  beforeEach(() => {
    window.print ??= () => undefined;
    window.confirm ??= () => true;
    printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    navigateMock.mockClear();
    useQueryMock.mockReset();
    // a save answers with the overrides it stored, as the server does
    updateMock.mockReset().mockImplementation(async ({ input }: { input: SavedInput }) => ({
      cellOverrides: (input.cellOverrides ?? PROFILE.cellOverrides).map(override => ({
        cellId: override.cellId,
        numberValue: override.numberValue ?? null,
        textValue: override.textValue ?? null,
      })),
    }));
    reloadReportMock.mockClear();
    reloadProfileMock.mockClear();
    location.search = '?year=2024';
  });
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('queries the report and the profile of the year in the URL, without an owner', async () => {
    answer(reportResult());
    await render(<Form973Report />);
    const calls = useQueryMock.mock.calls.map(
      ([args]) => args as { query: unknown; variables: unknown },
    );
    expect(calls.find(call => call.query === 'Form973ReportQuery')?.variables).toEqual({
      year: 2024,
    });
    expect(calls.find(call => call.query === 'Form973ReportProfileQuery')?.variables).toEqual({
      year: 2024,
    });
  });

  it('shows the two-page form without a banner when it is required', async () => {
    answer(reportResult());
    const el = await render(<Form973Report />);
    expect(el.querySelector('[data-testid="form-973-sheet-1"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="form-973-sheet-2"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="not-required-banner"]')).toBeNull();
  });

  it('shows a banner, and still the form, when it is not required', async () => {
    answer(reportResult({ required: false }));
    const el = await render(<Form973Report />);
    expect(byTestId(el, 'not-required-banner').textContent).toContain('not required for 2024');
    expect(el.querySelector('[data-testid="form-973-sheet-1"]')).not.toBeNull();
  });

  it('lists the issues by severity, from their ruleId, with the path', async () => {
    answer(
      reportResult({
        issues: [
          issue('i', 'INFO', 'FYI note'),
          issue('e', 'ERROR', 'Broken rule', 'F.r36.c7_5'),
          issue('w', 'WARNING', 'Check this'),
        ],
      }),
    );
    const el = await render(<Form973Report />);
    expect(byTestId(el, 'issues-error').textContent).toContain('Broken rule');
    expect(byTestId(el, 'issues-error').textContent).toContain('F.r36.c7_5');
    expect(byTestId(el, 'issues-warning').textContent).toContain('Check this');
    expect(byTestId(el, 'issues-info').textContent).toContain('FYI note');
    expect(byTestId(el, 'form-973-issues').className).toContain('print:hidden');
  });

  it('shows a finding about a cell in its popover, and a red mark on the cell', async () => {
    answer(reportResult({ issues: [issue('e', 'ERROR', 'Broken rule', 'F.r36.c7_5')] }));
    const el = await render(<Form973Report />);
    const cell = byTestId(el, 'cell-F.r36.c7_5');
    expect(cell.querySelector('[data-testid="cell-issue-mark"]')).not.toBeNull();
    await click(cell.querySelector('[data-testid="cell-edit"]'));
    const list = document.body.querySelector('[data-testid="cell-issues"]') as HTMLElement;
    expect(list.textContent).toContain('Broken rule');
    // another cell has none
    expect(
      byTestId(el, 'cell-F.r38.corp').querySelector('[data-testid="cell-issue-mark"]'),
    ).toBeNull();
  });

  it('hides everything but the form in print', async () => {
    answer(reportResult({ required: false, issues: [issue('w', 'WARNING', 'Check this')] }));
    const el = await render(<Form973Report />);
    for (const [name, element] of [
      ['controls', el.querySelector('[data-testid="report-controls"]')],
      ['banner', el.querySelector('[data-testid="not-required-banner"]')],
      ['issues', el.querySelector('[data-testid="form-973-issues"]')],
      ['print button', printButton(el)],
    ] as const) {
      expect(element, name).not.toBeNull();
      expect(element!.closest('.print\\:hidden'), name).not.toBeNull();
    }
    expect(byTestId(el, 'form-973-sheet-1').closest('.print\\:hidden')).toBeNull();
    expect(byTestId(el, 'form-973-sheet-2').closest('.print\\:hidden')).toBeNull();
  });

  it('prints straight away without errors, and asks first with them', async () => {
    answer(reportResult({ issues: [issue('w', 'WARNING', 'Check this')] }));
    const clean = await render(<Form973Report />);
    await click(printButton(clean));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(printSpy).toHaveBeenCalledTimes(1);
    cleanup();

    confirmSpy.mockReturnValueOnce(false);
    answer(reportResult({ issues: [issue('e', 'ERROR', 'Broken rule')] }));
    const broken = await render(<Form973Report />);
    await click(printButton(broken));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('1 unresolved error');
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('shows a failed profile query inline, like the report error, and keeps the form', async () => {
    answer(reportResult(), {
      data: undefined,
      fetching: false,
      error: Object.assign(new Error('boom'), {
        source: { errors: [{ message: 'No profile for you' }] },
      }),
    });
    const el = await render(<Form973Report />);
    const alert = byTestId(el, 'profile-error');
    expect(alert.textContent).toContain('Could not load the form 973 profile');
    expect(alert.textContent).toContain('No profile for you');
    expect(alert.className).toContain('print:hidden');
    expect(el.querySelector('[data-testid="form-973-sheet-1"]')).not.toBeNull();
    expect(buttonByText(el, 'Form 973 profile').disabled).toBe(true);
  });

  it('shows the load error inline', async () => {
    answer({
      data: undefined,
      fetching: false,
      error: Object.assign(new Error('boom'), { source: { errors: [{ message: 'Not allowed' }] } }),
    });
    const failed = await render(<Form973Report />);
    expect(failed.textContent).toContain('Could not load the report');
    expect(failed.textContent).toContain('Not allowed');
    expect(failed.querySelector('[data-testid="form-973-sheet-1"]')).toBeNull();
  });

  it('never shows one year as another while a new year loads', async () => {
    answer({ data: { report973: report({ year: 2023 }) }, fetching: true });
    const el = await render(<Form973Report />);
    expect(el.querySelector('[data-testid="form-973-sheet-1"]')).toBeNull();
    expect(printButton(el).disabled).toBe(true);
  });

  it('asks before printing a form whose Parts B to D are left to fill in by hand', async () => {
    const technological = {
      ...(sheetData({
        cells: pfeAreaACells(),
        rows: PTE_ROWS,
        laterParts: 'NOT_YET_COMPUTED',
      }) as unknown as Record<string, unknown>),
    };
    answer(reportResult(technological));
    confirmSpy.mockReturnValueOnce(false);
    const el = await render(<Form973Report />);
    expect(byTestId(el, 'manual-part-B')).not.toBeNull();
    await click(printButton(el));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('Parts B, C, D of the form are not computed');
    expect(printSpy).not.toHaveBeenCalled();
    await click(printButton(el));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('saves a classification override into the year’s list and shows the report again', async () => {
    const group = {
      id: 'g1',
      counterpartyId: 'vendor-1',
      counterpartyName: 'ספק בדיקה',
      taxCategoryId: 'cat-1',
      taxCategoryName: 'מחקר ופיתוח',
      sortCode: 920,
      amount: 1000,
      row: 23,
      location: 'ISRAEL',
      qualifying: true,
      source: 'OVERRIDE',
      overrideYear: 2022,
      chargeIds: ['c1'],
    };
    answer(
      reportResult(
        sheetData({
          cells: pfeAreaACells(),
          rows: PTE_ROWS,
          tech: { classification: [group] },
        }) as unknown as Record<string, unknown>,
      ),
      {
        data: {
          report973Profile: {
            ...PROFILE,
            rndClassificationOverrides: [
              { chargeId: 'c9', taxCategoryId: 'cat-2', row: 21, location: null, qualifying: null },
            ],
            effectiveRndClassificationOverrides: [
              {
                chargeId: 'c9',
                taxCategoryId: 'cat-2',
                row: 21,
                location: null,
                qualifying: null,
                year: 2024,
              },
              {
                chargeId: 'c1',
                taxCategoryId: 'cat-1',
                row: 23,
                location: null,
                qualifying: null,
                year: 2022,
              },
            ],
          },
        },
      },
    );
    const el = await render(<Form973Report />);
    expect(byTestId(el, 'override-year').textContent).toBe('set in 2022');
    await click(byTestId(el, 'edit-classification'));
    // the override in force is read from the profile's overrides in force, with its year
    expect(byTestId(document.body, 'inherited-in-force').textContent).toContain(
      'In force from 2022: row 23',
    );
    await click(byTestId(document.body, 'reset-override'));
    expect(updateMock).toHaveBeenCalledTimes(1);
    const [variables, what] = updateMock.mock.calls[0] as [
      { year: number; input: Record<string, unknown> },
      string,
    ];
    expect(variables.year).toBe(2024);
    // the whole list of the year: the entry it already had, and the reset of the group
    expect(variables.input).toEqual({
      rndClassificationOverrides: [
        { chargeId: 'c9', taxCategoryId: 'cat-2', row: 21 },
        { chargeId: 'c1', taxCategoryId: 'cat-1' },
      ],
    });
    expect(what).toContain('reset');
    expect(reloadReportMock).toHaveBeenCalled();
    expect(reloadProfileMock).toHaveBeenCalled();
  });

  it('replaces a missing or invalid ?year= with the resolved year, and leaves a valid one alone', async () => {
    const fallback = new Date().getFullYear() - 1;
    answer(reportResult());
    location.search = '?year=2001';
    await render(<Form973Report />);
    expect(navigateMock).toHaveBeenCalledWith({ search: `?year=${fallback}` }, { replace: true });
    cleanup();

    navigateMock.mockClear();
    location.search = '';
    await render(<Form973Report />);
    expect(navigateMock).toHaveBeenCalledWith({ search: `?year=${fallback}` }, { replace: true });
    cleanup();

    navigateMock.mockClear();
    location.search = '?year=2024';
    await render(<Form973Report />);
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('opens the profile editor once the profile loads, and saves a changed block then reloads', async () => {
    answer(reportResult());
    const el = await render(<Form973Report />);
    await click(buttonByText(el, 'Form 973 profile'));
    const form = document.body.querySelector('[data-testid="profile-editor-form"]') as HTMLElement;
    await typeInto(
      form.querySelector('input[id="groupFigures.groupEmployees"]') as HTMLInputElement,
      '450',
    );
    await click(buttonByText(form, 'Save profile'));

    expect(updateMock).toHaveBeenCalledWith(
      {
        year: 2024,
        input: {
          groupFigures: { groupRevenueBillions: null, groupEmployees: 450, groupSalaries: null },
        },
      },
      'profile',
    );
    // both queries are fetched again from the network
    expect(reloadReportMock).toHaveBeenCalled();
    expect(reloadProfileMock).toHaveBeenCalled();
  });

  it('keeps the profile editor disabled until the profile is loaded', async () => {
    answer(reportResult(), { data: undefined, fetching: true });
    const el = await render(<Form973Report />);
    expect(buttonByText(el, 'Form 973 profile').disabled).toBe(true);
    // and the sheet is read-only meanwhile
    expect(el.querySelector('[data-testid="cell-edit"]')).toBeNull();
  });

  it('overrides a cell: sends the saved overrides and the new one, then reloads', async () => {
    answer(reportResult());
    const el = await render(<Form973Report />);
    const target = byTestId(el, 'cell-F.r36.c7_5').querySelector('[data-testid="cell-edit"]');
    await click(target);
    const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
    await typeInto(form.querySelector('input') as HTMLInputElement, '1900000');
    await click(buttonByText(form, 'Save override'));

    expect(updateMock).toHaveBeenCalledWith(
      {
        year: 2024,
        input: {
          cellOverrides: [
            { cellId: 'A.address', textValue: 'כתובת אחרת' },
            { cellId: 'F.r36.c7_5', numberValue: 1_900_000 },
          ],
        },
      },
      'override of row 36 c7_5',
    );
    expect(reloadReportMock).toHaveBeenCalled();
  });

  it('builds a second save on what the first stored, not on the profile read before it', async () => {
    answer(reportResult());
    const el = await render(<Form973Report />);
    const overrideCell = async (cellId: string, value: string) => {
      await click(byTestId(el, `cell-${cellId}`).querySelector('[data-testid="cell-edit"]'));
      const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
      await typeInto(form.querySelector('input') as HTMLInputElement, value);
      await click(buttonByText(form, 'Save override'));
    };
    await overrideCell('F.r36.c7_5', '1900000');
    // let the first popover finish closing
    await act(async () => new Promise(resolve => setTimeout(resolve, 50)));
    // the profile query has not returned yet (it still shows the single stored override)
    await overrideCell('F.r38.corp', '400000');

    expect(updateMock).toHaveBeenCalledTimes(2);
    expect(updateMock.mock.calls[1][0].input.cellOverrides).toEqual([
      { cellId: 'A.address', textValue: 'כתובת אחרת' },
      { cellId: 'F.r36.c7_5', numberValue: 1_900_000 },
      { cellId: 'F.r38.corp', numberValue: 400_000 },
    ]);
  });

  describe('after a save, until the profile is read again', () => {
    let bump: () => void = () => undefined;
    function Host() {
      const [, set] = useState(0);
      bump = () => set(n => n + 1);
      return <Form973Report />;
    }
    const overrideCell = async (el: HTMLElement, cellId: string, value: string) => {
      await click(byTestId(el, `cell-${cellId}`).querySelector('[data-testid="cell-edit"]'));
      const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
      await typeInto(form.querySelector('input') as HTMLInputElement, value);
      await click(buttonByText(form, 'Save override'));
      await act(async () => new Promise(resolve => setTimeout(resolve, 50)));
    };
    const profileResult = (over: Result = {}): Result => ({
      data: { report973Profile: PROFILE },
      fetching: false,
      ...over,
    });
    const FIRST = { cellId: 'F.r36.c7_5', numberValue: 1_900_000 };
    const SECOND = { cellId: 'F.r38.corp', numberValue: 400_000 };

    /** Saves one override, lets the profile refetch run, ends it as `ended`, saves another */
    async function saveTwice(ended: Result) {
      answer(reportResult());
      const el = await render(<Host />);
      await overrideCell(el, 'F.r36.c7_5', '1900000');
      answer(reportResult(), profileResult({ fetching: true }));
      await act(async () => bump());
      answer(reportResult(), ended);
      await act(async () => bump());
      await overrideCell(el, 'F.r38.corp', '400000');
      return updateMock.mock.calls[1][0].input.cellOverrides;
    }

    it('starts the next save from the fresh profile once the refetch succeeded', async () => {
      const sent = await saveTwice(
        profileResult({
          data: {
            report973Profile: {
              ...PROFILE,
              cellOverrides: [
                { cellId: 'A.address', numberValue: null, textValue: 'כתובת אחרת' },
                { ...FIRST, textValue: null },
              ],
            },
          },
        }),
      );
      expect(sent).toEqual([{ cellId: 'A.address', textValue: 'כתובת אחרת' }, FIRST, SECOND]);
    });

    it('keeps what the save stored when the refetch failed', async () => {
      // the stale profile still lists only the first override
      const sent = await saveTwice(
        profileResult({
          error: Object.assign(new Error('down'), { source: { errors: [{ message: 'down' }] } }),
        }),
      );
      expect(sent).toEqual([{ cellId: 'A.address', textValue: 'כתובת אחרת' }, FIRST, SECOND]);
    });

    it('drops what the save stored once a refetch succeeded, whatever the profile says', async () => {
      // a refetch that succeeded is the truth, even when it no longer lists the first override
      const sent = await saveTwice(profileResult());
      expect(sent).toEqual([{ cellId: 'A.address', textValue: 'כתובת אחרת' }, SECOND]);
    });
  });

  it('shows a notice, the issues and no sheet for a year with no layout, and cannot print', async () => {
    answer(
      reportResult({
        ...(sheetData({ version: null }) as unknown as Record<string, unknown>),
        issues: [issue('e', 'ERROR', 'No layout for 2017')],
      }),
    );
    const el = await render(<Form973Report />);
    expect(byTestId(el, 'no-layout-notice').textContent).toContain(
      'No form 973 layout for this tax year yet',
    );
    expect(byTestId(el, 'no-layout-notice').className).toContain('print:hidden');
    expect(byTestId(el, 'issues-error').textContent).toContain('No layout for 2017');
    expect(el.querySelector('[data-testid="form-973-sheet-1"]')).toBeNull();
    expect(printButton(el).disabled).toBe(true);
  });

  it('counts the profile being read again as saving: nothing can be saved meanwhile', async () => {
    answer(reportResult(), { data: { report973Profile: PROFILE }, fetching: true });
    const el = await render(<Form973Report />);
    await click(byTestId(el, 'cell-F.r36.c7_5').querySelector('[data-testid="cell-edit"]'));
    const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
    expect(buttonByText(form, 'Save override').disabled).toBe(true);
  });

  it('lists the overrides that match no cell, each with a remove button', async () => {
    answer(reportResult(), {
      data: {
        report973Profile: {
          ...PROFILE,
          cellOverrides: [
            ...PROFILE.cellOverrides,
            { cellId: 'Z.gone', numberValue: 7, textValue: null },
          ],
        },
      },
    });
    const el = await render(<Form973Report />);
    await click(buttonByText(el, 'Form 973 profile'));
    const list = document.body.querySelector('[data-testid="stale-overrides"]') as HTMLElement;
    expect(list.textContent).toContain('Z.gone');
    // an override of a cell the form has is not listed
    expect(list.textContent).not.toContain('A.address');
    await click(buttonByText(list, 'Remove'));
    expect(updateMock).toHaveBeenCalledWith(
      { year: 2024, input: { cellOverrides: [{ cellId: 'A.address', textValue: 'כתובת אחרת' }] } },
      'removed override of Z.gone',
    );
  });

  it('does not reload when the save fails', async () => {
    updateMock.mockResolvedValue(null);
    answer(reportResult());
    const el = await render(<Form973Report />);
    await click(byTestId(el, 'cell-F.r36.c7_5').querySelector('[data-testid="cell-edit"]'));
    const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
    await click(buttonByText(form, 'Save override'));
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(reloadReportMock).not.toHaveBeenCalled();
  });
});
