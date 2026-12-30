import type { LoaderFunctionArgs } from 'react-router';
import { validateBusinessParams } from '../types.js';

export interface BusinessLedgerLoaderData {
  /** For the breadcrumb. Null when it could not be read; it never rejects. */
  businessName: Promise<string | null>;
}

/**
 * Reads the name of the business whose full-screen ledger opens. Only the breadcrumb shows it, so
 * the page does not wait for it, and a failure costs the name alone: the ledger reports its own.
 *
 * Relay is imported here, not with the router: the router is in the first chunk of every screen.
 */
export function businessLedgerLoader({ params }: LoaderFunctionArgs): BusinessLedgerLoaderData {
  const { businessId } = validateBusinessParams(params);
  return { businessName: readBusinessName(businessId).catch(() => null) };
}

async function readBusinessName(businessId: string): Promise<string | null> {
  const [{ default: businessNameQuery }, { fetchSectionQuery }, { QUIET_REQUEST }] =
    await Promise.all([
      import('../../relay/__generated__/BusinessNameQuery.graphql.js'),
      import('../../relay/section-query.js'),
      import('../../relay/network.js'),
    ]);
  const data = await fetchSectionQuery<
    import('../../relay/__generated__/BusinessNameQuery.graphql.js').BusinessNameQuery
  >(businessNameQuery, { businessId }, QUIET_REQUEST);
  return data?.financialEntity?.name ?? null;
}
