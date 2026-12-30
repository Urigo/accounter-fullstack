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
    expect(fileMock).toHaveBeenCalledWith(2026);
    expect(warnings()?.textContent).toContain(WARNING);

    formMock.mockResolvedValue([]);
    await click('Summary (PDF)');
    expect(formMock).toHaveBeenCalledWith({ form: 'FORM_126', year: 2026 });
    expect(warnings()).toBeNull();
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
