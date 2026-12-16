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
