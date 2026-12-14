import { useCallback, useEffect } from 'react';
import type { BlockerFunction } from 'react-router-dom';

type Guard = { isUnsaved: () => boolean; message: string };

/** Every mounted guard. `UnsavedChangesBlocker`, mounted once at the root, asks on their behalf */
const guards = new Set<Guard>();

const GENERIC_MESSAGE = 'You have unsaved changes on this page. Discard them and leave?';

/**
 * The search param of a tabbed page (businesses, tax categories, payroll workers). An inactive
 * tab's panel unmounts and drops its form, so switching tabs counts as leaving.
 */
const TAB_PARAM = 'tab';

function unsavedGuards(): Guard[] {
  return [...guards].filter(guard => guard.isUnsaved());
}

/**
 * Whether a navigation would lose unsaved edits: one to another page or another tab, while any
 * guard holds unsaved changes. Other search-param and hash changes are the screen's own state,
 * which it guards itself.
 */
export const shouldBlockUnsavedChanges: BlockerFunction = ({ currentLocation, nextLocation }) => {
  if (
    currentLocation.pathname === nextLocation.pathname &&
    new URLSearchParams(currentLocation.search).get(TAB_PARAM) ===
      new URLSearchParams(nextLocation.search).get(TAB_PARAM)
  ) {
    return false;
  }
  return unsavedGuards().length > 0;
};

/**
 * Asks whether to discard the unsaved changes on the page: the guard's own message when one guard
 * holds them, a generic one when several do. True when there is nothing unsaved.
 */
export function confirmDiscardUnsavedChanges(): boolean {
  const unsaved = unsavedGuards();
  if (unsaved.length === 0) {
    return true;
  }
  return window.confirm(unsaved.length === 1 ? unsaved[0].message : GENERIC_MESSAGE);
}

/**
 * Warns before unsaved edits on a screen are lost by leaving it.
 *
 * - Navigating within the app to another page or another tab (a link, the side menu, a tab, back
 *   or forward) asks `message` first, and stays put when declined. Other changes of the search
 *   params or hash on the same page are not blocked: that is the screen's own state, and it guards
 *   it itself. When several guarded forms on the page hold unsaved edits, one generic question
 *   covers them all. The question is asked by `UnsavedChangesBlocker`, mounted once in the root
 *   layout, so a guarded component needs no router of its own.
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
