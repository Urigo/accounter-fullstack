import { act } from 'react';

/**
 * The open "Discard unsaved changes?" dialog that `UnsavedChangesBlocker` shows, or null. Radix
 * renders it in a portal on `document.body`, outside the test's own container.
 */
export function unsavedChangesDialog(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[role="alertdialog"]');
}

/** The question the open dialog asks, or null when none is open */
export function unsavedChangesQuestion(): string | null {
  return unsavedChangesDialog()?.querySelector('p')?.textContent ?? null;
}

/** Answers the open dialog: discard the changes, or keep editing */
export async function answerUnsavedChanges(discard: boolean): Promise<void> {
  const dialog = unsavedChangesDialog();
  if (!dialog) {
    throw new Error('No unsaved-changes dialog is open');
  }
  const label = discard ? 'Discard changes' : 'Keep editing';
  const button = [...dialog.querySelectorAll('button')].find(
    candidate => candidate.textContent === label,
  );
  if (!button) {
    throw new Error(`The unsaved-changes dialog has no "${label}" button`);
  }
  await act(async () => {
    button.click();
  });
}
