/** @vitest-environment happy-dom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Form126Card } from '../audit/form-126-card.js';

const { fileMock, formMock } = vi.hoisted(() => ({ fileMock: vi.fn(), formMock: vi.fn() }));

vi.mock('../../../hooks/use-download-payroll-form.js', () => ({
  useDownloadForm126File: () => ({ downloading: false, downloadForm126File: fileMock }),
  useDownloadPayrollForm: () => ({ downloading: false, downloadForm: formMock }),
}));

const WARNING =
  'Field 117 (surtax) is empty: the pay passes the surtax threshold, and salary records keep one amount of income tax. Check: Noa Example (2026-12).';

describe('Form126Card', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<Form126Card initialYear={2026} />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    fileMock.mockReset();
    formMock.mockReset();
  });

  const warnings = () => container.querySelector('[data-testid="form-126-warnings"]');
  const click = (name: string) =>
    act(async () =>
      [...container.querySelectorAll('button')]
        .find(button => button.textContent?.trim() === name)!
        .click(),
    );

  it('shows what the file could not fill, until a download has nothing to say', async () => {
    expect(warnings()).toBeNull();
    fileMock.mockResolvedValue([WARNING]);
    await click('Form 126 file');
    expect(fileMock).toHaveBeenCalledWith({ year: 2026, report: 'ANNUAL', correction: false });
    expect(warnings()?.textContent).toContain(WARNING);

    formMock.mockResolvedValue([]);
    await click('Summary (PDF)');
    expect(formMock).toHaveBeenCalledWith({ form: 'FORM_126', year: 2026 });
    expect(warnings()).toBeNull();
  });

  it('downloads the report that was chosen, as a correction of one that was sent', async () => {
    fileMock.mockResolvedValue([]);
    const links = () => [...container.querySelectorAll('a')].map(link => link.textContent);
    expect(links()).toEqual(['Tax Authority upload page', 'Bituach Leumi upload page']);

    // Radix opens the list on a primary-button pointerdown, and renders it in a portal
    await act(async () =>
      container
        .querySelector('[role="combobox"]')!
        .dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
        ),
    );
    const option = [...document.querySelectorAll('[role="option"]')].find(
      element => element.textContent === 'Bituach Leumi: whole year, by January 18',
    )!;
    await act(async () =>
      option.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })),
    );
    await act(async () => container.querySelector<HTMLElement>('[role="checkbox"]')!.click());
    await click('Form 126 file');
    expect(fileMock).toHaveBeenCalledWith({
      year: 2026,
      report: 'BITUACH_LEUMI_YEAR',
      correction: true,
    });
    // the first report of the year is for Bituach Leumi alone
    expect(links()).toEqual(['Bituach Leumi upload page']);
  });

  it('shows no warnings when the download fails', async () => {
    fileMock.mockResolvedValue(null);
    await click('Form 126 file');
    expect(warnings()).toBeNull();
  });

  it('keeps the warnings of a year to that year', async () => {
    let finish: (warnings: string[]) => void = () => {};
    fileMock.mockReturnValue(new Promise(resolve => (finish = resolve)));
    await click('Form 126 file');
    // the year changes while the file is being prepared
    const previousYear = container.querySelector<HTMLButtonElement>('button')!;
    await act(async () => previousYear.click());
    expect(container.textContent).toContain('2025');
    await act(async () => finish([WARNING]));
    expect(warnings()).toBeNull();
  });
});
