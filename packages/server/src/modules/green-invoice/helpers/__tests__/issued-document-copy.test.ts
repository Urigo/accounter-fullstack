import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Injector } from 'graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { _DOLLAR_defs_Document } from '@accounter/green-invoice-graphql';
import { ENVIRONMENT } from '../../../../shared/tokens.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { GreenInvoiceClientProvider } from '../../../app-providers/green-invoice-client.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { FilesProvider } from '../../../documents/providers/files.provider.js';
import { IssuedDocumentsProvider } from '../../../documents/providers/issued-documents.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { insertNewDocumentFromGreenInvoice } from '../green-invoice.helper.js';

const OWNER_ID = '5d6c0c0e-3f0b-4a8e-9d2b-0f6a3c1b7e11';

/** A PDF with bytes that are no text: its signature would not survive being read as text. */
const SIGNED = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from([0, 255, 254, 128, 10, 13])]);

const DOCUMENT = {
  id: 'gi-doc-1',
  type: 305,
  status: 0,
  number: '40017',
  documentDate: '2026-05-04',
  amount: 1170,
  vat: 170,
  currency: 'ILS',
  client: {},
} as unknown as _DOLLAR_defs_Document;

describe('the copy of an issued document', () => {
  let provider: Server;
  let origin: string;
  let folder: string;
  const insertDocuments = vi.fn();
  const addFile = vi.fn();

  beforeAll(async () => {
    provider = createServer((request, response) => {
      if (request.url === '/40017.pdf') {
        response.writeHead(200, { 'content-type': 'application/pdf;charset=UTF-8' }).end(SIGNED);
      } else {
        response.writeHead(404).end('<html>Not found</html>');
      }
    });
    await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
    folder = await mkdtemp(join(tmpdir(), 'issued-documents-'));
  });

  afterAll(async () => {
    await new Promise(resolve => provider.close(resolve));
    await rm(folder, { recursive: true });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    addFile.mockImplementation(async ({ id }) => id);
    insertDocuments.mockImplementation(async ({ documents: [document] }) => [
      { id: 'document-1', owner_id: document.ownerId },
    ]);
  });

  const importFrom = (link: string, storage: object = { folder }) => {
    const providers = new Map<unknown, unknown>([
      [
        GreenInvoiceClientProvider,
        {
          getDocumentLinks: async () => ({ origin: link }),
          documentLoader: { load: async () => DOCUMENT },
        },
      ],
      [ENVIRONMENT, { fileStorage: storage }],
      [FilesProvider, { add: addFile }],
      [ClientsProvider, {}],
      [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }) }],
      [
        TenantAwareDBClient,
        {
          releaseIdleConnection: async () => undefined,
          transaction: async (run: () => unknown) => run(),
        },
      ],
      [ChargesProvider, { generateCharge: async () => ({ id: 'charge-1', owner_id: OWNER_ID }) }],
      [DocumentsProvider, { insertDocuments }],
      [IssuedDocumentsProvider, { insertIssuedDocuments: async () => undefined }],
    ]);
    const injector = { get: (token: unknown) => providers.get(token) } as Injector;
    return insertNewDocumentFromGreenInvoice(injector, DOCUMENT, OWNER_ID);
  };

  it('is the same to the byte, and the document keeps its link too', async () => {
    const link = `${origin}/40017.pdf`;
    await importFrom(link);

    const [name, ...others] = await readdir(join(folder, OWNER_ID));
    expect(others).toEqual([]);
    expect(await readFile(join(folder, OWNER_ID, name!))).toEqual(SIGNED);

    const { file, ...listed } = addFile.mock.calls[0]![0];
    expect(listed).toMatchObject({
      id: name,
      ownerId: OWNER_ID,
      storage: 'OWN',
      storageKey: `${OWNER_ID}/${name}`,
    });
    expect(file.type).toBe('application/pdf');
    const checksum = (content: Uint8Array) => createHash('sha256').update(content).digest('hex');
    expect(checksum(new Uint8Array(await file.arrayBuffer()))).toBe(checksum(SIGNED));
    expect(insertDocuments.mock.calls[0]![0].documents[0]).toMatchObject({
      fileId: name,
      file: link,
      image: null,
      serialNumber: '40017',
    });
  });

  it('is needed: without it, the document is not saved either', async () => {
    await expect(importFrom(`${origin}/gone.pdf`)).rejects.toThrow(
      'Failed to fetch file from GreenInvoice: HTTP 404',
    );
    // A storage that cannot be reached at all.
    await expect(importFrom(`${origin}/40017.pdf`, { folder: '/dev/null' })).rejects.toThrow(
      'gi-doc-1',
    );
    expect(addFile).not.toHaveBeenCalled();
    expect(insertDocuments).not.toHaveBeenCalled();
  });
});
