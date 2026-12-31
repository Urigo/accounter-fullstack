import { createHash } from 'node:crypto';
import { isBlockedHost, readCappedBody, resolvesToBlockedAddress } from './link-fetcher.js';
import type { ExtractedDocument } from './mime-extractor.js';

/**
 * Stripe-billed vendors (Pulumi, Anthropic, Render, Vercel, …) send a receipt email whose links
 * lead to the Stripe-hosted invoice. Some attach both PDFs, some attach only the invoice, and some
 * attach nothing, so a forwarded receipt often reaches Accounter without its receipt. Every one
 * of those links carries the hosted invoice's account and token, and from those two values Stripe
 * hands out both files:
 *
 *   https://invoicedata.stripe.com/invoice_pdf_file_url/<acct>/<token>      → { file_url } → invoice PDF
 *   https://invoicedata.stripe.com/invoice_receipt_file_url/<acct>/<token>  → { file_url } → receipt PDF
 *
 * This module finds those tokens in an email body, including inside click-tracking wrappers
 * (Mandrill), and downloads the PDFs. Unlike the per-business internal-link fetch, it needs no
 * configuration: the hosts it talks to are a fixed Stripe allowlist, checked on every redirect hop.
 */

const MAX_FETCH_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 4;
/** One receipt email rarely links more than one invoice; cap the work an email can cause. */
const MAX_INVOICES_PER_EMAIL = 3;

const INVOICE_DATA_HOST = 'https://invoicedata.stripe.com';

export interface StripeInvoiceRef {
  account: string;
  token: string;
}

export interface StripeLinks {
  invoices: StripeInvoiceRef[];
  /** Direct receipt links, for emails with a receipt but no hosted invoice (one-off charges). */
  receiptUrls: string[];
}

const ACCOUNT_RE = /^acct_[A-Za-z0-9]+$/;
const TOKEN_RE = /^(?:live|test)_[A-Za-z0-9_-]+$/;

/** True for a host the Stripe download chain may visit. */
export function isAllowedStripeHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'stripe.com' ||
    host.endsWith('.stripe.com') ||
    /^stripe-upload-api\.s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(host)
  );
}

/** The hosted invoice behind a Stripe URL, or null when the URL is not one. */
export function parseStripeInvoiceUrl(url: URL): StripeInvoiceRef | null {
  const host = url.hostname.toLowerCase();
  // Every non-empty segment is used below, not only the first.
  // oxlint-disable-next-line unicorn/prefer-array-find
  const parts = url.pathname.split('/').filter(Boolean);
  let account: string | undefined;
  let token: string | undefined;
  if (host === 'pay.stripe.com' && parts[0] === 'invoice') {
    // https://pay.stripe.com/invoice/<acct>/<token>[/pdf]
    [, account, token] = parts;
  } else if (host === 'invoice.stripe.com' && parts[0] === 'i') {
    // https://invoice.stripe.com/i/<acct>/<token>
    [, account, token] = parts;
  }
  if (!account || !token || !ACCOUNT_RE.test(account) || !TOKEN_RE.test(token)) {
    return null;
  }
  return { account, token };
}

/** A direct Stripe receipt PDF link (`/receipts/...`), or null. */
function parseStripeReceiptUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (
    (host === 'pay.stripe.com' || host === 'dashboard.stripe.com') &&
    url.pathname.startsWith('/receipts/')
  ) {
    return url.toString();
  }
  return null;
}

/**
 * The URL a click-tracking link stands for. Mandrill (`mandrillapp.com/track/click/...?p=`) packs
 * it in base64url JSON whose `p` field is itself a JSON string holding `url`. Other trackers that
 * put the target in a plain query parameter are handled by the caller scanning parameter values.
 */
