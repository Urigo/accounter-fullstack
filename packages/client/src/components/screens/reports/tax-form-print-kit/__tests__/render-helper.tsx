import type { ReactElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

/** Renders the element into the document (the client has no testing-library: see its CLAUDE.md) */
export async function render(element: ReactElement): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(element));
  return container;
}

/** Unmounts what `render` mounted; call it from `afterEach` */
export function cleanup(): void {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
}

/** The element with this `data-testid`, which the test expects to exist */
export function byTestId(el: HTMLElement, testId: string): HTMLElement {
  const found = el.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!found) {
    throw new Error(`No element with data-testid="${testId}"`);
  }
  return found;
}
