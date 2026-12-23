import { useMemo } from 'react';
import { useQuery } from 'urql';
import { AllAdminBusinessesDocument, type AllAdminBusinessesQuery } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllAdminBusinesses {
    allAdminBusinesses {
      id
      name
      governmentId
    }
  }
`;

export type AdminBusinesses = NonNullable<AllAdminBusinessesQuery['allAdminBusinesses']>;

type UseGetAdminBusinesses = {
  fetching: boolean;
  refresh: () => void;
  adminBusinesses: AdminBusinesses;
  selectableAdminBusinesses: Array<{ value: string; label: string }>;
  /**
   * The single business the caller may act as owner of, or null when there are
   * several (or none). An owner input with one option is not a choice — callers
   * pre-select this value and disable the input.
   */
  soleAdminBusinessId: string | null;
};

/** `pause` skips the request until it is false, for a caller that needs the list only sometimes. */
export const useGetAdminBusinesses = ({
  pause = false,
}: { pause?: boolean } = {}): UseGetAdminBusinesses => {
  const [{ data, fetching, error }, fetch] = useQuery({
    query: AllAdminBusinessesDocument,
    pause,
  });

  useQueryErrorToast(error, t('admin businesses'));

  const adminBusinesses = useMemo(() => {
    return data?.allAdminBusinesses?.slice().sort((a, b) => a.name.localeCompare(b.name)) ?? [];
  }, [data]);

  const selectableAdminBusinesses = useMemo(() => {
    return adminBusinesses.map(entity => ({
      value: entity.id,
      label: entity.name,
    }));
  }, [adminBusinesses]);

  const soleAdminBusinessId =
    selectableAdminBusinesses.length === 1 ? selectableAdminBusinesses[0].value : null;

  return {
    fetching,
    // Past the lookup cache (`lookupCacheExchange`): a refresh asks the server.
    refresh: () => fetch({ requestPolicy: 'network-only' }),
    adminBusinesses,
    selectableAdminBusinesses,
    soleAdminBusinessId,
  };
};
