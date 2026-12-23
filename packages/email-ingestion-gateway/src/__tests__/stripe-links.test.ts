import { describe, expect, it, vi } from 'vitest';
import {
  fetchStripeDocuments,
  findStripeLinks,
  isAllowedStripeHost,
  parseStripeInvoiceUrl,
  type StripeFetchDeps,
} from '../stripe-links.js';

// Fictional account and token, shaped like Stripe's.
const ACCT = 'acct_1TestAccount000';
const TOKEN = 'live_VGVzdFRva2VuRm9yVW5pdFRlc3Rz0200abcDEF';
const INVOICE_PDF = `https://pay.stripe.com/invoice/${ACCT}/${TOKEN}/pdf?s=ap`;
const HOSTED = `https://invoice.stripe.com/i/${ACCT}/${TOKEN}`;

/** A Mandrill click-tracking link wrapping `target`, built the way Mandrill encodes it. */
function mandrill(target: string): string {
  const inner = JSON.stringify({ u: 1, v: 2, url: target, id: 'x' });
  const p = Buffer.from(JSON.stringify({ s: 'sig', v: 2, p: inner })).toString('base64url');
  return `https://mandrillapp.com/track/click/123/pay.stripe.com?p=${p}`;
}

describe('parseStripeInvoiceUrl', () => {
  it('reads the account and token of a pay.stripe.com invoice PDF link', () => {
    expect(parseStripeInvoiceUrl(new URL(INVOICE_PDF))).toEqual({ account: ACCT, token: TOKEN });
  });

  it('reads a hosted invoice page link', () => {
    expect(parseStripeInvoiceUrl(new URL(HOSTED))).toEqual({ account: ACCT, token: TOKEN });
  });

  it('ignores other Stripe and non-Stripe URLs', () => {
    expect(parseStripeInvoiceUrl(new URL('https://stripe.com/invoice/x/y'))).toBeNull();
    expect(parseStripeInvoiceUrl(new URL(`https://evil.com/invoice/${ACCT}/${TOKEN}`))).toBeNull();
    expect(parseStripeInvoiceUrl(new URL('https://pay.stripe.com/invoice/notanacct/live_x'))).toBeNull();
  });
});

describe('isAllowedStripeHost', () => {
  it('allows Stripe hosts and Stripe upload buckets only', () => {
    expect(isAllowedStripeHost('invoicedata.stripe.com')).toBe(true);
    expect(isAllowedStripeHost('files.stripe.com')).toBe(true);
    expect(isAllowedStripeHost('stripe-upload-api.s3.us-west-1.amazonaws.com')).toBe(true);
    expect(isAllowedStripeHost('evil-stripe.com')).toBe(false);
    expect(isAllowedStripeHost('stripe.com.evil.com')).toBe(false);
    expect(isAllowedStripeHost('other-bucket.s3.us-west-1.amazonaws.com')).toBe(false);
  });
});

describe('findStripeLinks', () => {
  it('finds a direct invoice link', () => {
    const body = `<a href="${INVOICE_PDF}">Download invoice</a>`;
    expect(findStripeLinks(body).invoices).toEqual([{ account: ACCT, token: TOKEN }]);
  });

  it('unwraps a Mandrill click-tracking link (the Pulumi receipt email)', () => {
    const body = `<p>You can download <a href="${mandrill(INVOICE_PDF)}">this invoice</a>.</p>`;
    expect(findStripeLinks(body).invoices).toEqual([{ account: ACCT, token: TOKEN }]);
  });

  it('finds links in a forwarded plain-text body, with HTML entities', () => {
    const body = `Download invoice (${INVOICE_PDF}&amp;x=1)`;
    expect(findStripeLinks(body).invoices).toHaveLength(1);
  });

  it('follows a tracker that carries the target in a query parameter', () => {
    const body = `<a href="https://click.example.com/r?url=${encodeURIComponent(HOSTED)}">x</a>`;
    expect(findStripeLinks(body).invoices).toEqual([{ account: ACCT, token: TOKEN }]);
  });

  it('collapses the same invoice linked several times', () => {
    const body = `<a href="${INVOICE_PDF}">a</a> <a href="${HOSTED}">b</a> ${mandrill(INVOICE_PDF)}`;
    expect(findStripeLinks(body).invoices).toHaveLength(1);
  });

  it('collects bare receipt links', () => {
    const body = '<a href="https://dashboard.stripe.com/receipts/invoices/CAcQ/pdf?s=em">r</a>';
    expect(findStripeLinks(body).receiptUrls).toEqual([
      'https://dashboard.stripe.com/receipts/invoices/CAcQ/pdf?s=em',
    ]);
  });

  it('finds nothing in an ordinary email', () => {
    expect(findStripeLinks('<a href="https://vendor.com/x">x</a>')).toEqual({
      invoices: [],
      receiptUrls: [],
    });
  });
});

const PDF = Buffer.from('%PDF-1.4 fake pdf');

function pdf(): Response {
  return new Response(PDF, { status: 200, headers: { 'content-type': 'application/pdf' } });
}

