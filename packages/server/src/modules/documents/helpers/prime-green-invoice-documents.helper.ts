import type { Injector } from 'graphql-modules';
import { GreenInvoiceClientProvider } from '../../app-providers/green-invoice-client.js';
import { parseStoredClientIntegrations } from '../../financial-entities/helpers/clients.helper.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';

/** Documents per Green Invoice search request (the API's largest page). */
export const GREEN_INVOICE_SEARCH_PAGE_SIZE = 100;
/** The most search pages read for one list, so a large client never costs more than this. */
export const GREEN_INVOICE_SEARCH_MAX_PAGES = 5;

/**
 * Loads the Green Invoice originals of a business's issued documents with a few client searches,
 * instead of one `getDocument` call per document.
 *
 * Each search result primes `GreenInvoiceClientProvider.documentLoader`, so the
 * `IssuedDocumentInfo.originalDocument` resolvers that follow read from it. Anything this misses
 * (a search error, a document of another client, more pages than the cap) is still loaded one by
 * one by the loader, as before: the helper only ever saves requests, it never changes a result.
 */
export async function primeGreenInvoiceDocumentsOfBusiness(
  injector: Injector,
  businessId: string,
  documentIds: readonly string[],
): Promise<void> {
  if (documentIds.length < 2) {
    return;
  }
  try {
    const issued = await injector
      .get(IssuedDocumentsProvider)
      .getIssuedDocumentsByIdLoader.loadMany(documentIds);
    const wanted = new Set(
      issued
        .map(doc => (doc && !(doc instanceof Error) ? doc.external_id : null))
        .filter((id): id is string => !!id),
    );
    // One document is no cheaper to search for than to load by id.
    if (wanted.size < 2) {
      return;
    }
    const client = await injector.get(ClientsProvider).getClientByIdLoader.load(businessId);
    const clientId = client
      ? parseStoredClientIntegrations(client.integrations).greenInvoiceId
      : undefined;
    if (!clientId) {
      return;
    }

    const greenInvoice = injector.get(GreenInvoiceClientProvider);
    for (let page = 1; page <= GREEN_INVOICE_SEARCH_MAX_PAGES && wanted.size > 0; page++) {
      const result = await greenInvoice.searchDocuments({
        input: { clientId, page, pageSize: GREEN_INVOICE_SEARCH_PAGE_SIZE, sort: 'documentDate' },
      });
      for (const doc of result?.items ?? []) {
        if (doc) {
          wanted.delete(doc.id);
        }
      }
      if (!result?.items?.length || page >= (result.pages ?? 0)) {
        break;
      }
    }
  } catch (error) {
    // The per-document loads after this still work; only the saving is lost.
    console.warn('Could not batch the Green Invoice documents of a business:', error);
  }
}
