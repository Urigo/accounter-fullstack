import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { DocumentDuplicateReason } from '../../helpers/possible-duplicates.helper.js';
import { DocumentsProvider } from '../documents.provider.js';

/**
 * `DocumentsProvider.getPossibleDuplicatesByDocumentIdLoader` against the database: the candidates
 * query finds the documents that share a file hash, a serial number key or an amount and date, and
 * `findPossibleDuplicates` keeps the ones the rules accept. The rules themselves have their own
 * unit tests (`possible-duplicates.helper.test.ts`); this suite is about the query.
 *
 * The suite owns two fresh owner businesses, so nothing here meets another suite's documents.
 */

let pool: Pool;

const OWNER = randomUUID();
const ANOTHER_OWNER = randomUUID();
const SUPPLIER = randomUUID();
const ANOTHER_SUPPLIER = randomUUID();
const SUPPLIER_OF_ANOTHER_OWNER = randomUUID();

const FILE_HASH = '-1837264519';
const DATE = '2026-03-01';

type DocumentSpec = {
  owner?: string;
  type?: 'INVOICE' | 'INVOICE_RECEIPT' | 'RECEIPT' | 'UNPROCESSED';
  creditor?: string | null;
  serialNumber?: string | null;
  amount?: number | null;
  date?: string | null;
  fileHash?: string | null;
};

/** Each is an invoice the owner got from the supplier for 1,170 ILS on `DATE`, unless it says so. */
const DOCUMENTS = {
  invoice: { serialNumber: 'INV-0042', fileHash: FILE_HASH },
  // the same number as OCR may read it on a second scan, read as an invoice-receipt
  rescan: { type: 'INVOICE_RECEIPT', serialNumber: 'inv 0042', amount: 1171, date: '2026-03-02' },
  // the same file, stored without OCR
  sameFile: { type: 'UNPROCESSED', creditor: null, serialNumber: null, amount: null, date: null, fileHash: FILE_HASH },
  noSerial: { serialNumber: null },
  blankSerial: { serialNumber: ' - ', amount: 300 },
  receipt: { type: 'RECEIPT', serialNumber: 'INV-0042' },
  anotherSupplier: { creditor: ANOTHER_SUPPLIER, serialNumber: 'INV-0042' },
  anotherNumber: { serialNumber: '7001' },
  unrelated: { serialNumber: '815', amount: 59.9, date: '2026-04-10', fileHash: '424242' },
  anotherOwner: {
    owner: ANOTHER_OWNER,
    creditor: SUPPLIER_OF_ANOTHER_OWNER,
    serialNumber: 'INV-0042',
    fileHash: FILE_HASH,
  },
} satisfies Record<string, DocumentSpec>;

type DocumentName = keyof typeof DOCUMENTS;
const DOCUMENT_NAMES = Object.keys(DOCUMENTS) as DocumentName[];
const documentIds = Object.fromEntries(DOCUMENT_NAMES.map(name => [name, randomUUID()])) as Record<
  DocumentName,
  string
>;
const nameById = new Map(DOCUMENT_NAMES.map(name => [documentIds[name], name]));

function createProvider(businessId = OWNER): DocumentsProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new DocumentsProvider(db, {} as AdminContextProvider);
}

/** The possible duplicates of a document, as `{ <document name>: reasons }`. */
async function duplicatesOf(
  name: DocumentName,
  provider = createProvider(),
): Promise<Partial<Record<DocumentName, DocumentDuplicateReason[]>>> {
  const duplicates = await provider.getPossibleDuplicatesByDocumentIdLoader.load(documentIds[name]);
  return Object.fromEntries(
    duplicates.map(({ document, reasons }) => [nameById.get(document.id), reasons]),
  );
}

async function insertBusiness(id: string, name: string, owner: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', $3)`,
    [id, name, id === owner ? null : owner],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
    id,
    owner,
  ]);
}

async function seed() {
  await insertBusiness(OWNER, 'duplicates owner', OWNER);
  await insertBusiness(SUPPLIER, 'duplicates supplier', OWNER);
  await insertBusiness(ANOTHER_SUPPLIER, 'duplicates other supplier', OWNER);
  await insertBusiness(ANOTHER_OWNER, 'duplicates second owner', ANOTHER_OWNER);
  await insertBusiness(SUPPLIER_OF_ANOTHER_OWNER, 'duplicates second supplier', ANOTHER_OWNER);

  for (const [index, name] of DOCUMENT_NAMES.entries()) {
    const spec: DocumentSpec = DOCUMENTS[name];
    const owner = spec.owner ?? OWNER;
    await pool.query(
      `INSERT INTO accounter_schema.documents (
         id, owner_id, type, creditor_id, debtor_id, serial_number, total_amount, currency_code,
         date, file_hash, created_at
       )
       VALUES ($1, $2, $3, $4, $2, $5, $6, 'ILS', $7, $8, $9)`,
      [
        documentIds[name],
        owner,
        spec.type ?? 'INVOICE',
        spec.creditor === undefined ? SUPPLIER : spec.creditor,
        spec.serialNumber === undefined ? null : spec.serialNumber,
        spec.amount === undefined ? 1170 : spec.amount,
        spec.date === undefined ? DATE : spec.date,
        spec.fileHash ?? null,
        // one minute apart, in the order of DOCUMENTS: the loader returns the newest first
        new Date(Date.UTC(2026, 2, 5, 12, index)),
      ],
    );
  }
}