function redirect(location: string, status = 301): Response {
  return new Response(null, { status, headers: { location } });
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

/** A fake fetch serving a fixed route table; anything else is a 404. */
function routes(table: Record<string, () => Response>): StripeFetchDeps & {
  fetch: ReturnType<typeof vi.fn>;
} {
  const fetch = vi.fn(async (input: URL) => {
    const handler = table[input.toString()];
    return handler ? handler() : new Response('not found', { status: 404 });
  });
  return { fetch, resolvesToBlockedAddress: async () => false };
}

const INVOICE_URL = `https://invoicedata.stripe.com/invoice_pdf_file_url/${ACCT}/${TOKEN}`;
const RECEIPT_URL = `https://invoicedata.stripe.com/invoice_receipt_file_url/${ACCT}/${TOKEN}`;
const S3 = 'https://stripe-upload-api.s3.us-west-1.amazonaws.com/uploads/file_1?sig=1';
const RECEIPT_DASH = 'https://dashboard.stripe.com/receipts/invoices/CAcQ/pdf';
const RECEIPT_PAY = 'https://pay.stripe.com/receipts/invoices/CAcQ/pdf';
const RECEIPT_FILE = 'https://files.stripe.com/files/MDB8';

describe('fetchStripeDocuments', () => {
  const body = `<a href="${mandrill(INVOICE_PDF)}">invoice</a>`;

  it('downloads both the invoice and the receipt, following Stripe redirects', async () => {
    const deps = routes({
      [INVOICE_URL]: () => json({ file_url: S3 }),
      [S3]: pdf,
      [RECEIPT_URL]: () => json({ file_url: RECEIPT_DASH }),
      [RECEIPT_DASH]: () => redirect(RECEIPT_PAY),
      [RECEIPT_PAY]: () => redirect(RECEIPT_FILE, 302),
      [RECEIPT_FILE]: pdf,
    });
    const result = await fetchStripeDocuments(body, { hasInvoice: false, hasReceipt: false }, deps);
    expect(result.documents.map(d => d.filename)).toEqual([
      'stripe-invoice.pdf',
      'stripe-receipt.pdf',
    ]);
    expect(result.documents[0]?.mimeType).toBe('application/pdf');
    expect(result.invoicesFound).toBe(1);
    // Redirects are followed by hand, never by fetch itself.
    for (const call of deps.fetch.mock.calls) {
      expect((call[1] as RequestInit).redirect).toBe('manual');
    }
  });

  it('skips the invoice when the email already attaches one', async () => {
    const deps = routes({
      [INVOICE_URL]: () => json({ file_url: S3 }),
      [S3]: pdf,
      [RECEIPT_URL]: () => json({ file_url: RECEIPT_FILE }),
      [RECEIPT_FILE]: pdf,
    });
    const result = await fetchStripeDocuments(body, { hasInvoice: true, hasReceipt: false }, deps);
    expect(result.documents.map(d => d.filename)).toEqual(['stripe-receipt.pdf']);
    expect(deps.fetch.mock.calls.some(c => String(c[0]) === INVOICE_URL)).toBe(false);
  });

  it('refuses a redirect that leaves the Stripe hosts', async () => {
    const deps = routes({
      [INVOICE_URL]: () => json({ file_url: S3 }),
      [S3]: () => redirect('https://evil.example.com/steal'),
      [RECEIPT_URL]: () => json({ file_url: 'http://169.254.169.254/latest' }),
    });
    const result = await fetchStripeDocuments(body, { hasInvoice: false, hasReceipt: false }, deps);
    expect(result.documents).toEqual([]);
    expect(deps.fetch.mock.calls.map(c => String(c[0]))).not.toContain(
      'https://evil.example.com/steal',
    );
    expect(deps.fetch.mock.calls.map(c => String(c[0]))).not.toContain(
      'http://169.254.169.254/latest',
    );
  });

  it('returns nothing for an expired link', async () => {
    const expired = () => new Response('This URL has expired.', { status: 200 });
    const deps = routes({ [INVOICE_URL]: expired, [RECEIPT_URL]: expired });
    const result = await fetchStripeDocuments(body, { hasInvoice: false, hasReceipt: false }, deps);
    expect(result.documents).toEqual([]);
    expect(result.invoicesFound).toBe(1);
  });

  it('rejects a file that is not a PDF', async () => {
    const deps = routes({
      [INVOICE_URL]: () => json({ file_url: S3 }),
      [S3]: () => new Response('<html>login</html>', { status: 200 }),
      [RECEIPT_URL]: () => json({}),
    });
    const result = await fetchStripeDocuments(body, { hasInvoice: false, hasReceipt: false }, deps);
    expect(result.documents).toEqual([]);
  });

  it('refuses a host that resolves to a private address', async () => {
    const deps = routes({
      [INVOICE_URL]: () => json({ file_url: S3 }),
      [S3]: pdf,
    });
    deps.resolvesToBlockedAddress = async () => true;
    const result = await fetchStripeDocuments(body, { hasInvoice: false, hasReceipt: true }, deps);
    expect(result.documents).toEqual([]);
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it('fetches a bare receipt link when there is no hosted invoice', async () => {
    const deps = routes({ [RECEIPT_DASH]: () => redirect(RECEIPT_FILE), [RECEIPT_FILE]: pdf });
    const result = await fetchStripeDocuments(
      `<a href="${RECEIPT_DASH}">receipt</a>`,
      { hasInvoice: false, hasReceipt: false },
      deps,
    );
    expect(result.documents.map(d => d.filename)).toEqual(['stripe-receipt.pdf']);
  });

  it('makes no request for an email without Stripe links', async () => {
    const deps = routes({});
    const result = await fetchStripeDocuments(
      '<a href="https://vendor.com/x">x</a>',
      { hasInvoice: false, hasReceipt: false },
      deps,
    );
    expect(result.documents).toEqual([]);
    expect(deps.fetch).not.toHaveBeenCalled();
  });
});
