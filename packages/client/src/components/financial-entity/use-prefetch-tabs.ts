import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type PointerEvent,
} from 'react';
import { aimOf, REST_MS, type PointerSample } from '@/helpers/pointer-aim.js';

/**
 * Fetching a tab's data before it is opened.
 *
 * A tab's code comes with its page; what keeps it from showing at once is its own query. The
 * pointer spends a few hundred milliseconds getting to a tab, which is often enough for the query
 * to return, if it starts when the pointer heads for the tab and not when the tab is clicked. The
 * data goes into Relay's store, where the tab finds it when it opens.
 */

/** The attribute that names a tab trigger's `?tab=` value. */
export const TAB_ATTRIBUTE = 'data-entity-tab';

/** How many tab prefetches may be waiting for their data at once. */
const MAX_PENDING = 2;

/** What a tab's prefetch returns: its request, or null when it sent none (fetched a moment ago). */
export type TabPrefetch = () => Promise<unknown> | null;

/** One prefetch for a tab that reads several queries: waits for all those that were sent. */
export function prefetchAll(...requests: (Promise<unknown> | null)[]): Promise<unknown> | null {
  const sent = requests.filter(request => request !== null);
  return sent.length ? Promise.all(sent) : null;
}

type Point = { x: number; y: number };

/** The tab whose trigger is at a point of the viewport, if the point is on the tab bar. */
function tabAt(list: HTMLElement, point: Point): string | null {
  const bar = list.getBoundingClientRect();
  if (point.x < bar.left || point.x > bar.right || point.y < bar.top || point.y > bar.bottom) {
    return null;
  }
  return (
    document
      .elementFromPoint(point.x, point.y)
      ?.closest(`[${TAB_ATTRIBUTE}]`)
      ?.getAttribute(TAB_ATTRIBUTE) ?? null
  );
}

type TabsListHandlers = {
  ref: (element: HTMLElement | null) => void;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
};

/**
 * Props for the tab bar. They prefetch a tab when the pointer heads for its trigger (from anywhere
 * on the page, at a pace that is not a sweep past it) or rests on it, when it is pressed (a touch
 * has no approach) and when it gets the focus. Never the active tab, which has its data.
 */
export function usePrefetchTabs(
  prefetchOf: (tab: string) => TabPrefetch | undefined,
  activeTab: string,
): TabsListHandlers {
  const latest = useRef({ prefetchOf, activeTab });
  useLayoutEffect(() => {
    latest.current = { prefetchOf, activeTab };
  });
  const list = useRef<HTMLElement | null>(null);
  const pending = useRef(new Set<string>());

  const prefetch = useCallback((tab: string | null): void => {
    const { prefetchOf, activeTab } = latest.current;
    if (
      !tab ||
      tab === activeTab ||
      pending.current.has(tab) ||
      pending.current.size >= MAX_PENDING
    ) {
      return;
    }
    const request = prefetchOf(tab)?.();
    if (!request) {
      return;
    }
    pending.current.add(tab);
    void request.finally(() => pending.current.delete(tab));
  }, []);

  useEffect(() => {
    let last: PointerSample | null = null;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const prefetchAt = (point: Point | null): void => {
      if (point && list.current) {
        prefetch(tabAt(list.current, point));
      }
    };
    const onMove = (event: globalThis.PointerEvent): void => {
      // A touch moves the page, not a pointer over it.
      if (event.pointerType === 'touch') {
        return;
      }
      const sample = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      prefetchAt(aimOf(last, sample, 'xy'));
      last = sample;
      // The last move before the pointer stops may have been a fast one, which aims nowhere.
      clearTimeout(rest);
      rest = setTimeout(() => prefetchAt(sample), REST_MS);
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      clearTimeout(rest);
    };
  }, [prefetch]);

  const onTriggerEvent = useCallback(
    (event: { target: EventTarget }): void => {
      const trigger = (event.target as Element).closest?.(`[${TAB_ATTRIBUTE}]`);
      prefetch(trigger?.getAttribute(TAB_ATTRIBUTE) ?? null);
    },
    [prefetch],
  );
  const ref = useCallback((element: HTMLElement | null): void => {
    list.current = element;
  }, []);

  return { ref, onPointerDown: onTriggerEvent, onFocus: onTriggerEvent };
}
