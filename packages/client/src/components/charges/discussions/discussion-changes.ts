import { useEffect, useRef } from 'react';

/**
 * Tells the screens that carry a figure derived from discussions (the header's open-issues count,
 * the Discussions page's) that a discussion changed, so they read it again. A module-level
 * subscription list rather than a provider: the places that change discussions (the charge's
 * section, the item dialog, the Discussions page) sit under different roots, and the header must
 * hear all of them.
 */
const listeners = new Set<() => void>();

/** Call after a discussion was started, answered, resolved, reopened, re-kinded, edited or removed. */
export function notifyDiscussionsChanged(): void {
  for (const listener of listeners) {
    listener();
  }
}

/** Calls `listener` whenever a discussion changed. Returns the function that stops it. */
export function onDiscussionsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Calls `onChange` whenever a discussion changed anywhere in the app, while mounted. */
export function useOnDiscussionsChanged(onChange: () => void): void {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => onDiscussionsChanged(() => latest.current()), []);
}
