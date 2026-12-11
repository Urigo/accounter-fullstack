import { describe, expect, it, vi } from 'vitest';
import type { ExtractedDocument } from '../mime-extractor.js';
import type { BusinessEmailConfig } from '../server-client.js';
import { applyTreatment, type TreatmentDeps } from '../treatment.js';

/** Adapt a documents-only link mock to `TreatmentDeps.fetchInternalLink`. */
function linkFetcher(
  fn: (body: string, pattern: string) => Promise<ExtractedDocument[] | undefined> | undefined,
): TreatmentDeps['fetchInternalLink'] {
  return async (body, pattern) => {
    const documents = (await fn(body, pattern)) ?? [];
    return { documents, status: documents.length > 0 ? 'FETCHED' : 'NOT_FOUND' };
  };
}


vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});

function doc(mimeType: string, name = 'f'): ExtractedDocument {
  const content = Buffer.from(name);
  return { filename: name, mimeType, content, size: content.length, sha256: name };
}

function cfg(over: Partial<BusinessEmailConfig> = {}): BusinessEmailConfig {
  return {
    businessId: 'biz-1',
    internalEmailLinks: null,
    emailBody: false,
    attachments: null,
    ...over,
  };
}

function makeDeps(over: Partial<TreatmentDeps> = {}): TreatmentDeps {
  return {
    renderHtmlToPdf: vi.fn().mockResolvedValue(doc('application/pdf', 'body.pdf')),
    fetchInternalLink: vi.fn().mockResolvedValue({ documents: [], status: 'NOT_FOUND' }),
    fetchStripeDocuments: vi
      .fn()
      .mockResolvedValue({ documents: [], invoicesFound: 0, receiptLinksFound: 0 }),
    ...over,
  };
}

describe('applyTreatment — attachment filter', () => {
  it('keeps all attachments when config has no attachments allowlist', async () => {
    const { documents: out } = await applyTreatment(
      { config: cfg({ attachments: null }), body: '', attachments: [doc('application/pdf'), doc('image/png')] },
      makeDeps(),
    );
    expect(out).toHaveLength(2);
  });

  it('keeps all attachments when no business is recognized (config null)', async () => {
    const { documents: out } = await applyTreatment(
      { config: null, body: '', attachments: [doc('application/pdf'), doc('image/png')] },
      makeDeps({ renderHtmlToPdf: vi.fn() }),
    );
    expect(out).toHaveLength(2);
  });

  it('filters attachments to the configured allowlist', async () => {
    const { documents: out } = await applyTreatment(
      { config: cfg({ attachments: ['PDF'] }), body: '', attachments: [doc('application/pdf'), doc('image/png')] },
      makeDeps(),
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.mimeType).toBe('application/pdf');
  });

  it('maps image/jpeg and image/jpg to JPEG', async () => {
    const { documents: out } = await applyTreatment(
      {
        config: cfg({ attachments: ['JPEG'] }),
        body: '',
        attachments: [doc('image/jpeg'), doc('image/jpg'), doc('image/png')],
      },
      makeDeps(),
    );
    expect(out).toHaveLength(2);
  });
});

describe('applyTreatment — body→PDF', () => {
  it('renders the body when no business is recognized', async () => {
    const renderHtmlToPdf = vi.fn().mockResolvedValue(doc('application/pdf', 'body.pdf'));
    const { documents: out } = await applyTreatment(
      { config: null, body: '<p>hi</p>', attachments: [] },
      makeDeps({ renderHtmlToPdf }),
    );
    expect(renderHtmlToPdf).toHaveBeenCalledOnce();
    expect(out).toHaveLength(1);
  });

  it('renders the body when emailBody === true', async () => {
    const renderHtmlToPdf = vi.fn().mockResolvedValue(doc('application/pdf', 'body.pdf'));
    await applyTreatment(
      { config: cfg({ emailBody: true }), body: '<p>hi</p>', attachments: [] },
      makeDeps({ renderHtmlToPdf }),
    );
    expect(renderHtmlToPdf).toHaveBeenCalledOnce();
  });

  it('does NOT render the body for a recognized business with emailBody !== true', async () => {
    const renderHtmlToPdf = vi.fn();
    await applyTreatment(
      { config: cfg({ emailBody: false }), body: '<p>hi</p>', attachments: [] },
      makeDeps({ renderHtmlToPdf }),
    );
    expect(renderHtmlToPdf).not.toHaveBeenCalled();
  });

  it('skips body render for an empty body', async () => {
    const renderHtmlToPdf = vi.fn();
    await applyTreatment(
      { config: null, body: '   ', attachments: [] },
      makeDeps({ renderHtmlToPdf }),
    );
    expect(renderHtmlToPdf).not.toHaveBeenCalled();
  });

  it('swallows a render failure and keeps the other documents', async () => {
    const renderHtmlToPdf = vi.fn().mockRejectedValue(new Error('no chromium'));
    const { documents: out } = await applyTreatment(
      { config: null, body: '<p>hi</p>', attachments: [doc('application/pdf')] },
      makeDeps({ renderHtmlToPdf }),
    );
    expect(out).toHaveLength(1);
  });
});

