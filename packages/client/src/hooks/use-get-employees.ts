import { useContext, useMemo } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import { UserContext } from '../providers/user-context.js';
import type {
  UseGetEmployeesQuery,
  UseGetEmployeesQuery$data,
} from '../relay/__generated__/UseGetEmployeesQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetEmployeesQuery($employerId: UUID!) {
    employeesByEmployerId(employerId: $employerId) {
      id
      name
    }
  }
`;

type Employee = UseGetEmployeesQuery$data['employeesByEmployerId'][number];

type UseGetEmployees = {
  fetching: boolean;
  /** by name */
  employees: Employee[];
};

/** Everyone the user's admin business has employed: those a salary record can be of. */
export const useGetEmployees = (): UseGetEmployees => {
  const { userContext } = useContext(UserContext);
  const employerId = userContext?.context.adminBusinessId;
  const [{ data, fetching, error }] = useLookupQuery<UseGetEmployeesQuery>(
    query,
    { employerId: employerId ?? '' },
    { pause: !employerId },
  );

  useQueryErrorToast(error, t('employees'));

  const employees = useMemo(
    () => (data?.employeesByEmployerId ?? []).toSorted((a, b) => a.name.localeCompare(b.name)),
    [data],
  );

  return { fetching, employees };
};
