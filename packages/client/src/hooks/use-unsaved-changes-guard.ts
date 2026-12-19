import { useCallback, useEffect } from 'react';
import type { BlockerFunction } from 'react-router-dom';
import { t } from '../i18n/index.js';

type Guard = { isUnsaved: () => boolean; message: string };

/** Every mounted guard. `UnsavedChangesBlocker`, mounted once at the root, asks on their behalf */
const guards = new Set<Guard>();

const GENERIC_MESSAGE = t('You have unsaved changes on this page. Discard them and leave?');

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

/** A question on screen, answered by `UnsavedChangesBlocker`'s dialog */
export type DiscardQuestion = { open: boolean; message: string };

let question: DiscardQuestion = { open: false, message: '' };
/** Settles the open question; null when none is open */
let answer: ((discard: boolean) => void) | null = null;
const questionListeners = new Set<() => void>();

function setQuestion(next: DiscardQuestion): void {
  question = next;
  for (const listener of questionListeners) {
    listener();
  }
}

/** Closes the open question, if any, and settles it with `discard` */
function settleQuestion(discard: boolean): void {
  const resolve = answer;
  if (!resolve) {
    return;
  }
  answer = null;
  // The message stays while the dialog fades out
  setQuestion({ ...question, open: false });
  resolve(discard);
}

/**
 * For `useSyncExternalStore`: the dialog that shows the question subscribes here. When the last
 * dialog goes away with a question open, nobody can answer it any more: it is answered "stay", so
 * its caller is not left waiting and a dialog mounted later does not show it again.
 */
export function subscribeToDiscardQuestion(listener: () => void): () => void {
  questionListeners.add(listener);
  return () => {
    questionListeners.delete(listener);
    if (questionListeners.size === 0) {
      settleQuestion(false);
    }
  };
}

export function getDiscardQuestion(): DiscardQuestion {
  return question;
}

/** The dialog's answer: true to discard the changes, false to stay */
export function answerDiscardQuestion(discard: boolean): void {
  settleQuestion(discard);
}

/**
 * Asks `message` in the app's dialog, and resolves true when the user discards the changes. With no
 * dialog mounted (a screen rendered outside the root layout), the browser's own `confirm` asks
 * instead.
 *
 * It also resolves false, without the user's answer, when the question is withdrawn: when `signal`
 * aborts, when another question replaces it, or when the dialog unmounts. A caller that must tell
 * those apart from the user's "stay" passes a `signal` and checks it before acting.
 */
export function askToDiscardChanges(message: string, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
  if (questionListeners.size === 0) {
    return Promise.resolve(window.confirm(message));
  }
  settleQuestion(false);
  return new Promise<boolean>(resolve => {
    const settle = (discard: boolean) => {
      signal?.removeEventListener('abort', withdraw);
      resolve(discard);
    };
    // Withdraws this question only, never one that has since replaced it
    function withdraw(): void {
      if (answer === settle) {
        settleQuestion(false);
      }
    }
    signal?.addEventListener('abort', withdraw, { once: true });
    answer = settle;
    setQuestion({ open: true, message });
  });
}

/**
 * Asks whether to discard the unsaved changes on the page: the guard's own message when one guard
 * holds them, a generic one when several do. True at once when there is nothing unsaved. `signal`
 * is as for `askToDiscardChanges`.
 */
export function confirmDiscardUnsavedChanges(signal?: AbortSignal): Promise<boolean> {
  const unsaved = unsavedGuards();
  if (unsaved.length === 0) {
    return Promise.resolve(true);
  }
  return askToDiscardChanges(unsaved.length === 1 ? unsaved[0].message : GENERIC_MESSAGE, signal);
}

/**
 * Warns before unsaved edits on a screen are lost by leaving it.
 *
 * - Navigating within the app to another page or another tab (a link, the side menu, a tab, back
 *   or forward) asks `message` first, and stays put when declined. Other changes of the search
 *   params or hash on the same page are not blocked: that is the screen's own state, and it guards
 *   it itself. When several guarded forms on the page hold unsaved edits, one generic question
 *   covers them all. The question is asked in the app's own dialog by `UnsavedChangesBlocker`,
 *   mounted once in the root layout, so a guarded component needs no router of its own.
 * - A reload, closing the tab or going to another site gets the browser's own prompt. Browsers
 *   draw that one themselves, with their own text, and a page cannot restyle it; `message` is not
 *   used.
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
