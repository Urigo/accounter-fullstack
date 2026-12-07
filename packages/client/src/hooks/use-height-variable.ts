import { useCallback } from 'react';

/**
 * Publishes an element's height as a CSS variable on its parent, so that the elements after it can
 * be positioned against it: a sticky row below another sticky row takes its `top` from the height
 * of the one above. The variable follows the element as it resizes (a toolbar that wraps).
 *
 * Returns a ref callback for the measured element. The variable is set on that element's parent
 * and so reaches the parent's other descendants; it is removed when the element unmounts.
 */
export function useHeightVariable(
  name: `--${string}`,
): (element: HTMLElement | null) => () => void {
  return useCallback(
    (element: HTMLElement | null) => {
      const target = element?.parentElement;
      if (!element || !target) {
        return () => undefined;
      }
      const publish = (): void => {
        target.style.setProperty(name, `${element.offsetHeight}px`);
      };
      publish();
      if (typeof ResizeObserver === 'undefined') {
        return () => target.style.removeProperty(name);
      }
      const observer = new ResizeObserver(publish);
      observer.observe(element);
      return () => {
        observer.disconnect();
        target.style.removeProperty(name);
      };
    },
    [name],
  );
}
