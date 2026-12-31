import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateOrInsertSalaryRecordsMutation } from '../relay/__generated__/UseUpdateOrInsertSalaryRecordsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateOrInsertSalaryRecordsMutation> = graphql`
  mutation UseUpdateOrInsertSalaryRecordsMutation($salaryRecords: [SalaryRecordInput!]!) {
    insertOrUpdateSalaryRecords(salaryRecords: $salaryRecords) {
      __typename
      ... on InsertSalaryRecordsSuccessfulResult {
        salaryRecords {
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

type UseUpdateOrInsertSalaryRecords = {
  fetching: boolean;
  updateOrInsertSalaryRecords: (
    variables: UseUpdateOrInsertSalaryRecordsMutation['variables'],
  ) => Promise<
    readonly { readonly month: string; readonly employee?: { readonly id: string } | null }[]
  >;
};

const NOTIFICATION_ID = 'insertOrUpdateSalaryRecords';

export const useUpdateOrInsertSalaryRecords = (): UseUpdateOrInsertSalaryRecords => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating Salary Records'),
    errorMessage: t('Error updating salary records'),
    commonErrorPath: 'insertOrUpdateSalaryRecords',
    select: data => data.insertOrUpdateSalaryRecords.salaryRecords,
    successToast: { description: t('Salary records were updated') },
  });

  const updateOrInsertSalaryRecords = useCallback(
    async (variables: UseUpdateOrInsertSalaryRecordsMutation['variables']) =>
      (await execute(variables)) ?? [],
    [execute],
  );

  return {
    fetching,
    updateOrInsertSalaryRecords,
  };
};
