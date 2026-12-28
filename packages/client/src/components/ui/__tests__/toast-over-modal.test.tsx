import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../sheet.js';

const onOpenChange = vi.fn();

/** Radix starts listening for presses outside a layer one macrotask after it mounts. */
const nextTask = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Radix decides on the click that follows a primary-button press, not on the press itself, and
 * for a scripted click only a microtask later.
 */
async function press(name: string): Promise<void> {
  const target = screen.getByRole('button', { name, hidden: true });
  fireEvent.pointerDown(target, { button: 0 });
  fireEvent.click(target);
  await nextTask();
}

async function renderSheetUnderToast(): Promise<void> {
  render(
    <>
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetTitle>Edit thing</SheetTitle>
          <SheetDescription>Details</SheetDescription>
        </SheetContent>
      </Sheet>
      {/* What sonner renders, next to the modal and not inside it. */}
      <ol data-sonner-toaster>
        <li data-sonner-toast>
          <button type="button">Dismiss toast</button>
        </li>
      </ol>
      <button type="button">Elsewhere</button>
    </>,
  );
  await nextTask();
}

describe('a toast over a modal', () => {
  beforeEach(() => {
    onOpenChange.mockReset();
  });

  it('keeps the modal open when the toast is pressed', async () => {
    await renderSheetUnderToast();

    await press('Dismiss toast');

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('still closes the modal on a press anywhere else outside it', async () => {
    await renderSheetUnderToast();

    await press('Elsewhere');

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
