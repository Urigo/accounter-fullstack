/**
 * Where the pointer is heading: shared by the prefetches that start a request when the pointer
 * moves towards something it may click (a charge's row, a page's tab).
 */

/** How far ahead of the pointer to look: where it will be if it keeps moving as it does now. */
export const LOOK_AHEAD_MS = 150;

/**
 * Above this speed (px per ms) the pointer is crossing things, not heading for one of them. A sweep
 * over a list or a tab bar would otherwise ask for everything on the way.
 */
export const TOO_FAST = 1.2;

/** A pointer that has not moved for this long is taken to rest where it is. */
export const REST_MS = 80;

/** A gap between two samples longer than this means the pointer paused in between. */
export const PAUSE_MS = 120;

export type PointerSample = { x: number; y: number; time: number };

/**
 * The point the pointer is heading for, given its last two positions. Null when there is no
 * telling: it is moving too fast to be heading anywhere, or this is the first that is known of its
 * motion (it has just come in, or moved after a pause). A pointer that then stays where it is
 * counts as resting there, which the caller handles with `REST_MS`.
 *
 * `axes` is the motion that changes what is ahead: `'y'` for stacked rows (only the vertical
 * motion moves from one row to another), `'xy'` for anything else.
 */
export function aimOf(
  previous: PointerSample | null,
  current: PointerSample,
  axes: 'y' | 'xy' = 'y',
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
  return {
    x: axes === 'xy' ? current.x + velocityX * LOOK_AHEAD_MS : current.x,
    y: current.y + velocityY * LOOK_AHEAD_MS,
  };
}
