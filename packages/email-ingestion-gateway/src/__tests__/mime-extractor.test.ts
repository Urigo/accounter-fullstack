import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { IngestReasonCode } from '../contracts.js';
import {
  MAX_ATTACHMENT_COUNT,
  MAX_EXTRACTED_BYTES,
  MAX_MIME_DEPTH,
  MAX_RAW_MIME_BYTES,
  extractFromMime,
  type ExtractedDocument,
  type SenderEvidence,
} from '../mime-extractor.js';

vi.mock('../env-files.js', () => ({ loadEnvFiles: vi.fn(() => ({})) }));

// ---------------------------------------------------------------------------
// MIME helpers
// ---------------------------------------------------------------------------

/** Build a minimal plain-text MIME message */
function makeTextMime(from: string, subject: string, body = 'hello'): Buffer {
  return Buffer.from(
    [
      `From: ${from}`,
      `To: invoices@example.com`,
      `Subject: ${subject}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=utf-8`,
      `Content-Transfer-Encoding: 7bit`,
      ``,
      body,
    ].join('\r\n'),
    'utf8',
  );
}

/** Build a single text/html MIME message with the given HTML body. */
function makeHtmlMime(html: string, from = 'forwarder@gmail.com'): Buffer {
  return Buffer.from(
    [
      `From: ${from}`,
      `To: invoices@example.com`,
      `Subject: Fwd: Invoice`,
      `MIME-Version: 1.0`,
      `Content-Type: text/html; charset=utf-8`,
      `Content-Transfer-Encoding: 7bit`,
      ``,
      html,
    ].join('\r\n'),
    'utf8',
  );
}

/**
 * Build a multipart/mixed MIME with one base64-encoded attachment.
 * `content` should be the raw bytes of the attachment.
 */
function makeMultipartMime(opts: {
  from?: string;
  replyTo?: string;
  originalFrom?: string;
  originalSender?: string;
  attachments?: Array<{ filename: string; mimeType: string; content: Buffer }>;
}): Buffer {
  const boundary = 'TESTBOUNDARY001';
  const headers = [
    `From: ${opts.from ?? 'sender@example.com'}`,
    `To: invoices@example.com`,
    `Subject: Test`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];
  if (opts.replyTo) headers.push(`Reply-To: ${opts.replyTo}`);
  if (opts.originalFrom) headers.push(`X-Original-From: ${opts.originalFrom}`);
  if (opts.originalSender) headers.push(`X-Original-Sender: ${opts.originalSender}`);

  const parts: string[] = [];
  parts.push(
    [
      `Content-Type: text/plain`,
      `Content-Transfer-Encoding: 7bit`,
      ``,
      `See attached.`,
    ].join('\r\n'),
  );

  for (const att of opts.attachments ?? []) {
    parts.push(
      [
        `Content-Type: ${att.mimeType}`,
        `Content-Disposition: attachment; filename="${att.filename}"`,
        `Content-Transfer-Encoding: base64`,
        ``,
        att.content.toString('base64'),
      ].join('\r\n'),
    );
  }

  const body = [
    `--${boundary}`,
    parts.join(`\r\n--${boundary}\r\n`),
    `--${boundary}--`,
  ].join('\r\n');

  return Buffer.from([...headers, '', body].join('\r\n'), 'utf8');
}

/** Build a small fake PDF buffer */
function fakePdf(sizeBytes = 512): Buffer {
  const buf = Buffer.alloc(sizeBytes);
  buf.write('%PDF-1.4 fake', 0, 'ascii');
  return buf;
}

/** Build a small fake PNG buffer */
function fakePng(sizeBytes = 256): Buffer {
  const buf = Buffer.alloc(sizeBytes);
  // PNG magic bytes
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  return buf;
}

