import { randomUUID } from 'node:crypto';
import type { Injector } from 'graphql-modules';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../__tests__/helpers/db-migrations.js';
import { AnthropicProvider } from '../../app-providers/anthropic.js';
import type { CloudinaryProvider } from '../../app-providers/cloudinary.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { IngestOutcome } from '../contracts.js';
import { EmailKind } from '../helpers/email-ingestion-classify.helper.js';
import type { EmailIngestionControlProvider } from '../providers/email-ingestion-control.provider.js';
import { EmailIngestionIngestProvider } from '../providers/email-ingestion-ingest.provider.js';

/**
 * An email through `performIngest` into the database, with OCR stubbed: what each file is stored
 * as. The rules have their own unit tests (`email-documents.helper.test.ts`); this suite is about
 * their place in the ingest and the query for the supplier's earlier documents.
 *
 * Each test has a business and a supplier of its own, so none meets another's documents.
 */

let pool: Pool;

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
});

afterAll(async () => {
  await pool?.end();
});

async function insertBusiness(id: string, owner: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', $3)`,
    [id, `email documents ${id}`, id === owner ? null : owner],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
    id,
    owner,
  ]);
}

async function createTenant() {
  const owner = randomUUID();
  const supplier = randomUUID();
  await insertBusiness(owner, owner);
  await insertBusiness(supplier, owner);
  return { owner, supplier };
}

type Tenant = Awaited<ReturnType<typeof createTenant>>;

type File = {
  filename?: string;
  /** The same content is the same file. Each file has its own unless it says so. */
  content?: string;
  /** What OCR reads; nothing when it fails */
  ocr?: Record<string, unknown>;
};

/** Ingest an email of the supplier and return its stored documents, in the order of the files. */
async function ingest({ owner, supplier }: Tenant, files: File[]) {
  const contents = files.map(({ content }) => content ?? `%PDF ${randomUUID()}`);
  const readByContent = new Map(files.map(({ ocr }, index) => [contents[index], ocr]));
  const grant = {
    valid: true,
    grant: { businessId: supplier, classification: EmailKind.DIRECT, tagIds: [] },
  };
  const provider = new EmailIngestionIngestProvider(
    new DBProvider(pool),
    {
      validateGrant: async () => grant,
      validateAndConsumeGrant: async () => grant,
    } as unknown as EmailIngestionControlProvider,
    {
      uploadInvoiceToCloudinary: async () => ({
        fileUrl: 'https://cdn.test/file.pdf',
        imageUrl: 'https://cdn.test/file.jpg',
      }),
    } as unknown as CloudinaryProvider,
    { fileStorage: null } as never,
  );
  const injector = {
    get: (token: unknown) =>
      token === AnthropicProvider
        ? {
            extractInvoiceDetails: async (file: Blob) => {
              const ocr = readByContent.get(await file.text());
              if (!ocr) throw new Error('not read');
              return ocr;
            },
          }
        : undefined,
  } as unknown as Injector;

  const result = await provider.performIngest(
    {
      grantJti: randomUUID(),
      idempotencyKey: randomUUID(),
      tenantId: owner,
      messageId: randomUUID(),
      rawMessageHash: randomUUID(),
      extractedDocuments: files.map(({ filename }, index) => ({
        hash: randomUUID(),
        sizeBytes: 1,
        mimeType: 'application/pdf',
        filename: filename ?? 'file.pdf',
        content: Buffer.from(contents[index]!).toString('base64'),
      })),
    },
    injector,
  );
  expect(result.outcome).toBe(IngestOutcome.INSERTED);

  const { rows } = await pool.query<{ type: string; serial_number: string | null }>(
    `SELECT type, serial_number FROM accounter_schema.documents
      WHERE owner_id = $1 AND charge_id = $2 ORDER BY created_at, ctid`,
    [owner, 'ingestId' in result ? result.ingestId : null],
  );
  return rows.map(row => [row.type, row.serial_number]);
}

const INVOICE = {
  type: 'INVOICE',
  referenceCode: 'INV-1001',
  fullAmount: 130,
  currency: 'USD',
  date: '2026-06-30',
};
const RECEIPT = { ...INVOICE, type: 'RECEIPT', referenceCode: '70001234', invoiceNumber: 'ABCD-0054' };
const MAY_RECEIPT = {
  ...RECEIPT,
  referenceCode: '70001111',
  invoiceNumber: 'ABCD-0053',
  date: '2026-05-31',
};

