/**
 * Plain-words explanations for the business's email log, built from what the server stored for
 * each email: the outcome and reason code of the ingest step, and the gateway's treatment summary.
 * Kept free of React and generated types so it is easy to test.
 */

export type EmailLogOutcome = 'INSERTED' | 'DUPLICATE' | 'QUARANTINED' | 'REJECTED' | 'IGNORED';

export type EmailLogLinkStatus =
  | 'FETCHED'
  | 'NOT_FOUND'
  | 'INVALID_URL'
  | 'BLOCKED'
  | 'FETCH_FAILED'
  | 'HTTP_ERROR'
  | 'UNSUPPORTED_CONTENT'
  | 'TOO_LARGE'
  | 'EMPTY'
  | 'FAILED';

export type EmailLogBodyStatus = 'RENDERED' | 'NOT_REQUESTED' | 'EMPTY' | 'FAILED' | 'SKIPPED';

export type EmailLogUnreadableReason = 'PARSE_ERROR' | 'OVERSIZE_MESSAGE';

export interface EmailLogEntryForReason {
  /** ISO-8601 string on the wire; the generated scalar type says Date. */
  receivedAt: string | Date;
  outcome?: EmailLogOutcome | null;
  reasonCode?: string | null;
  documentCount?: number | null;
  treatment?: {
    skipped?: boolean | null;
    unreadable?: EmailLogUnreadableReason | null;
    attachments?: {
      kept: number;
      dropped: number;
      droppedTypes?: readonly string[] | null;
      skipped?: number | null;
      skippedTypes?: readonly string[] | null;
    } | null;
    body?: EmailLogBodyStatus | null;
    internalLinks?: ReadonlyArray<{
      pattern: string;
      status: EmailLogLinkStatus;
      httpStatus?: number | null;
      documents: number;
    }> | null;
    stripe?: { invoicesFound: number; added: number; failed: boolean } | null;
  } | null;
}

const UNREADABLE_WORDS: Record<EmailLogUnreadableReason, string> = {
  PARSE_ERROR:
    'This email could not be read: it is malformed. Ask the sender for a new copy, or forward the documents in a new email.',
  OVERSIZE_MESSAGE:
    'This email is too large to process: over 25 MB, more than 10 PDF or image attachments, or attachments over 20 MB in all. Forward the documents in smaller emails.',
};

/** An email with no answer from ingest after this long is reported as stuck, not in progress. */
export const EMAIL_LOG_STALE_MS = 15 * 60 * 1000;

const LINK_STATUS_WORDS: Record<EmailLogLinkStatus, string> = {
  FETCHED: 'fetched',
  NOT_FOUND: 'no link in the email matches it',
  INVALID_URL: 'it is not a valid web address',
  BLOCKED: 'the link points at a private address and was not opened',
  FETCH_FAILED: 'the site did not answer',
  HTTP_ERROR: 'the site answered with an error',
  UNSUPPORTED_CONTENT: 'the link leads to something that is neither a PDF nor a web page',
  TOO_LARGE: 'the file is too large',
  EMPTY: 'the link returned nothing usable',
  FAILED: 'fetching it failed',
};

function describeLink(
  link: NonNullable<NonNullable<EmailLogEntryForReason['treatment']>['internalLinks']>[number],
): string {
  const words =
    link.status === 'HTTP_ERROR' && link.httpStatus
      ? `the site answered with error ${link.httpStatus}`
      : LINK_STATUS_WORDS[link.status];
  return `the document link ${link.pattern}: ${words}`;
}

