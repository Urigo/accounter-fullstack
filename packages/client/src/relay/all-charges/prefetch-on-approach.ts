import { useCallback, useEffect, useRef, type FocusEvent, type PointerEvent } from 'react';
import { fetchQuery, useRelayEnvironment } from 'react-relay';
import { createOperationDescriptor, getRequest } from 'relay-runtime';
import type { ChargeExpansionQuery } from '../__generated__/ChargeExpansionQuery.graphql.js';
import { QUIET_REQUEST, wasSentRecently } from '../network.js';
import { chargeExpansionQuery } from './charge-expansion.js';
import { notePrefetch } from './prefetch-stats.js';

/**
 * Fetching a charge's details before its row is opened.
 *
 * Opening a row is a click on a small button at its end, and the pointer spends a few hundred
 * milliseconds getting there. That is enough for the first part of the details to arrive, if the
 * request starts when the pointer heads for the row and not when the button is clicked. The
 * details go into the store, and the row reads them from there when it opens.
 */

/** How far ahead of the pointer to look: where it will be if it keeps moving as it does now. */
const LOOK_AHEAD_MS = 150;

/**
 * Above this speed (px per ms) the pointer is crossing the list, not heading for a row in it. A
 * sweep from the top of the table to the bottom would otherwise ask for every row on the way.
 */
const TOO_FAST = 1.2;

/** A pointer that has not moved for this long is taken to rest where it is. */
const REST_MS = 80;

/** A gap between two samples longer than this means the pointer paused in between. */
const PAUSE_MS = 120;

/** How many prefetches may be waiting for their first part at once. */
const MAX_PENDING = 2;

/** How long a prefetched charge is kept in the store for a row that has not been opened. */
const HOLD_MS = 60_000;

export type PointerSample = { x: number; y: number; time: number };

/**
 * The point the pointer is heading for, given its last two positions. Null when there is no
 * telling: it is moving too fast to be heading anywhere in the list, or this is the first that is
 * known of its motion (it has just entered the list, or moved after a pause). A pointer that then
 * stays where it is counts as resting there, which `usePrefetchOnApproach` handles.
 */
export function aimOf(
  previous: PointerSample | null,
  current: PointerSample,
): { x: number; y: number } | null {
  const elapsed = previous ? current.time - previous.time : 0;
  if (!previous || elapsed <= 0 || elapsed > PAUSE_MS) {
    return null;
  }
  const velocityX = (current.x - previous.x) / elapsed;
  const velocityY = (current.y - previous.y) / elapsed;
  if (Math.hypot(velocityX, velocityY) > TOO_FAST) {
    return null;
  }
  // Rows are stacked, so only the vertical motion changes which row is ahead.
  return { x: current.x, y: current.y + velocityY * LOOK_AHEAD_MS };
}

/** The charge whose row is at a point of the viewport, if there is one. */
function chargeAt(point: { x: number; y: number }): string | null {
  const y = Math.min(Math.max(point.y, 0), window.innerHeight - 1);
  const row = document.elementFromPoint(point.x, y)?.closest('tr[data-charge-id]');
  return row?.getAttribute('data-charge-id') ?? null;
}

type ApproachHandlers = {
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
};

/**
 * Handlers for the element around the table rows. They call `prefetch` with a charge's id when
 * the pointer heads for its row or rests on it, when the row is pressed (a touch has no approach)
 * and when focus moves into it (the keyboard's way to the expand button).
 */
export function usePrefetchOnApproach(prefetch: (chargeId: string) => void): ApproachHandlers {
  const last = useRef<PointerSample | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(rest.current), []);

  const prefetchAt = useCallback(
    (point: { x: number; y: number } | null): void => {
      const chargeId = point && chargeAt(point);
      if (chargeId) {
        prefetch(chargeId);
      }
    },
    [prefetch],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>): void => {
      // A touch moves the page, not a pointer over it.
      if (event.pointerType === 'touch') {
        return;
      }
      const sample = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      prefetchAt(aimOf(last.current, sample));
      last.current = sample;
      // The last move before the pointer stops may have been a fast one, which aims nowhere.
      clearTimeout(rest.current);
      rest.current = setTimeout(() => prefetchAt(sample), REST_MS);
    },
    [prefetchAt],
  );

  const onRowEvent = useCallback(
    (event: { target: EventTarget }): void => {
      const row = (event.target as Element).closest?.('tr[data-charge-id]');
      const chargeId = row?.getAttribute('data-charge-id');
      if (chargeId) {
        prefetch(chargeId);
      }
    },
    [prefetch],
  );

  // Gone from the list: it is not resting on the row it left over, and its next move in is a new
  // start.
  const onPointerLeave = useCallback((): void => {
    clearTimeout(rest.current);
    last.current = null;
  }, []);

  return { onPointerMove, onPointerLeave, onPointerDown: onRowEvent, onFocus: onRowEvent };
}

/**
 * Returns a function that fetches a charge's details into the store, unless they were fetched a
 * moment ago (then they are there, or on their way) or enough prefetches are already waiting.
 */
export function usePrefetchChargeDetails(): (chargeId: string) => void {
  const environment = useRelayEnvironment();
  const pending = useRef(new Set<string>());

  return useCallback(
    (chargeId: string) => {
      const variables = { id: chargeId };
      const request = getRequest(chargeExpansionQuery);
      if (
        pending.current.has(chargeId) ||
        pending.current.size >= MAX_PENDING ||
        wasSentRecently(request.params.name, variables)
      ) {
        return;
      }
      // Kept in the store for a while, for the row to read when it opens.
      const hold = environment.retain(createOperationDescriptor(request, variables));
      setTimeout(() => hold.dispose(), HOLD_MS);

      notePrefetch(chargeId);
      pending.current.add(chargeId);
      const settled = (): void => {
        pending.current.delete(chargeId);
      };
      fetchQuery<ChargeExpansionQuery>(environment, chargeExpansionQuery, variables, {
        fetchPolicy: 'network-only',
        networkCacheConfig: QUIET_REQUEST,
      }).subscribe({
        // Its first part is what a row needs to open; the deferred parts follow on their own.
        next: settled,
        // A failed prefetch is not the user's problem; opening the row asks again and reports.
        error: settled,
        complete: settled,
      });
    },
    [environment],
  );
}
