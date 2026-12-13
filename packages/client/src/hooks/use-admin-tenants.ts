import { useCallback } from 'react';
import { useQuery, type CombinedError } from 'urql';
import { AdminTenantsDocument, type AdminTenantsQuery } from '../gql/graphql.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AdminTenants {
    adminTenants {
      id
      name
      countryCode
      registrationDate
      createdAt
      memberCount
      pendingInvitationCount
      viewerIsMember
      latestInvitation {
        id
        email
        roleId
        status
        createdAt
        expiresAt
      }
    }
  }
`;

export type AdminTenant = AdminTenantsQuery['adminTenants'][number];

type UseAdminTenants = {
  fetching: boolean;
  error: CombinedError | undefined;
  tenants: AdminTenant[];
  /** Reads the list again from the server, e.g. after a tenant was created. */
  refresh: () => void;
};

/** Every tenant on the platform. Super-admin only: the server refuses anyone else. */
export const useAdminTenants = (options?: { pause?: boolean }): UseAdminTenants => {
  const [{ data, fetching, error }, reexecute] = useQuery({
    query: AdminTenantsDocument,
    pause: options?.pause ?? false,
  });

  const refresh = useCallback(() => reexecute({ requestPolicy: 'network-only' }), [reexecute]);

  return { fetching, error, tenants: data?.adminTenants ?? [], refresh };
};
