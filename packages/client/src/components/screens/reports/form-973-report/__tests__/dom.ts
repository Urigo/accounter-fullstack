import { act } from 'react';

/** Types into an input the way React sees it: through the native setter, then an `input` event */
export async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Clicks an element and lets React settle */
export async function click(element: Element | null | undefined): Promise<void> {
  if (!element) {
    throw new Error('Nothing to click');
  }
  await act(async () => (element as HTMLElement).click());
}

/** The button with this text: an exact match first (`No` is not `Not set`), else one containing it */
export function buttonByText(root: ParentNode, text: string): HTMLButtonElement {
  const buttons = [...root.querySelectorAll('button')];
  const found =
    buttons.find(button => button.textContent?.trim() === text) ??
    buttons.find(button => button.textContent?.includes(text));
  if (!found) {
    throw new Error(`No button "${text}"`);
  }
  return found;
}
