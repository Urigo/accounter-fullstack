import { useCallback, type RefObject } from 'react';

/**
 * Publishes an element's height as a CSS variable on another element, so that it can be positioned
 * against it: a sticky row below another sticky row takes its `top` from the height of the one
 * above. The variable follows the element as it resizes (a toolbar that wraps).
 *
 * Returns a ref callback for the measured element; `target` is where the variable is set, and the
 * variable reaches that element's descendants. Changing a variable restyles everything under its
 * target, so set it on the element that reads it, or on the closest ancestor of all that do.
 *
 * The height is read from a `ResizeObserver`, after the browser has laid the page out. Reading it
 * while React commits (`offsetHeight`) would lay out the whole page there and then, again for each
 * measured element, and the variable it sets would make the browser do it once more.
 */
export function useHeightVariable(
  name: `--${string}`,
  target: RefObject<HTMLElement | null>,
): (element: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (element: HTMLElement | null) => {
      if (!element || typeof ResizeObserver === 'undefined') {
        return undefined;
      }
      let published: { node: HTMLElement; value: string } | null = null;
      const observer = new ResizeObserver(([entry]) => {
        const node = target.current;
        if (!entry || !node) {
          return;
        }
        const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        const value = `${height}px`;
        if (published?.node === node && published.value === value) {
          return;
        }
        node.style.setProperty(name, value);
        published = { node, value };
      });
      observer.observe(element, { box: 'border-box' });
      return () => {
        observer.disconnect();
        published?.node.style.removeProperty(name);
      };
    },
    [name, target],
  );
}
