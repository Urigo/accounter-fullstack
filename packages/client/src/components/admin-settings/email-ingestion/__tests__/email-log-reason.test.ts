import { describe, expect, it } from 'vitest';
import { describeEmailLogEntry, isEmailLogProblem } from '../email-log-reason.js';

const NOW = new Date('2026-12-01T12:00:00.000Z').getTime();
const RECENT = new Date(NOW - 60 * 1000).toISOString();
const OLD = new Date(NOW - 60 * 60 * 1000).toISOString();

describe('describeEmailLogEntry', () => {
  it('describes an inserted email with its document count', () => {
    expect(
      describeEmailLogEntry({ receivedAt: OLD, outcome: 'INSERTED', documentCount: 2 }, NOW),
    ).toBe('Created a charge with 2 documents.');
  });

  it('explains a NO_DOCUMENTS quarantine from the treatment summary', () => {
    const text = describeEmailLogEntry(
      {
        receivedAt: OLD,
        outcome: 'QUARANTINED',
        reasonCode: 'NO_DOCUMENTS',
        documentCount: 0,
        treatment: {
          attachments: { kept: 0, dropped: 1, droppedTypes: ['image/png'] },
          body: 'NOT_REQUESTED',
          internalLinks: [
            { pattern: 'https://vendor.example/doc', status: 'NOT_FOUND', documents: 0 },
            {
              pattern: 'https://other.example/doc',
              status: 'HTTP_ERROR',
              httpStatus: 404,
              documents: 0,
            },
          ],
        },
      },
      NOW,
    );
    expect(text).toBe(
      "No documents found: 1 attachment was of a type this supplier's settings do not keep (image/png); " +
        "the supplier's settings do not keep the email body; " +
        'the document link https://vendor.example/doc: no link in the email matches it; ' +
        'the document link https://other.example/doc: the site answered with error 404.',
    );
  });

  it('names attachments that were not a PDF or an image instead of saying there were none', () => {
    const quarantined = {
      receivedAt: OLD,
      outcome: 'QUARANTINED' as const,
      reasonCode: 'NO_DOCUMENTS',
      documentCount: 0,
    };
    expect(
      describeEmailLogEntry(
        {
          ...quarantined,
          treatment: {
            attachments: { kept: 0, dropped: 0, skipped: 1, skippedTypes: ['xlsx'] },
            body: 'NOT_REQUESTED',
          },
        },
        NOW,
      ),
    ).toBe(
      'No documents found: 1 attachment was not a PDF or an image (xlsx), so Accounter does not read it; ' +
        "the supplier's settings do not keep the email body.",
    );
    expect(
      describeEmailLogEntry(
        {
          ...quarantined,
          treatment: {
            attachments: {
              kept: 0,
              dropped: 1,
              droppedTypes: ['image/png'],
              skipped: 2,
              skippedTypes: ['docx', 'xlsx'],
            },
          },
        },
        NOW,
      ),
    ).toBe(
      "No documents found: 1 attachment was of a type this supplier's settings do not keep (image/png); " +
        '2 attachments were not a PDF or an image (docx, xlsx), so Accounter does not read them.',
    );
  });

  it('says when the email itself could not be read', () => {
    const unreadable = (reason: 'PARSE_ERROR' | 'OVERSIZE_MESSAGE') =>
      describeEmailLogEntry(
        {
          receivedAt: OLD,
          outcome: 'QUARANTINED',
          reasonCode: 'NO_DOCUMENTS',
          documentCount: 0,
          treatment: { unreadable: reason, attachments: { kept: 0, dropped: 0 }, body: 'EMPTY' },
        },
        NOW,
      );
    expect(unreadable('OVERSIZE_MESSAGE')).toMatch(/^This email is too large to process/);
    expect(unreadable('PARSE_ERROR')).toMatch(/^This email could not be read: it is malformed/);
  });

  it('falls back to a generic sentence without a treatment summary', () => {
    expect(
      describeEmailLogEntry(
        { receivedAt: OLD, outcome: 'QUARANTINED', reasonCode: 'NO_DOCUMENTS', documentCount: 0 },
        NOW,
      ),
    ).toBe('No documents found in this email.');
  });

  it('explains a self-issued copy, a duplicate and a server error', () => {
    expect(
      describeEmailLogEntry({ receivedAt: OLD, outcome: 'IGNORED', reasonCode: 'SELF_ISSUED' }, NOW),
    ).toMatch(/issued itself/);
    expect(describeEmailLogEntry({ receivedAt: OLD, outcome: 'DUPLICATE' }, NOW)).toMatch(
      /Already received/,
    );
    expect(describeEmailLogEntry({ receivedAt: OLD, reasonCode: 'SERVER_ERROR' }, NOW)).toMatch(
      /failed while saving/,
    );
  });

  it('tells a recent unanswered email from a stuck one', () => {
    expect(describeEmailLogEntry({ receivedAt: RECENT }, NOW)).toBe('Received, still processing.');
    expect(describeEmailLogEntry({ receivedAt: OLD }, NOW)).toMatch(/never finished/);
  });
});

describe('isEmailLogProblem', () => {
  it('matches the server filter', () => {
    expect(isEmailLogProblem({ receivedAt: OLD, outcome: 'QUARANTINED' }, NOW)).toBe(true);
    expect(isEmailLogProblem({ receivedAt: OLD, outcome: 'REJECTED' }, NOW)).toBe(true);
    expect(
      isEmailLogProblem({ receivedAt: OLD, outcome: 'INSERTED', documentCount: 0 }, NOW),
    ).toBe(true);
    expect(
      isEmailLogProblem({ receivedAt: OLD, outcome: 'IGNORED', documentCount: 0 }, NOW),
    ).toBe(false);
    expect(
      isEmailLogProblem({ receivedAt: OLD, outcome: 'INSERTED', documentCount: 1 }, NOW),
    ).toBe(false);
    expect(isEmailLogProblem({ receivedAt: RECENT }, NOW)).toBe(false);
    expect(isEmailLogProblem({ receivedAt: OLD }, NOW)).toBe(true);
  });
});
