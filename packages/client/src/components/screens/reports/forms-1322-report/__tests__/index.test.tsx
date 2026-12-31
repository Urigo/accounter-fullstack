import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, typeInto } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Forms1322Report } from '../index.js';

const { useQueryMock, navigateMock, updateMock, finalizeMock, refetchMock, location, selects } =
  vi.hoisted(() => ({
    useQueryMock: vi.fn(),
    navigateMock: vi.fn(),
    updateMock: vi.fn(),
    finalizeMock: vi.fn(),
    refetchMock: vi.fn(async (_version: string) => undefined),
    location: { search: '?year=2025' },
    selects: new Map<string, { disabled?: boolean; choose: (value: string) => void }>(),
  }));

vi.mock('../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../relay/testing.js')).mockedSectionQuery(
    useQueryMock,
  ),
}));

vi.mock('../../../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('react-router', () => ({
  useNavigate: () => navigateMock,
  useSearchParams: () => [new URLSearchParams(location.search)],
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('../../../../../hooks/use-update-report-1322.js', () => ({
  useUpdateReport1322: () => ({ fetching: false, updateReport1322: updateMock }),
}));

vi.mock('../../../../../hooks/use-finalize-report-1322.js', () => ({
  useFinalizeReport1322: () => ({ fetching: false, finalizeReport1322: finalizeMock }),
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
    disabled,
    onValueChange,
  }: {
    children: ReactNode;
    value: string;
    disabled?: boolean;
    onValueChange: (value: string) => void;
  }) => {
    selects.set(value, { disabled, choose: onValueChange });
    return <div>{children}</div>;
  },
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

/** A made-up company's forms: every name and amount here is invented */
const formFixture = (key: string) => ({
  id: key,
  key,
  foreignAsset: key.startsWith('FOREIGN'),
  period: key.slice(key.indexOf('-') + 1),
  transactionSymbol: 65,
  soldToRelatedParty: false,
  boughtFromRelatedParty: false,
  reit: false,
  withholdingAccounts: [],
  forms867Count: null,
  gain: 0,
  currentLossOffset: 0,
  carriedLossOffset: 0,
  otherCapitalLossOffset: 0,
  businessLossOffset: 0,
  taxableIncome: 0,
  salesTotal: 3200,
  lossesCarriedForward: 0,
  totalRealGain: 0,
  totalLoss: 0,
  overridden: [],
  rows: [],
});

const reportFixture = (over: Record<string, unknown> = {}) => ({
  id: 'owner:2025',
  year: 2025,
  status: 'DRAFT',
  finalizedAt: null,
  finalizeReason: null,
  differsFromFinal: null,
  companyName: 'חברה לדוגמה בע"מ',
  taxFileNumber: '515000000',
  taxRate: 23,
  withholdingRule: 'BY_SALE',
  foreignAssetRule: 'BY_ISSUER',
  salesTotal: 6400,
  annualTurnover: 6400,
  nonTradedSaleCount: 0,
  nonTradedTurnover: 0,
  lossesCarriedForward: 250,
  changedCells: [],
  unusedCells: [],
  checks: [
    { key: 'sales-read', status: 'PASS', message: 'All sales were read', details: [] },
    { key: 'rows-complete', status: 'FAIL', message: 'A purchase is not known', details: [] },
  ],
  forms: [formFixture('LOCAL-H1'), formFixture('FOREIGN-H2')],
  ...over,
});

const FINALIZED_AT = '2026-03-01T10:00:00.000Z';

type Answer = { report: object | null; error?: Error };
const comparison = {
  taxReportResult: 1000,
  nonTraded: 0,
  commissions: 40,
  inflation: 60,
  formsResult: 905,
  difference: 5,
};

/** Answers the queries of the screen: the draft, the final copy and the comparison */
function answer(draft: Answer, final: Answer = { report: null }) {
  useQueryMock.mockImplementation(
    ({
      query,
      variables,
      pause,
    }: {
      query: string;
      variables: Record<string, unknown>;
      pause?: boolean;
    }) => {
      if (query === 'TaxReportComparisonQuery') {
        const data = { report1322: { year: 2025, taxReportComparison: comparison } };
        return [{ data, fetching: false }, refetchMock];
      }
      const { report, error } = variables['version'] === 'FINAL' ? final : draft;
      return [
        { data: pause || !report ? undefined : { report1322: report }, fetching: false, error },
        refetchMock,
      ];
    },
  );
}

const find = (testId: string) => document.body.querySelector(`[data-testid="${testId}"]`);
const inDialog = (testId: string) => byTestId(document.body, testId);

describe('Forms1322Report', () => {
  beforeEach(() => {
    location.search = '?year=2025';
    updateMock.mockResolvedValue({ id: 'owner:2025' });
    finalizeMock.mockResolvedValue({ id: 'owner:2025:final' });
  });

  afterEach(() => {
    cleanup();
    selects.clear();
    vi.clearAllMocks();
  });

  it('shows each form 1322 followed by its form 1325, under the note that the figures wait', async () => {
    answer({ report: reportFixture() });
    const el = await render(<Forms1322Report />);
    expect([...el.querySelectorAll('article')].map(sheet => sheet.dataset['testid'])).toEqual([
      'form-1322-LOCAL-H1',
      'form-1325-LOCAL-H1-1',
      'form-1322-FOREIGN-H2',
      'form-1325-FOREIGN-H2-1',
    ]);
    const note = byTestId(el, 'awaiting-accountant');
    expect(note.textContent).toContain('commissions');
    expect(note.textContent).toContain('withheld');
    expect(note.textContent).toContain('asset abroad');
    expect(byTestId(el, 'year-totals').textContent).toContain('250');
    expect(byTestId(el, 'failed-checks-count').textContent).toBe('1');
  });

  it('puts the year it falls back to in the URL', async () => {
    location.search = '?year=abc';
    answer({ report: null });
    await render(<Forms1322Report />);
    expect(navigateMock).toHaveBeenCalledWith(
      { search: `?year=${new Date().getFullYear() - 1}` },
      { replace: true },
    );
  });

  it('changes a rule of the year', async () => {
    answer({ report: reportFixture() });
    await render(<Forms1322Report />);
    await act(async () => selects.get('BY_SALE')!.choose('NONE_WITHHELD'));
    expect(updateMock).toHaveBeenCalledWith({
      year: 2025,
      input: { withholdingRule: 'NONE_WITHHELD' },
    });
    await act(async () => selects.get('BY_ISSUER')!.choose('NONE_FOREIGN'));
    expect(updateMock).toHaveBeenLastCalledWith({
      year: 2025,
      input: { foreignAssetRule: 'NONE_FOREIGN' },
    });
  });

  it('saves a typed cell', async () => {
    answer({ report: reportFixture() });
    const el = await render(<Forms1322Report />);
    await click(el.querySelector('[data-cell="form:LOCAL-H1:63"]'));
    await typeInto(inDialog('cell-form').querySelector('input')!, '7');
    await click(inDialog('cell-save'));
    expect(updateMock).toHaveBeenCalledWith({
      year: 2025,
      input: { cells: [{ cellId: 'form:LOCAL-H1:63', value: '7' }] },
    });
    expect(find('cell-form')).toBeNull();
  });

  it('shows the final copy of a finalized year, and the draft on demand, both read-only', async () => {
    answer(
      { report: reportFixture({ finalizedAt: FINALIZED_AT, differsFromFinal: false }) },
      {
        report: reportFixture({
          status: 'FINAL',
          finalizedAt: FINALIZED_AT,
          finalizeReason: 'Made-up reason',
        }),
      },
    );
    const el = await render(<Forms1322Report />);
    expect(byTestId(el, 'finalize-reason-line').textContent).toContain('Made-up reason');
    expect(find('draft-mark')).toBeNull();
    expect(find('open-finalize')).toBeNull();
    expect(find('cell-edit')).toBeNull();

    await click(el.querySelector('[data-version="DRAFT"]'));
    expect(find('draft-mark')).not.toBeNull();
    expect(find('year-final')).not.toBeNull();
    expect(find('cell-edit')).toBeNull();
    expect(selects.get('BY_SALE')!.disabled).toBe(true);
  });

  it('shows the final copy, and says so, when the trades moved on from it', async () => {
    answer(
      { report: reportFixture({ finalizedAt: FINALIZED_AT, differsFromFinal: true }) },
      { report: reportFixture({ status: 'FINAL', finalizedAt: FINALIZED_AT }) },
    );
    await render(<Forms1322Report />);
    expect(find('differs-from-final')).not.toBeNull();
    expect(find('draft-mark')).toBeNull();
  });

  it('shows the final copy of a year whose draft cannot be computed', async () => {
    answer(
      { report: null, error: new Error('Made-up failure') },
      { report: reportFixture({ status: 'FINAL', finalizedAt: FINALIZED_AT }) },
    );
    const el = await render(<Forms1322Report />);
    expect(find('finalized-line')).not.toBeNull();
    expect(find('draft-failed')).not.toBeNull();
    expect(find('report-error')).toBeNull();
    expect(find('version-switch')).toBeNull();
    expect(byTestId(el, 'print-forms').hasAttribute('disabled')).toBe(false);
  });

  it('reads both copies again when neither could be read', async () => {
    const failure = { report: null, error: new Error('Made-up failure') };
    answer(failure, failure);
    const el = await render(<Forms1322Report />);
    await click(byTestId(el, 'report-error').querySelector('button'));
    expect(refetchMock).toHaveBeenCalledTimes(2);
  });

  it('says that the checks of a final year are of the figures as computed now', async () => {
    answer(
      { report: reportFixture({ finalizedAt: FINALIZED_AT, differsFromFinal: false }) },
      { report: reportFixture({ status: 'FINAL', finalizedAt: FINALIZED_AT }) },
    );
    const el = await render(<Forms1322Report />);
    const tab = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].at(-1)!;
    await act(async () =>
      tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })),
    );
    expect(find('checks-of-draft')).not.toBeNull();
  });

  it('cannot be typed in while the copies are read again after finalizing', async () => {
    refetchMock.mockImplementation(() => new Promise(() => {}));
    answer({ report: reportFixture({ checks: [] }) });
    const el = await render(<Forms1322Report />);
    expect(find('cell-edit')).not.toBeNull();
    await click(byTestId(el, 'open-finalize'));
    await click(inDialog('confirm-finalize'));
    expect(find('cell-edit')).toBeNull();
    expect(find('open-finalize')).toBeNull();
    refetchMock.mockImplementation(async () => undefined);
  });

  it('has nothing to finalize in a year with nothing on it', async () => {
    answer({ report: reportFixture({ forms: [] }) });
    await render(<Forms1322Report />);
    expect(find('open-finalize')).toBeNull();
  });

  it('asks for a reason to finalize while a check fails', async () => {
    answer({ report: reportFixture() });
    const el = await render(<Forms1322Report />);
    await click(byTestId(el, 'open-finalize'));
    expect(inDialog('finalize-once').textContent).toContain('cannot be undone');
    expect(inDialog('finalize-failed-checks').textContent).toContain('A purchase is not known');
    expect(inDialog('confirm-finalize').hasAttribute('disabled')).toBe(true);

    const reason = inDialog('finalize-reason') as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(reason, ' Checked by hand ');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(inDialog('confirm-finalize'));
    expect(finalizeMock).toHaveBeenCalledWith({ year: 2025, reason: 'Checked by hand' });
  });

  it('keeps typed values whose figures changed, by typing them again', async () => {
    const changedCells = [{ cellId: 'row:a/b:originalPrice', value: '5000' }];
    answer({ report: reportFixture({ changedCells }) });
    const el = await render(<Forms1322Report />);
    const tab = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].at(-1)!;
    await act(async () =>
      tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })),
    );
    await click(byTestId(el, 'keep-changed'));
    expect(updateMock).toHaveBeenCalledWith({ year: 2025, input: { cells: changedCells } });
  });

  it('names a typed field 56 as code 029 only while the two are equal', async () => {
    answer({ report: reportFixture({ salesTotal: 7000 }) });
    const el = await render(<Forms1322Report />);
    expect(byTestId(el, 'year-totals').textContent).not.toContain('field 56, code 029');
    expect(byTestId(el, 'code-029').textContent).toContain('6,400');
  });

  it('clears typed values that no form uses any more', async () => {
    answer({
      report: reportFixture({ unusedCells: ['form:LOCAL-WITHHELD:forms867Count', 'row:x:loss'] }),
    });
    const el = await render(<Forms1322Report />);
    const tab = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].at(-1)!;
    // Radix opens a tab on the press of the mouse, not on the click
    await act(async () =>
      tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })),
    );
    expect(byTestId(el, 'tax-report-comparison').textContent).toContain('905');
    await click(byTestId(el, 'clear-unused'));
    expect(updateMock).toHaveBeenCalledWith({
      year: 2025,
      input: {
        cells: [
          { cellId: 'form:LOCAL-WITHHELD:forms867Count', value: null },
          { cellId: 'row:x:loss', value: null },
        ],
      },
    });
  });

  it('names the sales left out as not traded', async () => {
    answer({ report: reportFixture({ nonTradedSaleCount: 3, nonTradedTurnover: 12_345 }) });
    const el = await render(<Forms1322Report />);
    expect(byTestId(el, 'not-traded').textContent).toContain('Sales left out: 3, amounting to 12,345');
  });

  it('does not say that nothing was sold when all sales were left out', async () => {
    answer({
      report: reportFixture({ forms: [], nonTradedSaleCount: 3, nonTradedTurnover: 12_345 }),
    });
    const empty = await render(<Forms1322Report />);
    expect(byTestId(empty, 'no-forms').textContent).toContain('No traded securities were sold');
    expect(byTestId(empty, 'not-traded')).toBeTruthy();
  });

  it('says so when nothing was sold in the year', async () => {
    answer({ report: reportFixture({ forms: [], checks: [], salesTotal: 0 }) });
    const el = await render(<Forms1322Report />);
    expect(find('no-forms')).not.toBeNull();
    expect(byTestId(el, 'print-forms').hasAttribute('disabled')).toBe(true);
  });

  it('does not print or edit forms that could not be read again', async () => {
    answer({ report: reportFixture(), error: new Error('Made-up failure') });
    const el = await render(<Forms1322Report />);
    expect(find('report-error')).not.toBeNull();
    expect(byTestId(el, 'print-forms').hasAttribute('disabled')).toBe(true);
    expect(find('cell-edit')).toBeNull();
  });
});
