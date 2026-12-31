import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { GreenInvoiceClientProvider } from '../../app-providers/green-invoice-client.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import {
  GREEN_INVOICE_SEARCH_MAX_PAGES,
  primeGreenInvoiceDocumentsOfBusiness,
} from './prime-green-invoice-documents.helper.js';

type Page = { items: { id: string }[]; pages: number };

function setup({
  issued,
  clientId = '6f0b8a3e-0d2c-4a51-9c7e-1b2d3e4f5a6b',
  pages,
}: {
  issued: Record<string, string | null>;
  clientId?: string | null;
  pages: Page[] | Error;
}) {
  const searchDocuments = vi.fn(async ({ input }: { input: { page: number } }) => {
    if (pages instanceof Error) {
      throw pages;
    }
    return pages[input.page - 1] ?? { items: [], pages: pages.length };
  });
  const loadMany = vi.fn(async (ids: readonly string[]) =>
    ids.map(id => (id in issued ? { id, external_id: issued[id] } : null)),
  );
  const loadClient = vi.fn(async () =>
    clientId ? { integrations: { greenInvoiceId: clientId } } : undefined,
  );
  const injector = {
    get: (token: unknown) => {
      if (token === IssuedDocumentsProvider) {
        return { getIssuedDocumentsByIdLoader: { loadMany } };
      }
      if (token === ClientsProvider) {
        return { getClientByIdLoader: { load: loadClient } };
      }
      if (token === GreenInvoiceClientProvider) {
        return { searchDocuments };
      }
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
  return { injector, searchDocuments, loadClient };
}

describe('primeGreenInvoiceDocumentsOfBusiness', () => {
  it("searches the business's Green Invoice client once when the first page has every document", async () => {
    const { injector, searchDocuments } = setup({
      issued: { d1: 'g1', d2: 'g2', d3: null },
      pages: [{ items: [{ id: 'g1' }, { id: 'g2' }, { id: 'g9' }], pages: 3 }],
    });
    await primeGreenInvoiceDocumentsOfBusiness(injector, 'b1', ['d1', 'd2', 'd3']);
    expect(searchDocuments).toHaveBeenCalledTimes(1);
    expect(searchDocuments.mock.calls[0]![0].input).toMatchObject({
      clientId: '6f0b8a3e-0d2c-4a51-9c7e-1b2d3e4f5a6b',
      page: 1,
    });
  });

  it('reads further pages until every document is found or the pages end', async () => {
    const { injector, searchDocuments } = setup({
      issued: { d1: 'g1', d2: 'g2' },
      pages: [
        { items: [{ id: 'g1' }], pages: 2 },
        { items: [{ id: 'g5' }], pages: 2 },
      ],
    });
    await primeGreenInvoiceDocumentsOfBusiness(injector, 'b1', ['d1', 'd2']);
    expect(searchDocuments).toHaveBeenCalledTimes(2);
  });

  it('stops at the page cap', async () => {
    const many = Array.from({ length: 20 }, () => ({ items: [{ id: 'other' }], pages: 20 }));
    const { injector, searchDocuments } = setup({ issued: { d1: 'g1', d2: 'g2' }, pages: many });
    await primeGreenInvoiceDocumentsOfBusiness(injector, 'b1', ['d1', 'd2']);
    expect(searchDocuments).toHaveBeenCalledTimes(GREEN_INVOICE_SEARCH_MAX_PAGES);
  });

  it('does not search for fewer than two issued documents', async () => {
    const { injector, searchDocuments, loadClient } = setup({
      issued: { d1: 'g1', d2: null },
      pages: [],
    });
    await primeGreenInvoiceDocumentsOfBusiness(injector, 'b1', ['d1', 'd2']);
    expect(loadClient).not.toHaveBeenCalled();
    expect(searchDocuments).not.toHaveBeenCalled();
  });

  it('does not search when the business has no Green Invoice client', async () => {
    const { injector, searchDocuments } = setup({
      issued: { d1: 'g1', d2: 'g2' },
      clientId: null,
      pages: [],
    });
    await primeGreenInvoiceDocumentsOfBusiness(injector, 'b1', ['d1', 'd2']);
    expect(searchDocuments).not.toHaveBeenCalled();
  });

  it('swallows a search failure, leaving the documents to load one by one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { injector } = setup({ issued: { d1: 'g1', d2: 'g2' }, pages: new Error('down') });
    await expect(
      primeGreenInvoiceDocumentsOfBusiness(injector, 'b1', ['d1', 'd2']),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
