import { useContext, useEffect, useState } from 'react';
import { useClient } from 'urql';
import { ProviderKey, ProvidersInUseDocument } from '../gql/graphql.js';
import { UserContext } from '../providers/index.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../providers/urql-error-handler.js';
import { operationContextForBusiness } from '../providers/urql.js';
import { useAfterPageLoad } from './use-after-page-load.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ProvidersInUse {
    providerCredentials {
      id
      provider
    }
  }
`;

/**
 * Whether a business in the active scope has Deel connected. Only an owner may read that, so
 * businesses the user does not own are not asked about; until the answer arrives it is false.
 */
export function usePaysThroughDeel(): boolean {
  const client = useClient();
  const { userContext } = useContext(UserContext);
  const afterPageLoad = useAfterPageLoad();
  const [businessWithDeel, setBusinessWithDeel] = useState<string | null>(null);

  const scope = userContext?.context.activeReadScope ?? [];
  const ownedInScope = (userContext?.context.memberships ?? [])
    .filter(({ businessId, role }) => role === 'business_owner' && scope.includes(businessId))
    .map(({ businessId }) => businessId);
  const ownedKey = ownedInScope.join(',');

  useEffect(() => {
    if (!afterPageLoad || !ownedKey) {
      return;
    }
    let cancelled = false;
    void (async () => {
      // The server answers for one business per request. One at a time, because urql takes requests
      // that differ only in their business for the same one while they are in flight.
      for (const businessId of ownedKey.split(',')) {
        const { data } = await client
          .query(
            ProvidersInUseDocument,
            {},
            { ...SUPPRESS_ERROR_TOAST_CONTEXT, ...operationContextForBusiness(businessId) },
          )
          .toPromise();
        if (cancelled) {
          return;
        }
        if (data?.providerCredentials.some(({ provider }) => provider === ProviderKey.Deel)) {
          setBusinessWithDeel(businessId);
          return;
        }
      }
      setBusinessWithDeel(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [afterPageLoad, client, ownedKey]);

  // Checked against the scope, so an answer for an earlier one is not shown
  return businessWithDeel !== null && ownedInScope.includes(businessWithDeel);
}