describe('the documents of an email', () => {
  it('stores the body of an email as OTHER next to the same invoice attached', async () => {
    const tenant = await createTenant();
    await expect(
      ingest(tenant, [{ filename: 'body.pdf', ocr: INVOICE }, { ocr: INVOICE }]),
    ).resolves.toEqual([
      ['OTHER', 'INV-1001'],
      ['INVOICE', 'INV-1001'],
    ]);
  });

  it('stores a file that is attached twice once', async () => {
    const tenant = await createTenant();
    const content = `%PDF ${randomUUID()}`;
    await expect(
      ingest(tenant, [
        { content, ocr: INVOICE },
        { content, ocr: INVOICE },
      ]),
    ).resolves.toEqual([['INVOICE', 'INV-1001']]);
  });

  it('keeps an invoice and its receipt', async () => {
    const tenant = await createTenant();
    await expect(ingest(tenant, [{ ocr: INVOICE }, { ocr: RECEIPT }])).resolves.toEqual([
      ['INVOICE', 'INV-1001'],
      ['RECEIPT', '70001234'],
    ]);
  });
});

describe('a receipt that arrives alone', () => {
  it('stays a receipt the first time, and is the invoice too once the supplier did it before', async () => {
    const tenant = await createTenant();
    await expect(ingest(tenant, [{ ocr: MAY_RECEIPT }])).resolves.toEqual([
      ['RECEIPT', '70001111'],
    ]);
    await expect(ingest(tenant, [{ ocr: RECEIPT }])).resolves.toEqual([
      ['INVOICE_RECEIPT', 'ABCD-0054'],
    ]);
  });

  it('is one document when the body of the email is a copy of it', async () => {
    const tenant = await createTenant();
    await ingest(tenant, [{ ocr: MAY_RECEIPT }]);
    await expect(
      ingest(tenant, [{ filename: 'body.pdf', ocr: RECEIPT }, { ocr: RECEIPT }]),
    ).resolves.toEqual([
      ['OTHER', '70001234'],
      ['INVOICE_RECEIPT', 'ABCD-0054'],
    ]);
  });

  it('stays a receipt when no invoice number is printed on it', async () => {
    const tenant = await createTenant();
    await ingest(tenant, [{ ocr: MAY_RECEIPT }]);
    await expect(
      ingest(tenant, [{ ocr: { ...RECEIPT, invoiceNumber: '' } }]),
    ).resolves.toEqual([['RECEIPT', '70001234']]);
  });

  it('stays a receipt for a supplier that sends its invoices in emails of their own', async () => {
    const tenant = await createTenant();
    await ingest(tenant, [{ ocr: MAY_RECEIPT }]);
    await ingest(tenant, [
      { ocr: { ...INVOICE, referenceCode: 'ABCD-0053', date: '2026-05-31' } },
    ]);
    await expect(ingest(tenant, [{ ocr: RECEIPT }])).resolves.toEqual([['RECEIPT', '70001234']]);
  });

  it('stays a receipt next to a file that could not be read', async () => {
    const tenant = await createTenant();
    await ingest(tenant, [{ ocr: MAY_RECEIPT }]);
    await expect(ingest(tenant, [{ ocr: RECEIPT }, {}])).resolves.toEqual([
      ['RECEIPT', '70001234'],
      ['UNPROCESSED', null],
    ]);
  });

  it('stays a receipt next to a file that is already stored', async () => {
    const tenant = await createTenant();
    const stored = { content: `%PDF ${randomUUID()}`, ocr: MAY_RECEIPT };
    await ingest(tenant, [stored]);
    await expect(ingest(tenant, [stored, { ocr: RECEIPT }])).resolves.toEqual([
      ['RECEIPT', '70001234'],
    ]);
  });

  it('does not go by documents older than half a year, or of another supplier', async () => {
    const tenant = await createTenant();
    await ingest(tenant, [{ ocr: { ...MAY_RECEIPT, date: '2025-12-01' } }]);
    const another = { ...tenant, supplier: randomUUID() };
    await insertBusiness(another.supplier, tenant.owner);
    await ingest(another, [{ ocr: MAY_RECEIPT }]);
    await expect(ingest(tenant, [{ ocr: RECEIPT }])).resolves.toEqual([['RECEIPT', '70001234']]);
  });
});
