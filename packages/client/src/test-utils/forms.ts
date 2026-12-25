import { act } from 'react';

/** For tests that use a screen the way a person does. */

/** The button or link that reads `name`, or null. */
export function control(container: ParentNode, name: string): HTMLElement | null {
  return (
    [...container.querySelectorAll<HTMLElement>('button, a')].find(
      element => element.textContent.trim() === name,
    ) ?? null
  );
}

/** Clicks the button or link that reads `name`, and waits for what follows. */
export async function clickOn(container: ParentNode, name: string): Promise<void> {
  const element = control(container, name);
  if (!element) {
    throw new Error(`Nothing to click reads "${name}"`);
  }
  await act(async () => {
    element.click();
  });
}

/** Types into the only field that matches, as React sees typing, and sends its form. */
export async function fillIn(
  container: ParentNode,
  selector: string,
  value: string,
): Promise<void> {
  const input = container.querySelector<HTMLInputElement>(selector);
  if (!input) {
    throw new Error(`No field matches ${selector}`);
  }
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    input.form!.requestSubmit();
    // The form checks what was typed before it hands it on.
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}
