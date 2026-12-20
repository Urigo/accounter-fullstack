import { useEffect, useRef } from 'react';

/**
 * Tells the screens that count charges by their documents (the header's receipts-to-issue badge,
 * the Receipts to Issue page) that a document was issued, so they read again. A module-level
 * subscription list, like the one for discussions: documents are issued from dialogs under
 * different roots, and the header must hear all of them.
 */
const listeners = new Set<() => void>();

/** Call after a document was issued. */
export function notifyDocumentIssued(): void {
  for (const listener of listeners) {
    listener();
  }
}

/** Calls `onIssued` whenever a document was issued anywhere in the app, while mounted. */
export function useOnDocumentIssued(onIssued: () => void): void {
  const latest = useRef(onIssued);
  useEffect(() => {
    latest.current = onIssued;
  });
  useEffect(() => {
    const listener = () => latest.current();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}
