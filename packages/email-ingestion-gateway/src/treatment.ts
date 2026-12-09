import { renderHtmlToPdf } from './html-to-pdf.js';
import { fetchInternalLinkDocuments } from './link-fetcher.js';
import { log } from './logger.js';
import type { ExtractedDocument } from './mime-extractor.js';
import type { BusinessEmailConfig, EmailClassificationKind } from './server-client.js';
import { fetchStripeDocuments, type StripeDocumentsResult } from './stripe-links.js';

export interface TreatmentInput {
  /** Recognized business config from control; null when no business matched. */
  config: BusinessEmailConfig | null;
  /** Decoded email body (HTML preferred), from MIME extraction. */
  body: string;
  /** Raw attachment documents extracted from the MIME message. */
  attachments: ExtractedDocument[];
  /** How the server classified the email; decides whether extra work is worth doing. */
  classification?: EmailClassificationKind;
  correlationId?: string;
}

/** Injectable I/O so the assembly logic is testable without Chromium / network. */
export interface TreatmentDeps {
  renderHtmlToPdf: (html: string) => Promise<ExtractedDocument>;
  fetchInternalLinkDocuments: (body: string, pattern: string) => Promise<ExtractedDocument[]>;
  fetchStripeDocuments: (
    body: string,
    have: { hasInvoice: boolean; hasReceipt: boolean },
  ) => Promise<StripeDocumentsResult>;
}

const defaultDeps: TreatmentDeps = {
  renderHtmlToPdf,
  fetchInternalLinkDocuments,
  fetchStripeDocuments: (body, have) => fetchStripeDocuments(body, have),
};

/** A Stripe receipt email names its attachments `Invoice-<number>.pdf` and `Receipt-<number>.pdf`. */
function stripeFilesAttached(attachments: ExtractedDocument[]): {
  hasInvoice: boolean;
  hasReceipt: boolean;
} {
  const names = attachments
    .filter(doc => doc.mimeType.toLowerCase() === 'application/pdf')
    .map(doc => (doc.filename ?? '').toLowerCase());
  return {
    hasInvoice: names.some(name => name.startsWith('invoice')),
    hasReceipt: names.some(name => name.startsWith('receipt')),
  };
}

/** Map a document's MIME type to the EmailAttachmentType label used in config. */
function attachmentType(mimeType: string): string | null {
  switch (mimeType.toLowerCase()) {
    case 'application/pdf':
      return 'PDF';
    case 'image/png':
      return 'PNG';
    case 'image/jpeg':
    case 'image/jpg':
      return 'JPEG';
    default:
      return null;
  }
}

/**
 * Build the final document set from the recognized business config plus the
 * email body and raw attachments — the gateway treatment step (ported from the
 * legacy gmail-listener `handleMessage`):
 *
 *  0. produce nothing at all for a `SELF_ISSUED` email — it will not be inserted;
 *  1. keep attachments allowed by `config.attachments` (all, when unset);
 *  2. render the body to a PDF when no business is recognized **or**
 *     `config.emailBody === true`;
 *  3. fetch documents from each configured `config.internalEmailLinks` pattern
 *     found in the body;
 *  4. download the invoice and receipt of any Stripe-hosted invoice the body
 *     links to (see `stripe-links.ts`), skipping a kind the email already attaches.
 *
 * Emptiness is decided by the caller from the returned set (with the server
 * ingest as the final NO_DOCUMENTS backstop).
 */
export async function applyTreatment(
  input: TreatmentInput,
  deps: TreatmentDeps = defaultDeps,
): Promise<ExtractedDocument[]> {
  const { config, body, attachments, classification, correlationId } = input;
  const out: ExtractedDocument[] = [];

  // A self-issued email is never inserted, so every step below would be thrown away.
  // Returning early skips a Chromium render per message and, more importantly, stops
  // the gateway fetching whatever sits behind the links in it.
  if (classification === 'SELF_ISSUED') {
    return out;
  }

  // 1. Attachment filter — keep all when the business sets no allowlist.
  // Normalize to upper-case so the comparison stays robust even though the
  // EmailAttachmentType enum (PDF/PNG/JPEG) is already upper-case on the wire.
  const allowed = config?.attachments ? config.attachments.map(a => a.toUpperCase()) : null;
  for (const doc of attachments) {
    if (allowed && !allowed.includes(attachmentType(doc.mimeType) ?? '')) {
      continue;
    }
    out.push(doc);
  }

  // 2. Body → PDF when there is no recognized business, or it opts in.
  if ((!config?.businessId || config.emailBody === true) && body.trim().length > 0) {
    try {
      out.push(await deps.renderHtmlToPdf(body));
    } catch (err) {
      log('warn', 'treatment: body→PDF render failed', { error: String(err) }, correlationId);
    }
  }

  // 3. Documents behind configured internal links in the body.
  for (const link of config?.internalEmailLinks ?? []) {
    try {
      out.push(...(await deps.fetchInternalLinkDocuments(body, link)));
    } catch (err) {
      log(
        'warn',
        'treatment: internal-link fetch failed',
        { link, error: String(err) },
        correlationId,
      );
    }
  }

  // 4. Stripe-hosted invoice: its invoice and receipt PDFs, when not already attached.
  const have = stripeFilesAttached(attachments);
  if (!have.hasInvoice || !have.hasReceipt) {
    try {
      const stripe = await deps.fetchStripeDocuments(body, have);
      const seen = new Set(out.map(doc => doc.sha256));
      const added = stripe.documents.filter(doc => !seen.has(doc.sha256));
      out.push(...added);
      if (stripe.invoicesFound > 0 || stripe.receiptLinksFound > 0) {
        log(
          'info',
          'treatment: stripe documents fetched',
          {
            invoicesFound: stripe.invoicesFound,
            receiptLinksFound: stripe.receiptLinksFound,
            added: added.length,
          },
          correlationId,
        );
      }
    } catch (err) {
      log('warn', 'treatment: stripe fetch failed', { error: String(err) }, correlationId);
    }
  }

  return out;
}
