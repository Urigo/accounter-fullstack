import { useCallback, useEffect } from 'react';
import { useBlocker } from 'react-router-dom';

/**
 * Warns before unsaved edits on a screen are lost by leaving it.
 *
 * - Navigating within the app to another page (a link, the side menu, back or forward) asks
 *   `message` first, and stays on the page when declined. A change of the search params or hash on
 *   the same page is not blocked: that is the screen's own state, and it guards it itself.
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

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname && isUnsaved(),
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return;
    }
    if (window.confirm(message)) {
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker, message]);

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
