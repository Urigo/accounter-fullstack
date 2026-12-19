import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import { useBlocker } from 'react-router-dom';
import {
  answerDiscardQuestion,
  confirmDiscardUnsavedChanges,
  getDiscardQuestion,
  shouldBlockUnsavedChanges,
  subscribeToDiscardQuestion,
} from '../../hooks/use-unsaved-changes-guard.js';
import { t } from '../../i18n/index.js';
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
    // A second navigation can arrive while the dialog is open (the browser's back and forward
    // buttons get past it), and it replaces this blocked state with its own. This navigation's
    // question is then withdrawn and its `proceed` and `reset` must not run: `reset` would clear
    // the newer blocked state too, and that navigation's `proceed` would then throw.
    const controller = new AbortController();
    void confirmDiscardUnsavedChanges(controller.signal).then(discard => {
      if (controller.signal.aborted) {
        return;
      }
      if (discard) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    });
    return () => controller.abort();
  }, [blocker]);

  return (
    <AlertDialog
      open={question.open}
      onOpenChange={open => {
        // Escape: stay (an alert dialog does not close on a click outside)
        if (!open) {
          answerDiscardQuestion(false);
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Discard unsaved changes?')}</AlertDialogTitle>
          <AlertDialogDescription>{question.message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => answerDiscardQuestion(false)}>
            {t('Keep editing')}
          </AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: 'destructive' })}
            onClick={() => answerDiscardQuestion(true)}
          >
            {t('Discard changes')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
