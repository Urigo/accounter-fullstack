import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { CloseDocumentButton } from '../buttons/close-document-button.js';
import { DownloadCSVButton } from '../buttons/download-csv-button.js';
import { MergeChargesButton } from '../merge-charges/index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../merge-charges/merge-charges-selection-form.js', () => ({
  MergeChargesSelectionForm: () => <div data-slot="merge-form" />,
}));

vi.mock('../../../hooks/use-close-document.js', () => ({
  useCloseDocument: () => ({ closeDocument: vi.fn(async () => true) }),
}));

vi.mock('../modals/preview-document-modal.js', () => ({
  PreviewDocumentModal: () => null,
}));

/**
 * The shadcn `TooltipTrigger` renders a `<button>` of its own unless it is `asChild`, so wrapping a
 * `<Button>` in it puts a button inside a button (invalid HTML, and a React `validateDOMNesting`
 * warning). These tests pin down that the buttons render a single button, and that a tooltip still
 * shows while its button is disabled — a disabled button fires no pointer events, so the trigger is
 * a wrapping span instead.
 */
describe('tooltip triggers', () => {
  let container: HTMLDivElement;
  let root: Root;
  let consoleError: MockInstance<typeof console.error>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    consoleError = vi.spyOn(console, 'error');
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    consoleError.mockRestore();
  });

  function render(element: ReactElement): void {
    act(() => {
      root.render(element);
    });
  }

  function expectNoNestedButtons(): void {
    expect(container.querySelector('button button')).toBeNull();
    const nestingWarnings = consoleError.mock.calls.filter(args =>
      args.some(arg => typeof arg === 'string' && arg.includes('cannot be a descendant of')),
    );
    expect(nestingWarnings).toEqual([]);
  }

  /** Hovers `element` the way a mouse would, then lets the tooltip's open timer run. */
  async function hover(element: Element): Promise<void> {
    await act(async () => {
      element.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
      await new Promise(resolve => setTimeout(resolve, 10));
    });
  }

  function tooltipText(): string {
    return [...document.body.querySelectorAll('[data-slot="tooltip-content"]')]
      .map(node => node.textContent)
      .join('');
  }

  describe('MergeChargesButton', () => {
    const selected = (ids: string[]) => ids.map(id => ({ id, onChange: vi.fn() }));

    it('renders a single button', () => {
      render(<MergeChargesButton selected={selected(['a', 'b'])} resetMergeList={vi.fn()} />);
      expect(container.querySelectorAll('button')).toHaveLength(1);
      expectNoNestedButtons();
    });

    it('explains on hover why a disabled merge button is unavailable', async () => {
      render(<MergeChargesButton selected={selected(['a'])} resetMergeList={vi.fn()} />);
      const button = container.querySelector('button')!;
      expect(button.disabled).toBe(true);
      expectNoNestedButtons();

      // The pointer lands on the wrapping span: the disabled button is `pointer-events: none`.
      await hover(button.parentElement!);
      expect(tooltipText()).toContain('Select at least two different charges to merge');
    });

    it('opens the merge dialog from the enabled button', async () => {
      render(<MergeChargesButton selected={selected(['a', 'b'])} resetMergeList={vi.fn()} />);
      const button = container.querySelector('button')!;
      expect(button.disabled).toBe(false);

      await hover(button);
      expect(tooltipText()).toContain('Merge 2 selected charges');

      act(() => button.click());
      expect(document.body.querySelector('[data-slot="merge-form"]')).not.toBeNull();
    });
  });

  describe('DownloadCSVButton', () => {
    it('renders a single button with its tooltip', async () => {
      render(
        <DownloadCSVButton
          createFileVariables={async () => ({ fileContent: '', fileName: 'x' })}
          label="Export ledger"
        />,
      );
      expect(container.querySelectorAll('button')).toHaveLength(1);
      expectNoNestedButtons();

      await hover(container.querySelector('button')!);
      expect(tooltipText()).toContain('Export ledger');
    });

    it('keeps showing its tooltip while the button is disabled preparing the file', async () => {
      let finish: (value: { fileContent: string; fileName: string }) => void = () => {};
      const createFileVariables = () =>
        new Promise<{ fileContent: string; fileName: string }>(resolve => {
          finish = resolve;
        });
      render(<DownloadCSVButton createFileVariables={createFileVariables} />);
      const button = container.querySelector('button')!;

      act(() => button.click());
      expect(button.disabled).toBe(true);

      await hover(button.parentElement!);
      expect(tooltipText()).toContain('Preparing download…');

      // Let the pending download settle, with a stand-in for the blob URL it creates.
      const originalCreateObjectURL = URL.createObjectURL;
      URL.createObjectURL = () => 'blob:x';
      try {
        await act(async () => finish({ fileContent: 'a', fileName: 'x' }));
      } finally {
        URL.createObjectURL = originalCreateObjectURL;
      }
      expect(button.disabled).toBe(false);
    });
  });

  describe('CloseDocumentButton', () => {
    it('renders a single button that opens the confirmation (no credit invoice)', async () => {
      render(<CloseDocumentButton documentId="d-1" couldIssueCreditInvoice={false} />);
      expect(container.querySelectorAll('button')).toHaveLength(1);
      expectNoNestedButtons();

      const button = container.querySelector('button')!;
      await hover(button);
      expect(tooltipText()).toContain('Close Document');

      act(() => button.click());
      expect(document.body.textContent).toContain('Are you sure you want to close this document?');
    });

    it('renders a single button that opens the credit invoice choice', async () => {
      render(<CloseDocumentButton documentId="d-1" couldIssueCreditInvoice />);
      expect(container.querySelectorAll('button')).toHaveLength(1);
      expectNoNestedButtons();

      const button = container.querySelector('button')!;
      await hover(button);
      expect(tooltipText()).toContain('Close Document');

      act(() => button.click());
      expect(document.body.textContent).toContain('Should Issue Credit Invoice?');
    });
  });
});