/** Encode text as an RFC 2047 base64 UTF-8 encoded-word. */
function encodeWord(text: string): string {
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

// ---------------------------------------------------------------------------
// Limit constants
// ---------------------------------------------------------------------------

describe('exported limit constants', () => {
  it('MAX_RAW_MIME_BYTES is 25 MB', () => {
    expect(MAX_RAW_MIME_BYTES).toBe(25 * 1024 * 1024);
  });
  it('MAX_ATTACHMENT_COUNT is 10', () => {
    expect(MAX_ATTACHMENT_COUNT).toBe(10);
  });
  it('MAX_EXTRACTED_BYTES is 20 MB', () => {
    expect(MAX_EXTRACTED_BYTES).toBe(20 * 1024 * 1024);
  });
  it('MAX_MIME_DEPTH is 10', () => {
    expect(MAX_MIME_DEPTH).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// OVERSIZE_MESSAGE — raw MIME size
// ---------------------------------------------------------------------------

describe('extractFromMime — OVERSIZE_MESSAGE', () => {
  it('returns OVERSIZE_MESSAGE when raw MIME exceeds 25 MB', async () => {
    const big = Buffer.alloc(MAX_RAW_MIME_BYTES + 1);
    const result = await extractFromMime(big);
    expect(result).toEqual({ success: false, reason: IngestReasonCode.OVERSIZE_MESSAGE });
  });

  it('does NOT reject a message at exactly 25 MB as oversize', async () => {
    // A buffer of exactly MAX size must not trigger the oversize check.
    const exact = Buffer.alloc(MAX_RAW_MIME_BYTES);
    const result = await extractFromMime(exact);
    if (!result.success) {
      expect(result.reason).not.toBe(IngestReasonCode.OVERSIZE_MESSAGE);
    }
  });

  it('returns OVERSIZE_MESSAGE when attachment count exceeds 10', async () => {
    const attachments = Array.from({ length: MAX_ATTACHMENT_COUNT + 1 }, (_, i) => ({
      filename: `doc${i}.pdf`,
      mimeType: 'application/pdf',
      content: fakePdf(100),
    }));
    const mime = makeMultipartMime({ attachments });
    const result = await extractFromMime(mime);
    expect(result).toEqual({ success: false, reason: IngestReasonCode.OVERSIZE_MESSAGE });
  });

  it('returns OVERSIZE_MESSAGE when total extracted bytes exceed 20 MB', async () => {
    // One attachment that is just over 20 MB
    const big = Buffer.alloc(MAX_EXTRACTED_BYTES + 1);
    const mime = makeMultipartMime({
      attachments: [{ filename: 'big.pdf', mimeType: 'application/pdf', content: big }],
    });
    const result = await extractFromMime(mime);
    expect(result).toEqual({ success: false, reason: IngestReasonCode.OVERSIZE_MESSAGE });
  });
});

// ---------------------------------------------------------------------------
// PARSE_ERROR
// ---------------------------------------------------------------------------

describe('extractFromMime — PARSE_ERROR', () => {
  it('returns PARSE_ERROR for completely empty buffer', async () => {
    const result = await extractFromMime(Buffer.alloc(0));
    expect(result).toEqual({ success: false, reason: IngestReasonCode.PARSE_ERROR });
  });
});

// ---------------------------------------------------------------------------
// Attachment-less messages — no longer an extraction failure
// ---------------------------------------------------------------------------

describe('extractFromMime — attachment-less messages', () => {
  it('succeeds with empty documents for a plain-text-only message', async () => {
    const mime = makeTextMime('sender@example.com', 'Hello', 'just some text');
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents).toHaveLength(0);
      expect(result.body).toContain('just some text');
      expect(result.senderEvidence.from).toBe('sender@example.com');
    }
  });

  it('extracts the Subject header for the downstream charge description', async () => {
    const mime = makeTextMime('sender@example.com', 'Invoice #42', 'body');
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.subject).toBe('Invoice #42');
    }
  });

  it('succeeds with empty documents for multipart with no document attachments', async () => {
    // Has a text attachment, not a PDF/image
    const mime = makeMultipartMime({
      attachments: [
        { filename: 'notes.txt', mimeType: 'text/plain', content: Buffer.from('notes') },
      ],
    });
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents).toHaveLength(0);
      expect(result.skippedAttachments).toEqual({ count: 1, types: ['txt'] });
    }
  });

  it('counts the attachments it skips, by extension or MIME type', async () => {
    const mime = makeMultipartMime({
      attachments: [
        { filename: 'invoice.pdf', mimeType: 'application/pdf', content: fakePdf(64) },
        {
          filename: 'Invoice.XLSX',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          content: Buffer.from('sheet'),
        },
        {
          filename: 'march.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          content: Buffer.from('sheet'),
        },
        { filename: 'invite', mimeType: 'text/calendar', content: Buffer.from('BEGIN:VCALENDAR') },
      ],
    });
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents).toHaveLength(1);
      expect(result.skippedAttachments).toEqual({ count: 3, types: ['xlsx', 'text/calendar'] });
    }
  });

  it('tolerates structureless/binary input as an empty message (no documents)', async () => {
    // The emptiness decision is deferred downstream: input with no recognizable
    // MIME structure parses as a message with no documents and is quarantined
    // later, rather than failing at parse time. (A genuinely empty buffer is
    // still a PARSE_ERROR — see above.)
    const result = await extractFromMime(Buffer.from([0x00, 0x01, 0x02, 0x03]));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents).toHaveLength(0);
    }
  });
});

