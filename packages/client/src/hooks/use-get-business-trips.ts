import { useMemo } from 'react';
import { useQuery } from 'urql';
import { AllBusinessTripsDocument, type AllBusinessTripsQuery } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

type BusinessTrips = Array<NonNullable<AllBusinessTripsQuery['allBusinessTrips']>[number]>;

type UseGetBusinessTrips = {
  fetching: boolean;
  refresh: () => void;
  businessTrips: BusinessTrips;
  selectableBusinessTrips: Array<{ value: string; label: string }>;
};

/** `pause` skips the request until it is false, for a caller that needs the list only sometimes. */
export const useGetBusinessTrips = ({
  pause = false,
}: { pause?: boolean } = {}): UseGetBusinessTrips => {
  const [{ data, fetching, error }, fetch] = useQuery({
    query: AllBusinessTripsDocument,
    pause,
  });

  useQueryErrorToast(error, t('business trips'));

  const businessTrips = useMemo(() => {
    return [...(data?.allBusinessTrips ?? [])].sort((a, b) => (a.name > b.name ? 1 : -1));
  }, [data]);

  const selectableBusinessTrips = useMemo(() => {
    return businessTrips.map(entity => ({
      value: entity.id,
      label: entity.name,
    }));
  }, [businessTrips]);

  return {
    fetching,
    refresh: () => fetch(),
    businessTrips,
    selectableBusinessTrips,
  };
};
