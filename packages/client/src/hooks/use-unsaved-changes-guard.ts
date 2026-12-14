import { useCallback, useEffect } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';

type Guard = { isUnsaved: () => boolean; message: string };

/**
 * Every mounted guard. A router consults only its most recently registered blocker, so a page
 * with several guarded forms (a business's tabs, say) would protect only one of them. Instead each
 * guard's blocker answers for all of them: whichever one the router asks covers the whole page.
 */
const guards = new Set<Guard>();

const GENERIC_MESSAGE = 'You have unsaved changes on this page. Discard them and leave?';

function unsavedGuards(): Guard[] {
  return [...guards].filter(guard => guard.isUnsaved());
}

/** Only leaving the page is blocked: search-param and hash changes are the screen's own state */
const shouldBlock: BlockerFunction = ({ currentLocation, nextLocation }) =>
  currentLocation.pathname !== nextLocation.pathname && unsavedGuards().length > 0;

/**
 * Warns before unsaved edits on a screen are lost by leaving it.
 *
 * - Navigating within the app to another page (a link, the side menu, back or forward) asks
 *   `message` first, and stays on the page when declined. A change of the search params or hash on
 *   the same page is not blocked: that is the screen's own state, and it guards it itself. When
 *   several guarded forms on the page hold unsaved edits, one generic question covers them all.
 * - A reload, closing the tab or going to another site gets the browser's own prompt. Browsers
 *   show their own text there; `message` is not used.
 *
 * `hasUnsavedChanges` may be a function, read at the moment of leaving, for a screen that tracks
 * its edits outside React state. Keep it stable (`useCallback`).
 */
export function useUnsavedChangesGuard(
  hasUnsavedChanges: boolean | (() => boolean),
  message: string,
): void {
  const isUnsaved = useCallback(
    () => (typeof hasUnsavedChanges === 'function' ? hasUnsavedChanges() : hasUnsavedChanges),
    [hasUnsavedChanges],
  );

  useEffect(() => {
    const guard: Guard = { isUnsaved, message };
    guards.add(guard);
    return () => {
      guards.delete(guard);
    };
  }, [isUnsaved, message]);

  const blocker = useBlocker(shouldBlock);
  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return;
    }
    const unsaved = unsavedGuards();
    const question = unsaved.length === 1 ? unsaved[0].message : GENERIC_MESSAGE;
    if (unsaved.length === 0 || window.confirm(question)) {
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (isUnsaved()) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isUnsaved]);
}
