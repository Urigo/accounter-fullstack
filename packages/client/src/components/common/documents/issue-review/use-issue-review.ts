import { useRef, useState } from 'react';
import {
  useDocumentIssueChecks,
  type DocumentIssueCheck,
} from '../../../../hooks/use-document-issue-checks.js';
import { useHeldFor } from '../../../../hooks/use-held-for.js';
import type { PreviewDocumentInput } from '../../forms/issue-document/types/document.js';

/**
 * How long what was checked is on the screen before it can be sent. Longer than a double click: the
 * second click on whatever opened the review must not be the one that sends.
 */
export const REVIEW_MS = 1000;

export type ReviewedDocument = {
  key: number;
  document: PreviewDocumentInput;
  /** Undefined until the answer is in. */
  check: DocumentIssueCheck | undefined;
};

export type IssueReview = {
  /** What is not sent, and why. */
  leftOut: ReviewedDocument[];
  /** The others: what is sent, once it was checked. */
  toIssue: ReviewedDocument[];
  isChecking: boolean;
  /** Why the documents could not be checked. None can be sent then. */
  checkFailure: string | undefined;
  recheck: () => Promise<void>;
  warningCount: number;
  /** Whether the person ticked that they looked at the warnings there are now. */
  isLookedAt: boolean;
  setLookedAt: (isLookedAt: boolean) => void;
  /** Whether the documents to issue can be sent now. */
  canSend: boolean;
  /**
   * Runs `send` with the documents to issue, if they can be sent now. However often it is called,
   * they are sent once: `send` resolves to whether another try is allowed after it.
   */
  sendOnce: (
    send: (documents: PreviewDocumentInput[]) => Promise<{ mayRetry: boolean }>,
  ) => Promise<void>;
};

/**
 * The step between a draft and the client: what the server says about each document, and whether a
 * person can send them now. The server checks each of them once more when it issues it.
 */
export function useIssueReview(
  documents: readonly PreviewDocumentInput[],
  { sendEmail }: { sendEmail: boolean },
): IssueReview {
  const { checks, failure, recheck } = useDocumentIssueChecks(documents, { sendEmail });
  const rows = documents.map((document, key): ReviewedDocument => ({
    key,
    document,
    check: checks?.[key],
  }));
  const leftOut = rows.filter(({ check }) => !!check && check.problems.length > 0);
  const toIssue = rows.filter(row => !leftOut.includes(row));

  const warnings = toIssue.flatMap(({ key, check }) =>
    (check?.warnings ?? []).map(warning => `${key}: ${warning}`),
  );
  // The warnings that were looked at, and not whether any were: another check can bring others.
  const [seen, setSeen] = useState('');
  const shown = warnings.join('\n');
  const isLookedAt = warnings.length > 0 && seen === shown;

  const isChecked = !!checks && toIssue.every(({ check }) => !!check);
  const isReadable = useHeldFor(isChecked, REVIEW_MS);
  const canSend = isReadable && toIssue.length > 0 && (warnings.length === 0 || isLookedAt);

  // A ref, as two clicks can come before the screen is drawn again.
  const isSent = useRef(false);
  const sendOnce: IssueReview['sendOnce'] = async send => {
    if (isSent.current || !canSend) {
      return;
    }
    isSent.current = true;
    const { mayRetry } = await send(toIssue.map(({ document }) => document));
    isSent.current = !mayRetry;
  };

  return {
    leftOut,
    toIssue,
    isChecking: !checks && !failure,
    checkFailure: failure,
    recheck,
    warningCount: warnings.length,
    isLookedAt,
    setLookedAt: value => setSeen(value ? shown : ''),
    canSend,
    sendOnce,
  };
}
