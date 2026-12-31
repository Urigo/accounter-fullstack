import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { documentsIssuingResolvers } from '../documents-issuing.resolver.js';

/**
 * `Client.defaultDocumentVatType` is what the Issue Document form applies when a client is picked.
 * It must agree with the VAT type the drafts deduce (`deduceVatTypeFromBusiness`): a client abroad
 * gets EXEMPT, so the invoicing provider does not add local VAT to its invoice.
 */

// The resolver module pulls in the Green Invoice client, whose generated mesh artifacts only exist
// after `yarn build:tools`. This field never calls it.
vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

const CLIENT_ID = 'cb000000-0000-4000-8000-000000000001';

function contextWithBusiness(business: { country: string; exempt_dealer: boolean } | undefined) {
  const injector = {
    get: (token: unknown) => {
      if (token === AdminContextProvider) {
        return { getVerifiedAdminContext: vi.fn().mockResolvedValue({ locality: 'ISR' }) };
      }
      if (token === BusinessesProvider) {
        return { getBusinessByIdLoader: { load: vi.fn().mockResolvedValue(business) } };
      }
      throw new Error(`unexpected provider ${String(token)}`);
    },
  } as unknown as Injector;
  return { injector } as unknown as GraphQLModules.Context;
}

async function resolveVatType(business: { country: string; exempt_dealer: boolean } | undefined) {
  const clientResolvers = documentsIssuingResolvers.Client as {
    defaultDocumentVatType: (
      parent: unknown,
      args: unknown,
      context: GraphQLModules.Context,
    ) => Promise<string>;
  };
  return clientResolvers.defaultDocumentVatType(
    { business_id: CLIENT_ID },
    {},
    contextWithBusiness(business),
  );
}

describe('Client.defaultDocumentVatType', () => {
  it('is EXEMPT for a client abroad', async () => {
    await expect(resolveVatType({ country: 'DEU', exempt_dealer: false })).resolves.toBe('EXEMPT');
  });

  it('is MIXED for a local client that charges VAT', async () => {
    await expect(resolveVatType({ country: 'ISR', exempt_dealer: false })).resolves.toBe('MIXED');
  });

  it('is EXEMPT for a local exempt dealer', async () => {
    await expect(resolveVatType({ country: 'ISR', exempt_dealer: true })).resolves.toBe('EXEMPT');
  });

  it('falls back to DEFAULT when the business is not found', async () => {
    await expect(resolveVatType(undefined)).resolves.toBe('DEFAULT');
  });
});
