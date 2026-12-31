import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, typeInto } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Form1323Report } from '../index.js';
import { reportFixture } from './fixtures.js';

const { useQueryMock, navigateMock, updateMock, finalizeMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  updateMock: vi.fn(),
  finalizeMock: vi.fn(),
  refetchMock: vi.fn(async () => undefined),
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
  useSearchParams: () => [new URLSearchParams('?year=2025')],
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('../../../../../hooks/use-update-report-1323.js', () => ({
  useUpdateReport1323: () => ({ fetching: false, updateReport1323: updateMock }),
}));

vi.mock('../../../../../hooks/use-finalize-report-1323.js', () => ({
  useFinalizeReport1323: () => ({ fetching: false, finalizeReport1323: finalizeMock }),
}));

vi.mock('../../../../../hooks/use-business-year-range.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../hooks/use-business-year-range.js')>()),
  useBusinessYearRange: () => ({ minYear: 2020, maxYear: 2026, fetching: false }),
}));

const FINALIZED_AT = '2026-03-01T10:00:00.000Z';

type Answer = { report: object | null; error?: Error };

/** Answers the queries of the screen: the draft and the final copy */
function answer(draft: Answer, final: Answer = { report: null }) {
  useQueryMock.mockImplementation(
    ({ variables, pause }: { variables: Record<string, unknown>; pause?: boolean }) => {
      const { report, error } = variables['version'] === 'FINAL' ? final : draft;
      const data = pause || !report ? undefined : { report1323: report };
      return [{ data, fetching: false, error }, refetchMock];
    },
  );
}

const find = (testId: string) => document.body.querySelector(`[data-testid="${testId}"]`);
const inDialog = (testId: string) => byTestId(document.body, testId);
const openChecks = (el: HTMLElement) =>
  // Radix opens a tab on the press of the mouse, not on the click
  act(async () =>
    [...el.querySelectorAll('[role="tab"]')]
      .at(-1)!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })),
  );

