import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { env } from '../../../../environment.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { FilesProvider } from '../../providers/files.provider.js';
import { documentsResolvers } from '../documents.resolver.js';

// The resolver module pulls in the Green Invoice client, whose generated mesh artifacts only exist
// after `yarn build:tools`. Nothing here touches it.
vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

type Row = { file_id: string | null; file_url: string | null; image_url: string | null };
type Address = (row: Row & { owner_id: string }, args: object, context: object) => string | null;

const TYPES = [
  'CreditInvoice',
  'Invoice',
  'InvoiceReceipt',
  'OtherDocument',
  'Proforma',
  'Receipt',
  'Unprocessed',
] as const;

const FILE_ID = '0197f0a0-1111-7000-8000-000000000001';
const STORED = {
  file_url: 'http://res.cloudinary.com/demo/image/upload/v1/abc.pdf',
  image_url: 'http://res.cloudinary.com/demo/image/upload/v1/abc.jpg',
};

const files = new FilesProvider(
  {} as TenantAwareDBClient,
  { ...env, signIn: null },
  { authType: null, token: null },
  {} as AuthContextProvider,
  { request: new Request('https://api.example.com/graphql') } as never,
);
const injector = { get: () => files } as unknown as Injector;

describe.each(TYPES)('the addresses of the file of a document of type %s', type => {
  const { file, image } = documentsResolvers[type] as unknown as { file: Address; image: Address };
  const addresses = (row: Row) =>
    [file, image].map(address => address({ owner_id: 'owner-1', ...row }, {}, { injector }));

  it('are at this server, never where the file is stored', () => {
    expect(addresses({ file_id: FILE_ID, ...STORED })).toEqual([
      `https://api.example.com/files/${FILE_ID}`,
      `https://api.example.com/files/${FILE_ID}/pages/1`,
    ]);
  });

  it('are that of the original at the invoicing provider, and of our picture of it', () => {
    const file_url = 'https://invoicing.example.com/documents/17';
    expect(addresses({ file_id: FILE_ID, ...STORED, file_url })).toEqual([
      file_url,
      `https://api.example.com/files/${FILE_ID}/pages/1`,
    ]);
  });

  it('are the recorded ones, with encryption, for a file that is not on the list', () => {
    expect(addresses({ file_id: null, ...STORED })).toEqual([
      'https://res.cloudinary.com/demo/image/upload/v1/abc.pdf',
      'https://res.cloudinary.com/demo/image/upload/v1/abc.jpg',
    ]);
  });

  it('are empty when it has no file', () => {
    expect(addresses({ file_id: null, file_url: null, image_url: null })).toEqual([null, null]);
  });
});
