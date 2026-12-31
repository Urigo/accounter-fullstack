import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseTripPeopleQuery } from '../relay/__generated__/UseTripPeopleQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useGetBusinesses } from './use-get-businesses.js';

const query = graphql`
  query UseTripPeopleQuery {
    expenseEmployees {
      id
      name
    }
  }
`;

type Person = { value: string; label: string; description?: string };

/**
 * Who can travel: the people of the business first, marked as such, and after them every other
 * business, because a contractor travels too.
 */
export function useTripPeople(): { people: Person[]; fetching: boolean } {
  const [{ data, fetching }] = useLookupQuery<UseTripPeopleQuery>(query, {});
  const { selectableBusinesses, fetching: fetchingBusinesses } = useGetBusinesses();

  const people = useMemo(() => {
    const employees = data?.expenseEmployees ?? [];
    const ids = new Set(employees.map(({ id }) => id));
    return [
      ...employees.map(({ id, name }) => ({ value: id, label: name, description: t('Employee') })),
      ...selectableBusinesses.filter(({ value }) => !ids.has(value)),
    ];
  }, [data, selectableBusinesses]);

  return { people, fetching: fetching || fetchingBusinesses };
}
