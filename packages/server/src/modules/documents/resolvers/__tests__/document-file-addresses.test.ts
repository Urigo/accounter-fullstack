import { describe, expect, it, vi } from 'vitest';
import { documentsResolvers } from '../documents.resolver.js';

// The resolver module pulls in the Green Invoice client, whose generated mesh artifacts only exist
// after `yarn build:tools`. Nothing here touches it.
vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

type Row = { file_url: string | null; image_url: string | null };
type Address = (row: Row) => string | null;

const TYPES = [
  'CreditInvoice',
  'Invoice',
  'InvoiceReceipt',
  'OtherDocument',
  'Proforma',
  'Receipt',
  'Unprocessed',
] as const;

describe.each(TYPES)('the addresses of the file of a document of type %s', type => {
  const { file, image } = documentsResolvers[type] as unknown as { file: Address; image: Address };
  const addresses = (row: Row) => [file(row), image(row)];

  it('are encrypted ones, also when they were recorded without', () => {
    expect(
      addresses({
        file_url: 'http://res.cloudinary.com/demo/image/upload/v1/abc.pdf',
        image_url: 'http://res.cloudinary.com/demo/image/upload/v1/abc.jpg',
      }),
    ).toEqual([
      'https://res.cloudinary.com/demo/image/upload/v1/abc.pdf',
      'https://res.cloudinary.com/demo/image/upload/v1/abc.jpg',
    ]);
  });

  it('are empty when it has no file', () => {
    expect(addresses({ file_url: null, image_url: null })).toEqual([null, null]);
  });
});
