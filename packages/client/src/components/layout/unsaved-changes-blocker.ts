import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import {
  confirmDiscardUnsavedChanges,
  shouldBlockUnsavedChanges,
} from '../../hooks/use-unsaved-changes-guard.js';

/**
 * Asks before an in-app navigation drops the edits of any `useUnsavedChangesGuard` on the page.
 *
 * Mount it once, in the root layout: a router consults only its most recently registered blocker,
 * so one blocker per guarded form would leave all but one of them unprotected.
 */
export function UnsavedChangesBlocker(): null {
  const blocker = useBlocker(shouldBlockUnsavedChanges);
  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return;
    }
    if (confirmDiscardUnsavedChanges()) {
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker]);
  return null;
}
