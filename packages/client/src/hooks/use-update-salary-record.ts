import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateSalaryRecordMutation } from '../relay/__generated__/UseUpdateSalaryRecordMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateSalaryRecordMutation> = graphql`
  mutation UseUpdateSalaryRecordMutation($salaryRecord: SalaryRecordEditInput!) {
    updateSalaryRecord(salaryRecord: $salaryRecord) {
      __typename
      ... on UpdateSalaryRecordSuccessfulResult {
        salaryRecord {
          month
          employee {
            id
          }
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type SalaryRecord = Extract<
  UseUpdateSalaryRecordMutation['response']['updateSalaryRecord'],
  { __typename: 'UpdateSalaryRecordSuccessfulResult' }
>['salaryRecord'];

type UseUpdateSalaryRecord = {
  fetching: boolean;
  updateSalaryRecord: (
    variables: UseUpdateSalaryRecordMutation['variables'],
  ) => Promise<SalaryRecord | void>;
};

const NOTIFICATION_ID = 'updateSalaryRecord';

export const useUpdateSalaryRecord = (): UseUpdateSalaryRecord => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating Salary Record'),
    errorMessage: ({ salaryRecord }) =>
      t('Error updating salary record [{month}] employee [{employeeId}]', {
        month: salaryRecord.month,
        employeeId: salaryRecord.employeeId,
      }),
    commonErrorPath: 'updateSalaryRecord',
    select: data => data.updateSalaryRecord.salaryRecord,
    successToast: { description: t('Salary record was updated') },
  });

  return {
    fetching,
    updateSalaryRecord: execute,
  };
};