// ---------------------------------------------------------------------------
// RFC 2047 encoded-word header decoding (non-ASCII subjects/senders)
// ---------------------------------------------------------------------------

describe('extractFromMime — RFC 2047 encoded headers', () => {
  it('decodes an encoded-word Subject (e.g. Hebrew) to Unicode', async () => {
    const subjectText = 'חשבונית 123';
    const mime = makeTextMime('sender@example.com', encodeWord(subjectText), 'body');
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.subject).toBe(subjectText);
    }
  });

  it('decodes an encoded-word From display name', async () => {
    const mime = makeMultipartMime({
      from: `${encodeWord('ספק')} <vendor@biz.co.il>`,
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', content: fakePdf() }],
    });
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.senderEvidence.from).toBe('ספק <vendor@biz.co.il>');
    }
  });
});

// ---------------------------------------------------------------------------
// Success path — documents
// ---------------------------------------------------------------------------

describe('extractFromMime — success: PDF attachment', () => {
  const pdfBytes = fakePdf(1024);
  let mime: Buffer;

  beforeAll(() => {
    mime = makeMultipartMime({
      from: 'vendor@biz.com',
      attachments: [{ filename: 'invoice.pdf', mimeType: 'application/pdf', content: pdfBytes }],
    });
  });

  it('returns success: true', async () => {
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
  });

  it('includes one document', async () => {
    const result = (await extractFromMime(mime)) as { success: true; documents: ExtractedDocument[] };
    expect(result.documents).toHaveLength(1);
  });

  it('document has correct filename and mimeType', async () => {
    const result = (await extractFromMime(mime)) as { success: true; documents: ExtractedDocument[] };
    expect(result.documents[0]?.filename).toBe('invoice.pdf');
    expect(result.documents[0]?.mimeType).toBe('application/pdf');
  });

  it('document size matches original bytes', async () => {
    const result = (await extractFromMime(mime)) as { success: true; documents: ExtractedDocument[] };
    expect(result.documents[0]?.size).toBe(pdfBytes.length);
  });

  it('document sha256 matches crypto hash of original bytes', async () => {
    const result = (await extractFromMime(mime)) as { success: true; documents: ExtractedDocument[] };
    const expected = createHash('sha256').update(pdfBytes).digest('hex');
    expect(result.documents[0]?.sha256).toBe(expected);
  });

  it('document content matches original bytes', async () => {
    const result = (await extractFromMime(mime)) as { success: true; documents: ExtractedDocument[] };
    expect(result.documents[0]?.content).toEqual(pdfBytes);
  });
});

// ---------------------------------------------------------------------------
// Success path — image attachment
// ---------------------------------------------------------------------------

describe('extractFromMime — success: image attachment', () => {
  it('extracts image/png attachment', async () => {
    const png = fakePng(512);
    const mime = makeMultipartMime({
      attachments: [{ filename: 'receipt.png', mimeType: 'image/png', content: png }],
    });
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents[0]?.mimeType).toBe('image/png');
      expect(result.documents[0]?.size).toBe(png.length);
    }
  });

  it('extracts image/jpeg attachment', async () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.alloc(100)]);
    const mime = makeMultipartMime({
      attachments: [{ filename: 'scan.jpg', mimeType: 'image/jpeg', content: jpg }],
    });
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Success path — application/octet-stream with .pdf filename
// ---------------------------------------------------------------------------

describe('extractFromMime — octet-stream with .pdf filename', () => {
  it('treats application/octet-stream with .pdf filename as PDF', async () => {
    const pdf = fakePdf(256);
    const mime = makeMultipartMime({
      attachments: [
        {
          filename: 'document.pdf',
          mimeType: 'application/octet-stream',
          content: pdf,
        },
      ],
    });
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents[0]?.mimeType).toBe('application/pdf');
    }
  });
});