/** What the treatment step tried and why it found nothing, as short clauses. */
function explainNoDocuments(treatment: EmailLogEntryForReason['treatment']): string[] {
  if (!treatment) {
    return [];
  }
  const parts: string[] = [];
  const { attachments } = treatment;
  if (attachments && attachments.kept === 0) {
    const skipped = attachments.skipped ?? 0;
    if (attachments.dropped > 0) {
      parts.push(
        `${attachments.dropped} attachment${attachments.dropped === 1 ? ' was' : 's were'} of a type this supplier's settings do not keep${
          attachments.droppedTypes?.length ? ` (${attachments.droppedTypes.join(', ')})` : ''
        }`,
      );
    }
    if (skipped > 0) {
      parts.push(
        `${skipped} attachment${skipped === 1 ? ' was' : 's were'} not a PDF or an image${
          attachments.skippedTypes?.length ? ` (${attachments.skippedTypes.join(', ')})` : ''
        }, so Accounter does not read ${skipped === 1 ? 'it' : 'them'}`,
      );
    }
    if (attachments.dropped === 0 && skipped === 0) {
      parts.push('there were no attachments');
    }
  }
  switch (treatment.body) {
    case 'NOT_REQUESTED':
      parts.push("the supplier's settings do not keep the email body");
      break;
    case 'EMPTY':
      parts.push('the email body was empty');
      break;
    case 'FAILED':
      parts.push('the email body could not be turned into a PDF');
      break;
    default:
      break;
  }
  for (const link of treatment.internalLinks ?? []) {
    if (link.documents === 0) {
      parts.push(describeLink(link));
    }
  }
  if (treatment.stripe?.failed) {
    parts.push('the Stripe invoice could not be downloaded');
  }
  return parts;
}

/** One sentence on what happened to the email, for the log's "What happened" column. */
export function describeEmailLogEntry(entry: EmailLogEntryForReason, now = Date.now()): string {
  if (entry.reasonCode === 'SERVER_ERROR') {
    return 'Accounter failed while saving this email. Forward it again, or contact support.';
  }

  switch (entry.outcome) {
    case 'INSERTED': {
      const count = entry.documentCount ?? 0;
      return count > 0
        ? `Created a charge with ${count} document${count === 1 ? '' : 's'}.`
        : 'Created a charge.';
    }
    case 'DUPLICATE':
      return 'Already received: this email was processed before, so nothing new was added.';
    case 'IGNORED':
      return entry.reasonCode === 'SELF_ISSUED'
        ? 'A copy of a document your business issued itself, which is already in Accounter.'
        : 'Skipped on purpose.';
    case 'REJECTED':
      return entry.reasonCode === 'GRANT_INVALID' || entry.reasonCode === 'TENANT_MISMATCH'
        ? 'Rejected: the email took too long to process or was processed twice. Forward it again.'
        : `Rejected (${entry.reasonCode ?? 'unknown reason'}).`;
    case 'QUARANTINED': {
      if (entry.reasonCode === 'UPLOAD_FAILED') {
        return 'The documents could not be stored. Forward the email again.';
      }
      if (entry.reasonCode === 'NO_DOCUMENTS') {
        const unreadable = entry.treatment?.unreadable;
        if (unreadable) {
          return UNREADABLE_WORDS[unreadable];
        }
        const why = explainNoDocuments(entry.treatment);
        return why.length > 0
          ? `No documents found: ${why.join('; ')}.`
          : 'No documents found in this email.';
      }
      return `Not processed (${entry.reasonCode ?? 'unknown reason'}).`;
    }
    default: {
      const age = now - new Date(entry.receivedAt).getTime();
      return age > EMAIL_LOG_STALE_MS
        ? 'Received, but processing never finished. Forward the email again.'
        : 'Received, still processing.';
    }
  }
}

/** Whether the entry needs the owner's attention; mirrors the server's "problems only" filter. */
export function isEmailLogProblem(entry: EmailLogEntryForReason, now = Date.now()): boolean {
  if (entry.reasonCode === 'SERVER_ERROR') return true;
  if (entry.outcome === 'QUARANTINED' || entry.outcome === 'REJECTED') return true;
  if (entry.documentCount === 0 && entry.outcome !== 'IGNORED') return true;
  if (!entry.outcome) {
    return now - new Date(entry.receivedAt).getTime() > EMAIL_LOG_STALE_MS;
  }
  return false;
}
