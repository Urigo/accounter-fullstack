import { z } from 'zod';

/**
 * The treatment summary the gateway sends with `ingestEmail`, as stored in
 * `email_ingestion_log.treatment` and served by `EmailIngestionLogEntry.treatment`.
 *
 * It says why each document source produced what it did: attachments kept or dropped by the
 * business's attachment allowlist or skipped for not being a PDF or an image, whether the gateway
 * could read the email at all, whether the body was rendered to a PDF, what each configured
 * internal link pattern returned, and what the Stripe links gave. It never carries document bytes,
 * the body or URLs taken from the body; an internal link `pattern` is the business's own config.
 *
 * The parse caps every list and string, so a misbehaving gateway cannot fill the table.
 */

const MAX_TEXT = 300;
const MAX_LIST = 20;

const count = z.number().int().min(0).max(10_000);
const text = z.string().transform(value => value.slice(0, MAX_TEXT));

export const EMAIL_TREATMENT_BODY_STATUSES = [
  'RENDERED',
  'NOT_REQUESTED',
  'EMPTY',
  'FAILED',
  'SKIPPED',
] as const;

export const EMAIL_TREATMENT_LINK_STATUSES = [
  'FETCHED',
  'NOT_FOUND',
  'INVALID_URL',
  'BLOCKED',
  'FETCH_FAILED',
  'HTTP_ERROR',
  'UNSUPPORTED_CONTENT',
  'TOO_LARGE',
  'EMPTY',
  'FAILED',
] as const;

export const EMAIL_UNREADABLE_REASONS = ['PARSE_ERROR', 'OVERSIZE_MESSAGE'] as const;

export const emailTreatmentSummarySchema = z.object({
  skipped: z.boolean().nullish(),
  unreadable: z.enum(EMAIL_UNREADABLE_REASONS).nullish(),
  attachments: z
    .object({
      kept: count,
      dropped: count,
      droppedTypes: z
        .array(text)
        .nullish()
        .transform(list => list?.slice(0, MAX_LIST) ?? null),
      skipped: count.nullish(),
      skippedTypes: z
        .array(text)
        .nullish()
        .transform(list => list?.slice(0, MAX_LIST) ?? null),
    })
    .nullish(),
  body: z.enum(EMAIL_TREATMENT_BODY_STATUSES).nullish(),
  internalLinks: z
    .array(
      z.object({
        pattern: text,
        status: z.enum(EMAIL_TREATMENT_LINK_STATUSES),
        httpStatus: z.number().int().min(0).max(999).nullish(),
        documents: count,
      }),
    )
    .nullish()
    .transform(list => list?.slice(0, MAX_LIST) ?? null),
  stripe: z
    .object({
      invoicesFound: count,
      receiptLinksFound: count,
      added: count,
      failed: z.boolean(),
    })
    .nullish(),
});

export type EmailTreatmentSummary = z.infer<typeof emailTreatmentSummarySchema>;

/**
 * Parse a treatment summary, from the wire or from the database. Returns null for a missing or
 * malformed value: the log is diagnostic, so a bad summary is dropped, never an error.
 */
export function parseEmailTreatmentSummary(value: unknown): EmailTreatmentSummary | null {
  if (value == null) {
    return null;
  }
  const parsed = emailTreatmentSummarySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Bound a header value before it is stored: trimmed, at most `max` characters, null when empty. */
export function capHeader(value: string | null | undefined, max = 500): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** How long log rows are kept. */
export const EMAIL_INGESTION_LOG_RETENTION_DAYS = 180;

/**
 * A row whose ingest has not answered after this long counts as a problem in the log's
 * "problems only" filter: the gateway reached control but never completed ingest.
 */
export const EMAIL_INGESTION_LOG_STALE_MINUTES = 15;

/** Reason code recorded when the ingest step threw instead of answering. */
export const EMAIL_INGESTION_LOG_SERVER_ERROR = 'SERVER_ERROR';