// ---------------------------------------------------------------------------
// Multiple attachments
// ---------------------------------------------------------------------------

describe('extractFromMime — multiple attachments', () => {
  it('returns all document attachments up to the limit', async () => {
    const attachments = Array.from({ length: MAX_ATTACHMENT_COUNT }, (_, i) => ({
      filename: `doc${i}.pdf`,
      mimeType: 'application/pdf',
      content: fakePdf(64),
    }));
    const mime = makeMultipartMime({ attachments });
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents).toHaveLength(MAX_ATTACHMENT_COUNT);
    }
  });
});

// ---------------------------------------------------------------------------
// Sender evidence
// ---------------------------------------------------------------------------

describe('extractFromMime — senderEvidence', () => {
  it('captures From header', async () => {
    const mime = makeMultipartMime({
      from: 'Alice <alice@vendor.com>',
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', content: fakePdf() }],
    });
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.from).toBe('Alice <alice@vendor.com>');
  });

  it('captures Reply-To header', async () => {
    const mime = makeMultipartMime({
      replyTo: 'billing@vendor.com',
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', content: fakePdf() }],
    });
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.replyTo).toBe('billing@vendor.com');
  });

  it('captures X-Original-From header', async () => {
    const mime = makeMultipartMime({
      originalFrom: 'original@sender.com',
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', content: fakePdf() }],
    });
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.originalFrom).toBe('original@sender.com');
  });

  it('captures X-Original-Sender separately from X-Original-From', async () => {
    const mime = makeMultipartMime({
      originalFrom: 'Vendor Ltd <billing@vendor.com>',
      originalSender: 'orig-sender@vendor.com',
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', content: fakePdf() }],
    });
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.originalFrom).toBe('Vendor Ltd <billing@vendor.com>');
    expect(result.senderEvidence.originalSender).toBe('orig-sender@vendor.com');
  });

  // postal-mime v3 unfolds long headers by dropping the CRLF only, leaving the fold's
  // space/tab inside the value (v2 collapsed every whitespace run itself). Everything
  // downstream — the server's `' via '` split, its display-name comparison against the
  // tenant's own business names — assumes single spaces, so the extractor normalizes.
  it('collapses the whitespace RFC 5322 folding leaves in header values', async () => {
    const mime = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'Subject: Test',
        'X-Original-From: "Vendor Ltd" via',
        '\tAccount Payables <billing@vendor.com>',
        'Content-Type: text/plain',
        '',
        'body',
      ].join('\r\n'),
      'utf8',
    );
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.originalFrom).toBe(
      '"Vendor Ltd" via Account Payables <billing@vendor.com>',
    );
  });

  it('collapses folding whitespace inside the From display name', async () => {
    const mime = Buffer.from(
      [
        'From: "Vendor Ltd" via',
        '\tAccount Payables <group@tenant.example>',
        'To: invoices@example.com',
        'Subject: Test',
        'Content-Type: text/plain',
        '',
        'body',
      ].join('\r\n'),
      'utf8',
    );
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.fromDisplayName).toBe('Vendor Ltd via Account Payables');
    expect(result.senderEvidence.from).toBe('Vendor Ltd via Account Payables <group@tenant.example>');
  });

  it('takes the first Reply-To address as the primary one', async () => {
    const mime = makeMultipartMime({
      replyTo: 'primary@vendor.com, secondary@vendor.com',
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', content: fakePdf() }],
    });
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.replyTo).toBe('primary@vendor.com');
  });

  it('resolves a duplicated single-value header to its first occurrence', async () => {
    const mime = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'Subject: First',
        'Subject: Second',
        'X-Original-Sender: first@vendor.com',
        'X-Original-Sender: second@vendor.com',
        'Content-Type: text/plain',
        '',
        'body',
      ].join('\r\n'),
      'utf8',
    );
    const result = (await extractFromMime(mime)) as {
      success: true;
      subject: string;
      senderEvidence: SenderEvidence;
    };
    expect(result.subject).toBe('First');
    expect(result.senderEvidence.originalSender).toBe('first@vendor.com');
  });

  it('collapses the whitespace folding leaves in the subject', async () => {
    const mime = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'Subject: Your invoice from Vendor Ltd for',
        '\tAugust 2026',
        'Content-Type: text/plain',
        '',
        'body',
      ].join('\r\n'),
      'utf8',
    );
    const result = (await extractFromMime(mime)) as { success: true; subject: string };
    expect(result.subject).toBe('Your invoice from Vendor Ltd for August 2026');
  });

  it('takes the first occurrence of a repeated relay header', async () => {
    // Each hop prepends its own header, so document order runs newest -> oldest. Under v2
    // (reversed `headers`) this returned the oldest; pin the v3 direction.
    const mime = Buffer.from(
      [
        'X-Forwarded-To: payables@tenant.example',
        'X-Forwarded-To: alice@tenant.example',
        'From: sender@example.com',
        'To: invoices@example.com',
        'Subject: Test',
        'Content-Type: text/plain',
        '',
        'body',
      ].join('\r\n'),
      'utf8',
    );
    const result = (await extractFromMime(mime)) as {
      success: true;
      senderEvidence: SenderEvidence;
    };
    expect(result.senderEvidence.forwardedTo).toBe('payables@tenant.example');
  });

  it('collapses folding whitespace inside a Reply-To display name', async () => {
    const mime = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'Subject: Test',
        'Reply-To: "Vendor Ltd" via',
        '\tAccount Payables <billing@vendor.com>',
        'Content-Type: text/plain',
        '',
        'body',
      ].join('\r\n'),
      'utf8',
    );
    const result = (await extractFromMime(mime)) as {
      success: true;
      senderEvidence: SenderEvidence;
    };
    expect(result.senderEvidence.replyTo).toBe(
      'Vendor Ltd via Account Payables <billing@vendor.com>',
    );
  });

  it('returns undefined for absent optional headers', async () => {
    const mime = makeMultipartMime({
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', content: fakePdf() }],
    });
    const result = (await extractFromMime(mime)) as { success: true; senderEvidence: SenderEvidence };
    expect(result.senderEvidence.replyTo).toBeUndefined();
    expect(result.senderEvidence.originalFrom).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Security: deeply nested multipart → PARSE_ERROR (stack overflow guard)
// ---------------------------------------------------------------------------

describe('extractFromMime — deeply nested multipart', () => {
  function buildNestedMultipart(depth: number): string {
    if (depth === 0) {
      return [
        'Content-Type: text/plain',
        '',
        'leaf',
      ].join('\r\n');
    }
    const boundary = `NEST${depth}`;
    const inner = buildNestedMultipart(depth - 1);
    return [
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      inner,
      `--${boundary}--`,
    ].join('\r\n');
  }

  it('returns PARSE_ERROR for MIME nesting deeper than MAX_MIME_DEPTH', async () => {
    // Build a message nested deeper than the limit. The multipart Content-Type
    // must lead the top-level header block (no blank line before it), otherwise
    // it lands in the body and the top level parses as text/plain — never
    // recursing into the nested structure that the depth guard protects against.
    const nested = buildNestedMultipart(MAX_MIME_DEPTH + 2);
    const raw = Buffer.from(['From: attacker@evil.com', nested].join('\r\n'), 'utf8');
    const result = await extractFromMime(raw);
    // Exceeding the nesting limit throws → PARSE_ERROR (never success).
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reason).toBe(IngestReasonCode.PARSE_ERROR);
    }
  });
});

