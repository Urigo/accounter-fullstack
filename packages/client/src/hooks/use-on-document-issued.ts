import { createChangeSignal } from '../lib/change-signal.js';

/**
 * For the screens that count charges or contracts by their documents (the header's tasks, the
 * Receipts to Issue and Issue Monthly Documents pages): they read again once one was issued.
 */
export const { notify: notifyDocumentIssued, useOnChange: useOnDocumentIssued } =
  createChangeSignal();