async function cleanUp() {
  for (const owner of [OWNER, ANOTHER_OWNER]) {
    await pool.query('DELETE FROM accounter_schema.documents WHERE owner_id = $1', [owner]);
    await pool.query('DELETE FROM accounter_schema.businesses WHERE owner_id = $1 AND id <> $1', [
      owner,
    ]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [
      owner,
    ]);
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [owner]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [owner]);
  }
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seed();
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('DocumentsProvider.getPossibleDuplicatesByDocumentIdLoader', () => {
  it('finds the same file, the same serial number and the same amount and date', async () => {
    expect(await duplicatesOf('invoice')).toEqual({
      rescan: ['SAME_SERIAL_NUMBER'],
      sameFile: ['SAME_FILE'],
      noSerial: ['SAME_AMOUNT_AND_DATE'],
    });
  });

  it('returns the newest document first', async () => {
    const duplicates = await createProvider().getPossibleDuplicatesByDocumentIdLoader.load(
      documentIds.invoice,
    );
    expect(duplicates.map(({ document }) => nameById.get(document.id))).toEqual([
      'noSerial',
      'sameFile',
      'rescan',
    ]);
  });

  it('answers from either side of a pair', async () => {
    expect(await duplicatesOf('rescan')).toEqual({ invoice: ['SAME_SERIAL_NUMBER'] });
    expect(await duplicatesOf('sameFile')).toEqual({ invoice: ['SAME_FILE'] });
  });

  it('matches a document with no serial number by amount and date, whatever the other is numbered', async () => {
    expect(await duplicatesOf('noSerial')).toEqual({
      invoice: ['SAME_AMOUNT_AND_DATE'],
      anotherNumber: ['SAME_AMOUNT_AND_DATE'],
    });
  });

  it('does not match a receipt, another supplier or another number', async () => {
    expect(await duplicatesOf('receipt')).toEqual({});
    expect(await duplicatesOf('anotherSupplier')).toEqual({});
    expect(await duplicatesOf('anotherNumber')).toEqual({ noSerial: ['SAME_AMOUNT_AND_DATE'] });
  });

  it('does not match two documents for having no usable serial number', async () => {
    // "noSerial" has none and "blankSerial" has only punctuation: nothing to compare, and the
    // amounts differ
    expect(await duplicatesOf('blankSerial')).toEqual({});
    expect(await duplicatesOf('unrelated')).toEqual({});
  });

  it('never crosses to another business, even with the same file and number', async () => {
    for (const name of DOCUMENT_NAMES) {
      expect(Object.keys(await duplicatesOf(name))).not.toContain('anotherOwner');
    }
    expect(await duplicatesOf('anotherOwner', createProvider(ANOTHER_OWNER))).toEqual({});
  });

  it('is empty for a document that does not exist', async () => {
    expect(
      await createProvider().getPossibleDuplicatesByDocumentIdLoader.load(randomUUID()),
    ).toEqual([]);
  });

  it('answers a batch of documents as it answers each alone', async () => {
    const provider = createProvider();
    const names: DocumentName[] = ['invoice', 'receipt', 'noSerial', 'invoice'];
    const batch = await Promise.all(names.map(name => duplicatesOf(name, provider)));
    const alone = await Promise.all(names.map(name => duplicatesOf(name)));
    expect(batch).toEqual(alone);
  });

  it('sees a document that was inserted after its duplicates were read', async () => {
    const provider = createProvider();
    expect(await duplicatesOf('unrelated', provider)).toEqual({});

    const id = randomUUID();
    await pool.query(
      `INSERT INTO accounter_schema.documents (id, owner_id, type, file_hash)
       VALUES ($1, $2, 'UNPROCESSED', '424242')`,
      [id, OWNER],
    );
    try {
      // the cached answer stands until the provider is told that documents changed
      expect(await duplicatesOf('unrelated', provider)).toEqual({});
      provider.clearCache();
      const duplicates = await provider.getPossibleDuplicatesByDocumentIdLoader.load(
        documentIds.unrelated,
      );
      expect(duplicates.map(({ document, reasons }) => [document.id, reasons])).toEqual([
        [id, ['SAME_FILE']],
      ]);
    } finally {
      await pool.query('DELETE FROM accounter_schema.documents WHERE id = $1', [id]);
    }
  });
});
