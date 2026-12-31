import { act } from 'react';

/** Types into a React-controlled text box: React tracks the value, so go through the setter. */
export function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Types into the form's text box. */
export function writeText(form: Element, value: string): void {
  act(() => setTextareaValue(form.querySelector<HTMLTextAreaElement>('textarea')!, value));
}

/** Presses the form's submit button, and waits for the send to settle. */
export async function submit(form: Element): Promise<void> {
  await act(async () => {
    form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
  });
}

export function chooseOption(select: HTMLSelectElement, value: string): void {
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/**
 * Types into a React-controlled text box with the caret somewhere in it, as typing does: the value
 * changes and the caret follows. `caret` defaults to the end.
 */
export function writeTextWithCaret(
  textarea: HTMLTextAreaElement,
  value: string,
  caret: number = value.length,
): void {
  act(() => {
    textarea.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(textarea, value);
    textarea.setSelectionRange(caret, caret);
    // `input` is what React turns into onChange, and it reads the caret from the element.
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Presses a key in the text box. Resolves to whether nothing cancelled it (it was not used). */
export function pressKey(
  textarea: HTMLTextAreaElement,
  key: string,
  options: KeyboardEventInit = {},
): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  act(() => {
    textarea.dispatchEvent(event);
  });
  return !event.defaultPrevented;
}
