import { useEffect, useMemo } from 'react';
import { graphql } from 'react-relay';
import type { UseMyMembershipsQuery } from '../relay/__generated__/UseMyMembershipsQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

const query = graphql`
  query UseMyMembershipsQuery {
    myMemberships {
      id
      businessId
      businessName
    }
  }
`;

export type MyMembership = {
  businessId: string;
  businessName?: string | null;
};

type UseMyMemberships = {
  fetching: boolean;
  memberships: MyMembership[];
};

/**
 * The caller's business memberships, fetched *without* the `x-business-scope`
 * header.
 *
 * Scoping this query would be circular: its result is the list a user picks
 * from to change the scope, so narrowing it by the current scope hides the
 * other businesses' names behind bare UUIDs and strands the user in whatever
 * scope they chose. `unscoped` is what exempts it.
 *
 * Errors are logged, never toasted: this is background enrichment behind a
 * dropdown, and `myMemberships` is role-gated, so a caller outside the gate
 * would otherwise raise an error toast every time the menu opens. Callers get
 * an empty list and fall back.
 */
export const useMyMemberships = ({ pause = false }: { pause?: boolean } = {}): UseMyMemberships => {
  const [{ data, fetching, error }] = useSectionQuery<UseMyMembershipsQuery>(
    query,
    {},
    { pause, unscoped: true, quiet: true },
  );

  useEffect(() => {
    if (error) {
      console.error(`Error fetching memberships: ${error}`);
    }
  }, [error]);

  const memberships = useMemo(
    () =>
      (data?.myMemberships ?? [])
        .slice()
        .sort((a, b) =>
          (a.businessName ?? a.businessId).localeCompare(b.businessName ?? b.businessId),
        ),
    [data],
  );

  return { fetching, memberships };
};