// ---------------------------------------------------------------------------
// Security: boundary string appearing inside content is not a false delimiter
// ---------------------------------------------------------------------------

describe('extractFromMime — boundary collision in body', () => {
  it('does not treat boundary string inside a text part as a real boundary', async () => {
    const boundary = 'COLLISION';
    const pdf = fakePdf(64);
    const b64 = pdf.toString('base64');
    const mime = Buffer.from(
      [
        'From: sender@example.com',
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain',
        '',
        // The boundary string appears mid-line here — should NOT split
        `Text with --${boundary} in the middle of a line`,
        `--${boundary}`,
        'Content-Type: application/pdf',
        `Content-Disposition: attachment; filename="doc.pdf"`,
        'Content-Transfer-Encoding: base64',
        '',
        b64,
        `--${boundary}--`,
      ].join('\r\n'),
      'utf8',
    );

    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents).toHaveLength(1);
      expect(result.documents[0]?.content).toEqual(pdf);
    }
  });

  it('parses a nested multipart whose outer boundary is a prefix of the inner one', async () => {
    const outer = 'BND';
    const inner = 'BND-1';
    const pdf = fakePdf(64);
    const b64 = pdf.toString('base64');

    const innerPart = [
      `Content-Type: multipart/related; boundary="${inner}"`,
      '',
      `--${inner}`,
      'Content-Type: application/pdf',
      `Content-Disposition: attachment; filename="doc.pdf"`,
      'Content-Transfer-Encoding: base64',
      '',
      b64,
      `--${inner}--`,
    ].join('\r\n');

    const mime = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'Subject: Prefix collision',
        'MIME-Version: 1.0',
        `Content-Type: multipart/mixed; boundary="${outer}"`,
        '',
        `--${outer}`,
        'Content-Type: text/plain',
        '',
        'See attached.',
        `--${outer}`,
        innerPart,
        `--${outer}--`,
      ].join('\r\n'),
      'utf8',
    );

    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.documents).toHaveLength(1);
      expect(result.documents[0]?.content).toEqual(pdf);
      expect(result.documents[0]?.filename).toBe('doc.pdf');
    }
  });
});

