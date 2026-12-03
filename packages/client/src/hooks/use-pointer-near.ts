import { useEffect, useRef, useState } from 'react';

type Options = {
  /** How far above or below the element still counts as near, in px. */
  margin?: number;
  /** How long the pointer must stay near before `onNear` is called. */
  dwellMs?: number;
  /** Turn the watching off, once there is nothing left to do on approach. */
  enabled?: boolean;
};

/** Whether a pointer at height `y` is within `margin` px of an element's top or bottom edge. */
export function isWithin(
  rect: { top: number; bottom: number },
  y: number,
  margin: number,
): boolean {
  return y >= rect.top - margin && y <= rect.bottom + margin;
}

/**
 * Calls `onNear` when the pointer comes to rest near an element: within `margin` px above or below
 * it, for `dwellMs`. For starting work a click on the element will need (a fetch) while the
 * pointer is still on its way there.
 *
 * The pointer is watched on the element's parent, so only while it is over the block the element
 * belongs to; a block elsewhere on the page costs nothing. A pointer that only passes by on its
 * way somewhere else does not stay `dwellMs`, and calls nothing.
 *
 * Attach the returned callback as the element's `ref`.
 */
export function usePointerNear<T extends HTMLElement>(
  onNear: () => void,
  { margin = 64, dwellMs = 100, enabled = true }: Options = {},
): (element: T | null) => void {
  const [element, setElement] = useState<T | null>(null);
  const latest = useRef(onNear);
  useEffect(() => {
    latest.current = onNear;
  });

  useEffect(() => {
    const container = element?.parentElement;
    if (!element || !container || !enabled) {
      return;
    }
    let dwell: ReturnType<typeof setTimeout> | undefined;
    const leave = (): void => {
      clearTimeout(dwell);
      dwell = undefined;
    };
    const onPointerMove = (event: PointerEvent): void => {
      // A touch scrolls the page; it has no approach to see coming.
      if (event.pointerType === 'touch') {
        return;
      }
      if (!isWithin(element.getBoundingClientRect(), event.clientY, margin)) {
        leave();
        return;
      }
      dwell ??= setTimeout(() => latest.current(), dwellMs);
    };
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerleave', leave);
    return () => {
      leave();
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', leave);
    };
  }, [element, enabled, margin, dwellMs]);

  return setElement;
}
