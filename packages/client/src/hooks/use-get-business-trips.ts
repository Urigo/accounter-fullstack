import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type {
  UseGetBusinessTripsQuery,
  UseGetBusinessTripsQuery$data,
} from '../relay/__generated__/UseGetBusinessTripsQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetBusinessTripsQuery {
    allBusinessTrips {
      id
      name
      attendees {
        id
        name
      }
    }
  }
`;

type BusinessTrips = Array<UseGetBusinessTripsQuery$data['allBusinessTrips'][number]>;

type UseGetBusinessTrips = {
  fetching: boolean;
  refresh: () => void;
  businessTrips: BusinessTrips;
  selectableBusinessTrips: Array<{ value: string; label: string }>;
  /** Everyone who went on one of the trips, by name. */
  selectableTravellers: Array<{ value: string; label: string }>;
};

/** `pause` skips the request until it is false, for a caller that needs the list only sometimes. */
export const useGetBusinessTrips = ({
  pause = false,
}: { pause?: boolean } = {}): UseGetBusinessTrips => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetBusinessTripsQuery>(
    query,
    {},
    { pause },
  );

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

  const selectableTravellers = useMemo(() => {
    const travellers = new Map(
      businessTrips.flatMap(trip => trip.attendees.map(({ id, name }) => [id, name])),
    );
    return [...travellers]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [businessTrips]);

  return {
    fetching,
    refresh,
    businessTrips,
    selectableBusinessTrips,
    selectableTravellers,
  };
};