describe('applyTreatment — internal links', () => {
  it('fetches documents for each configured internalEmailLink, in order', async () => {
    const fetchInternalLinkDocuments = vi
      .fn()
      .mockResolvedValueOnce([doc('application/pdf', 'a.pdf')])
      .mockResolvedValueOnce([doc('application/pdf', 'b.pdf')]);
    const { documents: out } = await applyTreatment(
      {
        config: cfg({ internalEmailLinks: ['https://x.com/a', 'https://y.com/b'] }),
        body: 'body',
        attachments: [],
      },
      makeDeps({ fetchInternalLink: linkFetcher(fetchInternalLinkDocuments) }),
    );
    expect(fetchInternalLinkDocuments).toHaveBeenCalledTimes(2);
    expect(out.map(d => d.filename)).toEqual(['a.pdf', 'b.pdf']);
  });

  it('swallows a link-fetch failure and continues', async () => {
    const fetchInternalLinkDocuments = vi.fn().mockRejectedValue(new Error('network'));
    const { documents: out } = await applyTreatment(
      {
        config: cfg({ internalEmailLinks: ['https://x.com/a'], attachments: null }),
        body: 'body',
        attachments: [doc('application/pdf')],
      },
      makeDeps({ fetchInternalLink: linkFetcher(fetchInternalLinkDocuments) }),
    );
    expect(out).toHaveLength(1);
  });
});

describe('applyTreatment — Stripe hosted invoices', () => {
  const stripeResult = (documents: ExtractedDocument[]) => ({
    documents,
    invoicesFound: 1,
    receiptLinksFound: 0,
  });

  it('adds the invoice and receipt Stripe hands out', async () => {
    const fetchStripeDocuments = vi
      .fn()
      .mockResolvedValue(
        stripeResult([doc('application/pdf', 'stripe-invoice.pdf'), doc('application/pdf', 'stripe-receipt.pdf')]),
      );
    const { documents: out } = await applyTreatment(
      { config: cfg(), body: '<a href="https://pay.stripe.com/x">x</a>', attachments: [] },
      makeDeps({ fetchStripeDocuments }),
    );
    expect(out.map(d => d.filename)).toEqual(['stripe-invoice.pdf', 'stripe-receipt.pdf']);
    expect(fetchStripeDocuments).toHaveBeenCalledWith(expect.any(String), {
      hasInvoice: false,
      hasReceipt: false,
    });
  });

  it('tells the fetcher which Stripe files the email already attaches', async () => {
    const fetchStripeDocuments = vi.fn().mockResolvedValue(stripeResult([]));
    await applyTreatment(
      {
        config: cfg(),
        body: 'b',
        attachments: [doc('application/pdf', 'Invoice-ABC-0001.pdf')],
      },
      makeDeps({ fetchStripeDocuments }),
    );
    expect(fetchStripeDocuments).toHaveBeenCalledWith('b', { hasInvoice: true, hasReceipt: false });
  });

  it('skips Stripe entirely when both files are attached', async () => {
    const fetchStripeDocuments = vi.fn().mockResolvedValue(stripeResult([]));
    await applyTreatment(
      {
        config: cfg(),
        body: 'b',
        attachments: [doc('application/pdf', 'Invoice-1.pdf'), doc('application/pdf', 'Receipt-1.pdf')],
      },
      makeDeps({ fetchStripeDocuments }),
    );
    expect(fetchStripeDocuments).not.toHaveBeenCalled();
  });

  it('drops a fetched file identical to one already in the set', async () => {
    const attached = doc('application/pdf', 'same');
    const fetchStripeDocuments = vi
      .fn()
      .mockResolvedValue(stripeResult([{ ...doc('application/pdf', 'same'), filename: 'stripe-invoice.pdf' }]));
    const { documents: out } = await applyTreatment(
      { config: cfg(), body: 'b', attachments: [attached] },
      makeDeps({ fetchStripeDocuments }),
    );
    expect(out).toHaveLength(1);
  });

  it('does not fetch for a self-issued email', async () => {
    const fetchStripeDocuments = vi.fn().mockResolvedValue(stripeResult([]));
    await applyTreatment(
      { config: cfg(), body: 'b', attachments: [], classification: 'SELF_ISSUED' },
      makeDeps({ fetchStripeDocuments }),
    );
    expect(fetchStripeDocuments).not.toHaveBeenCalled();
  });

  it('keeps the other documents when the Stripe fetch throws', async () => {
    const { documents: out } = await applyTreatment(
      { config: cfg(), body: 'b', attachments: [doc('application/pdf', 'a.pdf')] },
      makeDeps({ fetchStripeDocuments: vi.fn().mockRejectedValue(new Error('boom')) }),
    );
    expect(out.map(d => d.filename)).toEqual(['a.pdf']);
  });
});

