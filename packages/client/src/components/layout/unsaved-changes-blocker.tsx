import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import { useBlocker } from 'react-router-dom';
import {
  answerDiscardQuestion,
  confirmDiscardUnsavedChanges,
  getDiscardQuestion,
  shouldBlockUnsavedChanges,
  subscribeToDiscardQuestion,
} from '../../hooks/use-unsaved-changes-guard.js';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog.js';
import { buttonVariants } from '../ui/button.js';

/**
 * Asks before an in-app navigation drops the edits of any `useUnsavedChangesGuard` on the page, in
 * the app's own dialog. The same dialog answers `confirmDiscardUnsavedChanges` and
 * `askToDiscardChanges` for a screen's own questions (a year switch, say).
 *
 * Mount it once, in the root layout: a router consults only its most recently registered blocker,
 * so one blocker per guarded form would leave all but one of them unprotected.
 */
export function UnsavedChangesBlocker(): ReactElement {
  const blocker = useBlocker(shouldBlockUnsavedChanges);
  const question = useSyncExternalStore(subscribeToDiscardQuestion, getDiscardQuestion);

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return;
    }
    // The blocked state's `proceed` and `reset` belong to this navigation, and stay valid until one
    // of them is called
    void confirmDiscardUnsavedChanges().then(discard => {
      if (discard) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    });
  }, [blocker]);

  return (
    <AlertDialog
      open={question.open}
      onOpenChange={open => {
        // Escape or a click outside: stay
        if (!open) {
          answerDiscardQuestion(false);
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
          <AlertDialogDescription>{question.message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => answerDiscardQuestion(false)}>
            Keep editing
          </AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: 'destructive' })}
            onClick={() => answerDiscardQuestion(true)}
          >
            Discard changes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
