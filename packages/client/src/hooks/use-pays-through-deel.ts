import { useContext, useEffect, useState } from 'react';
import { graphql } from 'react-relay';
import { ProviderKey } from '../gql/schema-types.js';
import { UserContext } from '../providers/user-context.js';
import type { UsePaysThroughDeelQuery } from '../relay/__generated__/UsePaysThroughDeelQuery.graphql.js';
import { fetchOfBusiness } from '../relay/fetch-of-business.js';

const providersQuery = graphql`
  query UsePaysThroughDeelQuery {
    providerCredentials {
      provider
    }
  }
`;

/**
 * Whether a business in the active scope has Deel connected. Only an owner may read that, so
 * businesses the user does not own are not asked about; until the answer arrives it is false.
 * Nothing is asked before `enabled`, so that a page load does not carry the request.
 */
export function usePaysThroughDeel(enabled: boolean): boolean {
  const { userContext } = useContext(UserContext);
  const [businessWithDeel, setBusinessWithDeel] = useState<string | null>(null);

  const scope = userContext?.context.activeReadScope ?? [];
  const ownedInScope = (userContext?.context.memberships ?? [])
    .filter(({ businessId, role }) => role === 'business_owner' && scope.includes(businessId))
    .map(({ businessId }) => businessId);
  const ownedKey = ownedInScope.join(',');

  useEffect(() => {
    if (!enabled || !ownedKey) {
      return;
    }
    let cancelled = false;
    void (async () => {
      // The server answers for one business per request. One at a time: the first with Deel is enough.
      for (const businessId of ownedKey.split(',')) {
        const data = await fetchOfBusiness<UsePaysThroughDeelQuery>(
          providersQuery,
          {},
          businessId,
        ).catch(() => null);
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
  }, [enabled, ownedKey]);

  // Checked against the scope, so an answer for an earlier one is not shown
  return businessWithDeel !== null && ownedInScope.includes(businessWithDeel);
}