describe('applyTreatment — summary for the email log', () => {
  it('marks a self-issued email as skipped', async () => {
    const { summary } = await applyTreatment(
      { config: cfg(), body: 'body', attachments: [], classification: 'SELF_ISSUED' },
      makeDeps(),
    );
    expect(summary).toEqual({ skipped: true, body: 'SKIPPED' });
  });

  it('counts kept and dropped attachments, with the dropped types', async () => {
    const { summary } = await applyTreatment(
      {
        config: cfg({ attachments: ['PDF'] }),
        body: 'body',
        attachments: [doc('application/pdf'), doc('image/png', 'logo'), doc('IMAGE/PNG', 'x')],
      },
      makeDeps(),
    );
    expect(summary.attachments).toEqual({ kept: 1, dropped: 2, droppedTypes: ['image/png'] });
  });

  it('reports the attachments extraction skipped, when there were any', async () => {
    const withSkipped = await applyTreatment(
      {
        config: cfg(),
        body: 'body',
        attachments: [],
        skippedAttachments: { count: 2, types: ['xlsx', 'docx'] },
      },
      makeDeps(),
    );
    expect(withSkipped.summary.attachments).toEqual({
      kept: 0,
      dropped: 0,
      droppedTypes: null,
      skipped: 2,
      skippedTypes: ['xlsx', 'docx'],
    });

    const none = await applyTreatment(
      { config: cfg(), body: 'body', attachments: [], skippedAttachments: { count: 0, types: [] } },
      makeDeps(),
    );
    expect(none.summary.attachments).toEqual({ kept: 0, dropped: 0, droppedTypes: null });
  });

  it('says the body was not requested for a recognized business without emailBody', async () => {
    const { summary } = await applyTreatment(
      { config: cfg(), body: '<p>hi</p>', attachments: [] },
      makeDeps(),
    );
    expect(summary.body).toBe('NOT_REQUESTED');
  });

  it('reports a rendered, empty or failed body', async () => {
    const rendered = await applyTreatment(
      { config: null, body: '<p>hi</p>', attachments: [] },
      makeDeps(),
    );
    expect(rendered.summary.body).toBe('RENDERED');

    const empty = await applyTreatment({ config: null, body: '  ', attachments: [] }, makeDeps());
    expect(empty.summary.body).toBe('EMPTY');

    const failed = await applyTreatment(
      { config: null, body: '<p>hi</p>', attachments: [] },
      makeDeps({ renderHtmlToPdf: vi.fn().mockRejectedValue(new Error('chromium')) }),
    );
    expect(failed.summary.body).toBe('FAILED');
  });

  it('reports why each internal link pattern produced nothing', async () => {
    const fetchInternalLink = vi
      .fn()
      .mockResolvedValueOnce({ documents: [], status: 'NOT_FOUND' })
      .mockResolvedValueOnce({ documents: [], status: 'HTTP_ERROR', httpStatus: 404 })
      .mockResolvedValueOnce({ documents: [doc('application/pdf', 'c.pdf')], status: 'FETCHED' })
      .mockRejectedValueOnce(new Error('boom'));
    const { documents, summary } = await applyTreatment(
      {
        config: cfg({
          internalEmailLinks: [
            'https://a.example/old',
            'https://b.example/doc',
            'https://c.example/doc',
            'https://d.example/doc',
          ],
        }),
        body: 'body',
        attachments: [],
      },
      makeDeps({ fetchInternalLink }),
    );
    expect(documents.map(d => d.filename)).toEqual(['c.pdf']);
    expect(summary.internalLinks).toEqual([
      { pattern: 'https://a.example/old', status: 'NOT_FOUND', httpStatus: null, documents: 0 },
      { pattern: 'https://b.example/doc', status: 'HTTP_ERROR', httpStatus: 404, documents: 0 },
      { pattern: 'https://c.example/doc', status: 'FETCHED', httpStatus: null, documents: 1 },
      { pattern: 'https://d.example/doc', status: 'FAILED', httpStatus: null, documents: 0 },
    ]);
  });

  it('omits internal links and Stripe when there is nothing to report', async () => {
    const { summary } = await applyTreatment(
      { config: cfg(), body: 'body', attachments: [] },
      makeDeps(),
    );
    expect(summary.internalLinks).toBeUndefined();
    expect(summary.stripe).toBeUndefined();
  });

  it('reports Stripe documents found and added, and a Stripe failure', async () => {
    const found = await applyTreatment(
      { config: cfg(), body: 'body', attachments: [] },
      makeDeps({
        fetchStripeDocuments: vi.fn().mockResolvedValue({
          documents: [doc('application/pdf', 'stripe-invoice.pdf')],
          invoicesFound: 1,
          receiptLinksFound: 1,
        }),
      }),
    );
    expect(found.summary.stripe).toEqual({
      invoicesFound: 1,
      receiptLinksFound: 1,
      added: 1,
      failed: false,
    });

    const failed = await applyTreatment(
      { config: cfg(), body: 'body', attachments: [] },
      makeDeps({ fetchStripeDocuments: vi.fn().mockRejectedValue(new Error('stripe')) }),
    );
    expect(failed.summary.stripe).toMatchObject({ failed: true });
  });
});