// ---------------------------------------------------------------------------
// Body capture & issuer candidates
// ---------------------------------------------------------------------------

describe('extractFromMime — body capture & issuer candidates', () => {
  it('captures the HTML body of a text/html message', async () => {
    const result = await extractFromMime(makeHtmlMime('<p>hello body world</p>'));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.body).toContain('hello body world');
    }
  });

  it('prefers the HTML body over text/plain in multipart/alternative', async () => {
    const boundary = 'ALT001';
    const mime = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'MIME-Version: 1.0',
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        'plain version',
        `--${boundary}`,
        'Content-Type: text/html; charset=utf-8',
        '',
        '<p>html version</p>',
        `--${boundary}--`,
      ].join('\r\n'),
      'utf8',
    );
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.body).toContain('html version');
      expect(result.body).not.toContain('plain version');
    }
  });

  it('extracts (and URL-decodes) issuer mailto candidates from "From:" links in the body', async () => {
    const html =
      '<div>From: Real Vendor &lt;<a href="mailto:real%40vendor.com">real@vendor.com</a>&gt;</div>';
    const result = await extractFromMime(makeHtmlMime(html));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.senderEvidence.issuerCandidates).toContain('real@vendor.com');
    }
  });

  it('returns no issuer candidates when the body has no From: mailto link', async () => {
    const result = await extractFromMime(makeHtmlMime('<p>no contact links here</p>'));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.senderEvidence.issuerCandidates).toEqual([]);
    }
  });

  it('matches issuer candidates across a newline-wrapped From: line', async () => {
    const html = 'From: Real Vendor\r\n<a href="mailto:wrapped@vendor.com">link</a>';
    const result = await extractFromMime(makeHtmlMime(html));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.senderEvidence.issuerCandidates).toContain('wrapped@vendor.com');
    }
  });

  it('recovers From and Reply-To addresses from a plain-text forwarded block', async () => {
    // A manually forwarded Cloudflare invoice: the live From is the forwarder,
    // and the real issuer (the original Reply-To) survives only in the quoted
    // header block in the body.
    const forwardedBody = [
      '---------- Forwarded message ---------',
      "From: 'Cloudflare' via Account Payables <ap@the-guild.dev>",
      'Date: Thu, Jun 25, 2026 at 7:07 AM',
      'Subject: Your invoice is attached',
      'To: <ap@the-guild.dev>',
      'Reply-To: Cloudflare <noreply@notify.cloudflare.com>',
      '',
      'Your latest Cloudflare invoice is attached.',
    ].join('\r\n');
    const result = await extractFromMime(
      makeTextMime('Gil Gardosh <gil@the-guild.dev>', 'Fwd: Your invoice is attached', forwardedBody),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.senderEvidence.issuerCandidates).toContain('noreply@notify.cloudflare.com');
      expect(result.senderEvidence.issuerCandidates).toContain('ap@the-guild.dev');
      // does not pick up the `To:` recipient
      expect(result.senderEvidence.issuerCandidates).not.toContain('invoices@example.com');
    }
  });

  it('recovers the real issuer from a Gmail HTML forwarded block (mailto anchors)', async () => {
    const html = [
      '<div>---------- Forwarded message ---------</div>',
      '<div>From: <a href="mailto:ap@the-guild.dev">ap@the-guild.dev</a></div>',
      '<div>Reply-To: <a href="mailto:noreply%40notify.cloudflare.com">Cloudflare</a></div>',
    ].join('');
    const result = await extractFromMime(makeHtmlMime(html));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.senderEvidence.issuerCandidates).toContain('noreply@notify.cloudflare.com');
    }
  });

  it('recovers the real issuer from a body contact mailto when the quoted From is a forwarder', async () => {
    // Mailing-list forward: the list rewrote the quoted `From:` to the forwarding
    // group address, so the real issuer survives only as a footer/contact `mailto:`
    // link. It must still be harvested — appended after the header-anchored
    // forwarder address, not instead of it.
    const html = [
      '<div>---------- Forwarded message ---------</div>',
      '<div>From: \'Vendor Billing\' via Group Alias &lt;<a href="mailto:group@tenant.example">group@tenant.example</a>&gt;</div>',
      '<div>To: <a href="mailto:group@tenant.example">group@tenant.example</a></div>',
      '<p>If you have any questions, contact <a href="mailto:billing@vendor.example">billing@vendor.example</a>.</p>',
    ].join('');
    const result = await extractFromMime(makeHtmlMime(html));
    expect(result.success).toBe(true);
    if (result.success) {
      const candidates = result.senderEvidence.issuerCandidates;
      // the real issuer, recovered from the contact mailto link
      expect(candidates).toContain('billing@vendor.example');
      // the forwarder group (header-anchored) is still present and ordered first
      expect(candidates).toContain('group@tenant.example');
      expect(candidates.indexOf('group@tenant.example')).toBeLessThan(
        candidates.indexOf('billing@vendor.example'),
      );
    }
  });

  it('extracts the issuer and the PDF from the forwarded-cloudflare.eml fixture', async () => {
    const raw = readFileSync(new URL('./fixtures/forwarded-cloudflare.eml', import.meta.url));
    const result = await extractFromMime(raw);
    expect(result.success).toBe(true);
    if (result.success) {
      // the real issuer is recovered from the quoted Reply-To, despite the live
      // From being the forwarder (gil@the-guild.dev)
      expect(result.senderEvidence.from).toContain('gil@the-guild.dev');
      expect(result.senderEvidence.issuerCandidates).toContain('noreply@notify.cloudflare.com');
      // exactly the one real attachment — the body is not a document at this stage
      expect(result.documents).toHaveLength(1);
      expect(result.documents[0].mimeType).toBe('application/pdf');
    }
  });

  it('decodes a non-UTF-8 (windows-1255) text body via its declared charset', async () => {
    const header = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=windows-1255',
        'Content-Transfer-Encoding: 8bit',
        '',
        '',
      ].join('\r\n'),
      'ascii',
    );
    // 0xE0 0xE1 0xE2 = אבג in windows-1255
    const mime = Buffer.concat([header, Buffer.from([0xe0, 0xe1, 0xe2])]);
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      // postal-mime appends a trailing newline to decoded text bodies; the
      // assertion only cares that the windows-1255 bytes decoded correctly.
      expect(result.body).toContain('אבג');
    }
  });
  it('decodes a non-WHATWG charset label instead of falling back to windows-1252', async () => {
    // `ISO-8859-8-I` (Hebrew, logical ordering) is not a WHATWG Encoding label, so the
    // TextDecoder constructor throws on it. postal-mime v2 swallowed that and fell back
    // to windows-1252, decoding Hebrew invoices as mojibake ('\u00f9\u00ec\u00e5\u00ed');
    // v3 aliases the label onto iso-8859-8. The body feeds issuer-candidate extraction
    // and the body->PDF render, so this is worth pinning.
    const header = Buffer.from(
      [
        'From: sender@example.com',
        'To: invoices@example.com',
        'Subject: Test',
        'Content-Type: text/plain; charset=ISO-8859-8-I',
        '',
        '',
      ].join('\r\n'),
      'utf8',
    );
    // 0xF9 0xEC 0xE5 0xED = שלום in ISO-8859-8
    const mime = Buffer.concat([header, Buffer.from([0xf9, 0xec, 0xe5, 0xed])]);
    const result = await extractFromMime(mime);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.body).toContain('שלום');
    }
  });
});
