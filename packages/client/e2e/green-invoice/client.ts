/**
 * What the server under test gets in place of `@accounter/green-invoice-graphql` (see
 * `register.ts`): the same package, but everything it sends goes to the stand-in the tests start
 * (`stand-in.ts`), and never to Green Invoice.
 */
import { createGreenInvoiceSdk as createSdk } from '@accounter/green-invoice-graphql';

export * from '@accounter/green-invoice-graphql';

export const createGreenInvoiceSdk: typeof createSdk = options =>
  createSdk({
    ...options,
    tokenCache: { getToken: async () => 'e2e', invalidate: () => {} },
    fetch: (address, init) => {
      const { pathname, search } = new URL(String(address));
      return fetch(new URL(pathname + search, process.env.E2E_GREEN_INVOICE_URL), init);
    },
  });
