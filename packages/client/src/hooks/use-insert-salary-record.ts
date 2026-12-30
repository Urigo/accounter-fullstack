import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { t } from '../i18n/index.js';
import type { UseInsertSalaryRecordMutation } from '../relay/__generated__/UseInsertSalaryRecordMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertSalaryRecordMutation> = graphql`
  mutation UseInsertSalaryRecordMutation($salaryRecords: [SalaryRecordInput!]!) {
    insertSalaryRecords(salaryRecords: $salaryRecords) {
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

type SalaryRecord = Extract<
  UseInsertSalaryRecordMutation['response']['insertSalaryRecords'],
  { __typename: 'InsertSalaryRecordsSuccessfulResult' }
>['salaryRecords'][0];

type UseInsertSalaryRecord = {
  fetching: boolean;
  insertSalaryRecord: (
    variables: UseInsertSalaryRecordMutation['variables'],
  ) => Promise<SalaryRecord | void>;
};

const NOTIFICATION_ID = 'insertSalaryRecords';

/** The single record being inserted, or `undefined` when the input can't produce one. */
const firstSalaryRecord = (variables: UseInsertSalaryRecordMutation['variables']) =>
  Array.isArray(variables.salaryRecords) ? variables.salaryRecords[0] : variables.salaryRecords;

export const useInsertSalaryRecord = (): UseInsertSalaryRecord => {
  // TODO: add authentication
  // TODO: add local data insert method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding salary record'),
    errorMessage: variables => {
      const salaryRecord = firstSalaryRecord(variables);
      return t('Error adding salary record [{month}] employee [{employeeId}]', {
        month: String(salaryRecord?.month),
        employeeId: String(salaryRecord?.employeeId),
      });
    },
    commonErrorPath: 'insertSalaryRecords',
    select: data => data.insertSalaryRecords.salaryRecords[0],
    successToast: { description: t('Salary record was added') },
  });

  const insertSalaryRecord = useCallback(
    async (variables: UseInsertSalaryRecordMutation['variables']) => {
      // Guard before the mutation: the server would reject these anyway, and reporting them here
      // keeps the message specific about which field is missing.
      const rejectWith = (description: string) => {
        toast.error(t('Error'), {
          id: NOTIFICATION_ID,
          description,
          duration: 100_000,
          closeButton: true,
        });
        return void 0;
      };

      if (
        !variables.salaryRecords ||
        (Array.isArray(variables.salaryRecords) && variables.salaryRecords.length === 0)
      ) {
        return rejectWith(t('No salary records to insert'));
      }

      const salaryRecord = firstSalaryRecord(variables);
      if (
        // 0 is a month with no pay
        salaryRecord?.directPaymentAmount == null ||
        !salaryRecord?.employeeId ||
        !salaryRecord?.employer ||
        !salaryRecord?.month
      ) {
        return rejectWith(t('Missing required salary record fields'));
      }

      return execute(variables);
    },
    [execute],
  );

  return {
    fetching,
    insertSalaryRecord,
  };
};
