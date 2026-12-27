import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { FinalizeDialog } from '../finalize-dialog.js';

const { finalizeMock } = vi.hoisted(() => ({ finalizeMock: vi.fn() }));

vi.mock('../../../../../hooks/use-finalize-financial-statements.js', () => ({
  useFinalizeFinancialStatements: () => ({
    fetching: false,
    finalizeFinancialStatements: finalizeMock,
  }),
}));

const FAILED = [
  { key: 'all-placed', message: 'Made-up sentence: 2 accounts sit under no row.' },
  { key: 'notes-reviewed', message: 'Made-up sentence: 1 note is not reviewed.' },
];

const inBody = <T extends HTMLElement = HTMLElement>(testId: string): T | null =>
  document.body.querySelector<T>(`[data-testid="${testId}"]`);

async function typeReason(value: string): Promise<void> {
  const area = inBody<HTMLTextAreaElement>('finalize-reason')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('FinalizeDialog', () => {
  const onFinalized = vi.fn();
  beforeEach(() => {
    onFinalized.mockClear();
    finalizeMock.mockReset().mockResolvedValue({ id: 'owner:2025', year: 2025, status: 'FINAL' });
  });
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  it('says what finalizing does, and asks for no reason when no check fails', async () => {
    const el = await render(
      <FinalizeDialog year={2025} failedChecks={[]} again={false} onFinalized={onFinalized} />,
    );
    expect(byTestId(el, 'open-finalize').textContent).toBe('Finalize');
    expect(inBody('finalize-dialog')).toBeNull();

    await click(byTestId(el, 'open-finalize'));
    const dialog = inBody('finalize-dialog')!;
    expect(dialog.textContent).toContain('Finalize the statements of 2025?');
    expect(dialog.textContent).toContain("stored as the year's final statements");
    expect(dialog.textContent).toContain('print its figures as the prior year');
    expect(inBody('finalize-replaces')!.textContent).toBe(
      'Finalizing the year again later replaces this copy.',
    );
    expect(inBody('finalize-failed-checks')).toBeNull();
    expect(inBody('finalize-reason')).toBeNull();

    const confirm = inBody<HTMLButtonElement>('confirm-finalize')!;
    expect(confirm.disabled).toBe(false);
    await click(confirm);
    expect(finalizeMock).toHaveBeenCalledWith({ year: 2025, reason: null });
    expect(onFinalized).toHaveBeenCalledTimes(1);
    expect(inBody('finalize-dialog')).toBeNull();
  });

  it('lists the checks that fail and needs a typed reason for them', async () => {
    const el = await render(
      <FinalizeDialog year={2025} failedChecks={FAILED} again={false} onFinalized={onFinalized} />,
    );
    await click(byTestId(el, 'open-finalize'));
    const failed = inBody('finalize-failed-checks')!;
    expect(failed.querySelector('p')?.textContent).toBe('2 checks fail');
    expect([...failed.querySelectorAll('li')].map(li => li.textContent)).toEqual(
      FAILED.map(check => check.message),
    );

    const confirm = inBody<HTMLButtonElement>('confirm-finalize')!;
    expect(confirm.disabled).toBe(true);
    // blanks are not a reason
    await typeReason('   ');
    expect(confirm.disabled).toBe(true);
    await typeReason('  The auditor reviewed the notes on paper ');
    expect(confirm.disabled).toBe(false);

    await click(confirm);
    expect(finalizeMock).toHaveBeenCalledWith({
      year: 2025,
      reason: 'The auditor reviewed the notes on paper',
    });
    expect(onFinalized).toHaveBeenCalledTimes(1);
  });

  it('stays open, with the reason, when the year was not finalized', async () => {
    finalizeMock.mockResolvedValue(undefined);
    const el = await render(
      <FinalizeDialog year={2025} failedChecks={FAILED.slice(0, 1)} again={false} onFinalized={onFinalized} />,
    );
    await click(byTestId(el, 'open-finalize'));
    expect(inBody('finalize-failed-checks')!.querySelector('p')?.textContent).toBe('1 check fails');
    await typeReason('A reason');
    await click(inBody('confirm-finalize'));
    expect(onFinalized).not.toHaveBeenCalled();
    expect(inBody<HTMLTextAreaElement>('finalize-reason')!.value).toBe('A reason');
  });

  it('reads the checks again when it opens and after a finalize that failed', async () => {
    finalizeMock.mockResolvedValue(undefined);
    const onRefresh = vi.fn();
    const el = await render(
      <FinalizeDialog year={2025} failedChecks={[]} again={false} onFinalized={onFinalized} onRefresh={onRefresh} />,
    );
    expect(onRefresh).not.toHaveBeenCalled();
    await click(byTestId(el, 'open-finalize'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    await click(inBody('confirm-finalize'));
    expect(onFinalized).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(2);
    // and not after one that went through: the screen reads everything then
    finalizeMock.mockResolvedValue({ id: 'owner:2025', year: 2025, status: 'FINAL' });
    await click(inBody('confirm-finalize'));
    expect(onFinalized).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it('confirms nothing while the checks are read again', async () => {
    const el = await render(
      <FinalizeDialog year={2025} failedChecks={[]} again={false} onFinalized={onFinalized} refreshing />,
    );
    await click(byTestId(el, 'open-finalize'));
    expect(inBody('finalize-checking')!.textContent).toContain('Reading the checks again');
    expect(inBody<HTMLButtonElement>('confirm-finalize')!.disabled).toBe(true);
    await click(inBody('confirm-finalize'));
    expect(finalizeMock).not.toHaveBeenCalled();
  });

  it('needs a reason for a year that has not ended, with or without a failing check', async () => {
    const el = await render(
      <FinalizeDialog year={2026} failedChecks={[]} notEndedUntil="2026-12-31" again={false} onFinalized={onFinalized} />,
    );
    await click(byTestId(el, 'open-finalize'));
    expect(inBody('finalize-not-ended')!.textContent).toContain('The year 2026 has not ended');
    expect(inBody('finalize-not-ended')!.textContent).toContain('2026');
    expect(inBody('finalize-failed-checks')).toBeNull();
    expect(document.body.querySelector('label[for="finalize-reason"]')!.textContent).toBe(
      'Why are the statements finalized before the year has ended?',
    );
    expect(inBody<HTMLButtonElement>('confirm-finalize')!.disabled).toBe(true);
    await typeReason('  An interim copy for the bank ');
    await click(inBody('confirm-finalize'));
    expect(finalizeMock).toHaveBeenCalledWith({ year: 2026, reason: 'An interim copy for the bank' });
    cleanup();
    document.body.innerHTML = '';

    const both = await render(
      <FinalizeDialog year={2026} failedChecks={FAILED} notEndedUntil="2026-12-31" again={false} onFinalized={onFinalized} />,
    );
    await click(byTestId(both, 'open-finalize'));
    expect(inBody('finalize-not-ended')).toBeTruthy();
    expect(inBody('finalize-failed-checks')!.querySelectorAll('li')).toHaveLength(2);
    expect(document.body.querySelector('label[for="finalize-reason"]')!.textContent).toBe(
      'Why are the statements finalized although a check fails and the year has not ended?',
    );
  });

  it('says that finalizing again replaces the final copy', async () => {
    const el = await render(
      <FinalizeDialog year={2025} failedChecks={[]} again onFinalized={onFinalized} />,
    );
    expect(byTestId(el, 'open-finalize').textContent).toBe('Finalize again');
    await click(byTestId(el, 'open-finalize'));
    expect(inBody('finalize-dialog')!.textContent).toContain(
      'Finalize the statements of 2025 again?',
    );
    expect(inBody('finalize-replaces')!.textContent).toBe(
      'The final copy the year already has is replaced, and cannot be brought back.',
    );
    expect(inBody('confirm-finalize')!.textContent).toBe('Finalize again');
  });

  it('is disabled, with the reason beside it, while something blocks finalizing', async () => {
    const el = await render(
      <FinalizeDialog
        year={2025}
        failedChecks={[]}
        again={false}
        blocked="Save the settings first"
        onFinalized={onFinalized}
      />,
    );
    const open = byTestId(el, 'open-finalize') as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    expect(open.title).toBe('Save the settings first');
    expect(byTestId(el, 'finalize-blocked').textContent).toBe('Save the settings first');
  });
});