function unwrapMandrill(url: URL): string | null {
  if (!url.hostname.toLowerCase().endsWith('mandrillapp.com')) {
    return null;
  }
  const p = url.searchParams.get('p');
  if (!p) {
    return null;
  }
  try {
    const outer = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { p?: unknown };
    if (typeof outer.p !== 'string') {
      return null;
    }
    const inner = JSON.parse(outer.p) as { url?: unknown };
    return typeof inner.url === 'string' ? inner.url : null;
  } catch {
    return null;
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&#x2F;/gi, '/')
    .replace(/&#47;/g, '/');
}

/** Every http(s) URL in the body: `href` values plus bare URLs in text. */
function candidateUrls(body: string): string[] {
  const found = new Set<string>();
  for (const match of body.matchAll(/href=(?:"([^"]*)"|'([^']*)'|([^"'\s>]+))/gi)) {
    const value = match[1] ?? match[2] ?? match[3];
    if (value) {
      found.add(decodeEntities(value));
    }
  }
  for (const match of body.matchAll(/https?:\/\/[^\s"'<>()]+/gi)) {
    found.add(decodeEntities(match[0]));
  }
  return [...found];
}

/** Find Stripe hosted invoices (and bare receipt links) an email body links to. */
export function findStripeLinks(body: string): StripeLinks {
  const invoices = new Map<string, StripeInvoiceRef>();
  const receiptUrls = new Set<string>();

  const visit = (raw: string, depth: number): void => {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return;
    }
    const invoice = parseStripeInvoiceUrl(url);
    if (invoice) {
      invoices.set(`${invoice.account}/${invoice.token}`, invoice);
      return;
    }
    const receipt = parseStripeReceiptUrl(url);
    if (receipt) {
      receiptUrls.add(receipt);
      return;
    }
    if (depth >= 2) {
      return;
    }
    const unwrapped = unwrapMandrill(url);
    if (unwrapped) {
      visit(unwrapped, depth + 1);
      return;
    }
    // Generic trackers: the target sits URL-encoded in a query parameter.
    for (const value of url.searchParams.values()) {
      if (/^https?:\/\//i.test(value)) {
        visit(value, depth + 1);
      }
    }
  };

  for (const raw of candidateUrls(body)) {
    visit(raw, 0);
  }
  return { invoices: [...invoices.values()], receiptUrls: [...receiptUrls] };
}

export type FetchLike = (input: URL, init: RequestInit) => Promise<Response>;

export interface StripeFetchDeps {
  fetch: FetchLike;
  /** Resolved-address SSRF check; injectable so tests need no DNS. */
  resolvesToBlockedAddress: (hostname: string) => Promise<boolean>;
}

const defaultDeps: StripeFetchDeps = {
  fetch: (input, init) => fetch(input, init),
  resolvesToBlockedAddress,
};

/**
 * GET a URL, following redirects by hand so every hop is checked against the Stripe host
 * allowlist and the private-address guards. Returns null on any refusal or failure.
 */
async function guardedGet(start: string, deps: StripeFetchDeps): Promise<Response | null> {
  let current: URL;
  try {
    current = new URL(start);
  } catch {
    return null;
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (
      current.protocol !== 'https:' ||
      !isAllowedStripeHost(current.hostname) ||
      isBlockedHost(current.hostname) ||
      (await deps.resolvesToBlockedAddress(current.hostname))
    ) {
      return null;
    }
    let response: Response;
    try {
      response = await deps.fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      return null;
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return null;
      }
      try {
        current = new URL(location, current);
      } catch {
        return null;
      }
      continue;
    }
    return response.ok ? response : null;
  }
  return null;
}

async function downloadPdf(
  url: string,
  filename: string,
  deps: StripeFetchDeps,
): Promise<ExtractedDocument | null> {
  const response = await guardedGet(url, deps);
  if (!response) {
    return null;
  }
  const declaredLength = Number(response.headers.get('content-length') ?? '0');
  if (declaredLength > MAX_FETCH_BYTES) {
    return null;
  }
  const buf = await readCappedBody(response, MAX_FETCH_BYTES);
  // S3 sometimes labels the file application/octet-stream, so trust the magic bytes instead.
  if (!buf || buf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return null;
  }
  return {
    filename,
    mimeType: 'application/pdf',
    content: buf,
    size: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
  };
}

/** Ask Stripe where one of a hosted invoice's files is: `{ file_url }`. */
async function fileUrl(
  kind: 'invoice_pdf_file_url' | 'invoice_receipt_file_url',
  ref: StripeInvoiceRef,
  deps: StripeFetchDeps,
): Promise<string | null> {
  const response = await guardedGet(
    `${INVOICE_DATA_HOST}/${kind}/${ref.account}/${ref.token}`,
    deps,
  );
  if (!response) {
    return null;
  }
  const buf = await readCappedBody(response, 64 * 1024);
  if (!buf) {
    return null;
  }
  try {
    const parsed = JSON.parse(buf.toString('utf8')) as { file_url?: unknown };
    return typeof parsed.file_url === 'string' ? parsed.file_url : null;
  } catch {
    // An expired token answers with plain text ("This URL has expired.").
    return null;
  }
}

export interface StripeDocumentsResult {
  documents: ExtractedDocument[];
  /** What was found and what came back, for the treatment log line. */
  invoicesFound: number;
  receiptLinksFound: number;
}

/**
 * Download the invoice and receipt PDFs of every Stripe hosted invoice the body links to.
 * `have` lists what the email already carries, so a file it attached is not added twice.
 */
export async function fetchStripeDocuments(
  body: string,
  have: { hasInvoice: boolean; hasReceipt: boolean },
  deps: StripeFetchDeps = defaultDeps,
): Promise<StripeDocumentsResult> {
  const links = findStripeLinks(body);
  const documents: ExtractedDocument[] = [];

  for (const ref of links.invoices.slice(0, MAX_INVOICES_PER_EMAIL)) {
    if (!have.hasInvoice) {
      const url = await fileUrl('invoice_pdf_file_url', ref, deps);
      const doc = url ? await downloadPdf(url, 'stripe-invoice.pdf', deps) : null;
      if (doc) {
        documents.push(doc);
      }
    }
    if (!have.hasReceipt) {
      const url = await fileUrl('invoice_receipt_file_url', ref, deps);
      const doc = url ? await downloadPdf(url, 'stripe-receipt.pdf', deps) : null;
      if (doc) {
        documents.push(doc);
      }
    }
  }

  if (links.invoices.length === 0 && !have.hasReceipt) {
    for (const url of links.receiptUrls.slice(0, MAX_INVOICES_PER_EMAIL)) {
      const doc = await downloadPdf(url, 'stripe-receipt.pdf', deps);
      if (doc) {
        documents.push(doc);
      }
    }
  }

  return {
    documents,
    invoicesFound: links.invoices.length,
    receiptLinksFound: links.receiptUrls.length,
  };
}