describe('Form1323Report', () => {
  beforeEach(() => {
    updateMock.mockResolvedValue({ id: 'owner:2025' });
    finalizeMock.mockResolvedValue({ id: 'owner:2025:final' });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the form under the note that its figures wait for the accountant', async () => {
    answer({ report: reportFixture() });
    const el = await render(<Form1323Report />);
    expect(byTestId(el, 'form-1323-1')).toBeTruthy();
    expect(byTestId(el, 'awaiting-accountant').textContent).toContain('form 1344');
    expect(byTestId(el, 'failed-checks-count').textContent).toBe('1');
    expect(byTestId(el, 'draft-mark')).toBeTruthy();
  });

  it('saves a typed cell', async () => {
    answer({ report: reportFixture() });
    const el = await render(<Form1323Report />);
    await click(el.querySelector('[data-cell="amount:494"]'));
    await typeInto(inDialog('cell-form').querySelector('input')!, '7');
    await click(inDialog('cell-save'));
    expect(updateMock).toHaveBeenCalledWith({
      year: 2025,
      input: { cells: [{ cellId: 'amount:494', value: '7' }] },
    });
    expect(find('cell-form')).toBeNull();
  });

  it('can be typed in, and not printed, when the books have nothing from abroad', async () => {
    answer({ report: reportFixture({ hasContent: false, amounts: [] }) });
    const el = await render(<Form1323Report />);
    expect(find('no-content')).not.toBeNull();
    expect(find('cell-edit')).not.toBeNull();
    expect(byTestId(el, 'print-form').hasAttribute('disabled')).toBe(true);
  });

  it('shows the final copy of a finalized year, and the draft on demand, both read-only', async () => {
    answer(
      { report: reportFixture({ finalizedAt: FINALIZED_AT, differsFromFinal: false }) },
      { report: reportFixture({ status: 'FINAL', finalizedAt: FINALIZED_AT }) },
    );
    const el = await render(<Form1323Report />);
    expect(find('finalized-line')).not.toBeNull();
    expect(find('draft-mark')).toBeNull();
    expect(find('open-finalize')).toBeNull();
    expect(find('cell-edit')).toBeNull();
    await click(el.querySelector('[data-version="DRAFT"]'));
    expect(find('draft-mark')).not.toBeNull();
    expect(find('year-final')).not.toBeNull();
    expect(find('cell-edit')).toBeNull();
  });

  it('shows the final copy of a year whose draft cannot be computed', async () => {
    answer(
      { report: null, error: new Error('Made-up failure') },
      { report: reportFixture({ status: 'FINAL', finalizedAt: FINALIZED_AT }) },
    );
    const el = await render(<Form1323Report />);
    expect(find('finalized-line')).not.toBeNull();
    expect(find('draft-failed')).not.toBeNull();
    expect(find('report-error')).toBeNull();
    expect(find('version-switch')).toBeNull();
    expect(byTestId(el, 'print-form').hasAttribute('disabled')).toBe(false);
  });

  it('reads both copies again when neither could be read', async () => {
    const failure = { report: null, error: new Error('Made-up failure') };
    answer(failure, failure);
    const el = await render(<Form1323Report />);
    await click(byTestId(el, 'report-error').querySelector('button'));
    expect(refetchMock).toHaveBeenCalledTimes(2);
  });

  it('says that the checks of a final year are of the figures as computed now', async () => {
    answer(
      { report: reportFixture({ finalizedAt: FINALIZED_AT, differsFromFinal: false }) },
      { report: reportFixture({ status: 'FINAL', finalizedAt: FINALIZED_AT }) },
    );
    const el = await render(<Form1323Report />);
    await openChecks(el);
    expect(find('checks-of-draft')).not.toBeNull();
  });

  it('cannot be typed in while the copies are read again after finalizing', async () => {
    refetchMock.mockImplementation(() => new Promise(() => {}));
    answer({ report: reportFixture({ checks: [] }) });
    const el = await render(<Form1323Report />);
    expect(find('cell-edit')).not.toBeNull();
    await click(byTestId(el, 'open-finalize'));
    await click(inDialog('confirm-finalize'));
    expect(find('cell-edit')).toBeNull();
    expect(find('open-finalize')).toBeNull();
    refetchMock.mockImplementation(async () => undefined);
  });

  it('has nothing to finalize in a year with nothing on it', async () => {
    answer({ report: reportFixture({ hasContent: false, amounts: [] }) });
    await render(<Form1323Report />);
    expect(find('open-finalize')).toBeNull();
  });

  it('asks for a reason to finalize while a check fails', async () => {
    answer({ report: reportFixture() });
    const el = await render(<Form1323Report />);
    await click(byTestId(el, 'open-finalize'));
    expect(inDialog('finalize-once').textContent).toContain('cannot be undone');
    expect(inDialog('finalize-failed-checks').textContent).toContain('A country is not known');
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

  it('sets the foreign tax beside the one the tax computation credits from', async () => {
    answer({ report: reportFixture() });
    const el = await render(<Form1323Report />);
    await openChecks(el);
    const rows = [...byTestId(el, 'foreign-tax-credit').querySelectorAll('tbody tr')].map(
      row => row.textContent,
    );
    // from the tax on the form to the tax counted, line by line: 290 − 30 − 10 + 25 + 0 = 275
    expect(rows.slice(2, 8).map(text => text!.replace(/^[^\d−]*/, ''))).toEqual([
      '290',
      '−30',
      '−10',
      '25',
      '0',
      '275',
    ]);
  });

  it('says so when there is no tax computation to compare with', async () => {
    answer({ report: reportFixture({ foreignTaxCredit: null }) });
    const el = await render(<Form1323Report />);
    await openChecks(el);
    expect(find('no-tax-computation')).not.toBeNull();
  });

  it('keeps or clears typed values that the checks point at', async () => {
    const changedCells = [{ cellId: 'country:426:US', value: '700' }];
    answer({ report: reportFixture({ changedCells, unusedCells: ['amount:999'] }) });
    const el = await render(<Form1323Report />);
    await openChecks(el);
    await click(byTestId(el, 'keep-changed'));
    expect(updateMock).toHaveBeenCalledWith({ year: 2025, input: { cells: changedCells } });
    await click(byTestId(el, 'clear-unused'));
    expect(updateMock).toHaveBeenLastCalledWith({
      year: 2025,
      input: { cells: [{ cellId: 'amount:999', value: null }] },
    });
  });

  it('does not print or edit a form that could not be read again', async () => {
    answer({ report: reportFixture(), error: new Error('Made-up failure') });
    const el = await render(<Form1323Report />);
    expect(find('report-error')).not.toBeNull();
    expect(byTestId(el, 'print-form').hasAttribute('disabled')).toBe(true);
    expect(find('cell-edit')).toBeNull();
  });
});
