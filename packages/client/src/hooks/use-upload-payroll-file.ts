import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUploadPayrollFileMutation } from '../relay/__generated__/UseUploadPayrollFileMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { file: File | Blob; chargeId: string };

const mutation: MutationNode<WithVariables<UseUploadPayrollFileMutation, Variables>> = graphql`
  mutation UseUploadPayrollFileMutation($file: FileScalar!, $chargeId: UUID!) {
    # eslint-disable-next-line @graphql-eslint/no-deprecated -- legacy import kept for history
    insertSalaryRecordsFromFile(file: $file, chargeId: $chargeId)
  }
`;

type UseUploadPayrollFile = {
  fetching: boolean;
  uploadPayrollFile: (variables: Variables) => Promise<boolean>;
};

const NOTIFICATION_ID = 'insertSalaryRecordsFromFile';

export const useUploadPayrollFile = (): UseUploadPayrollFile => {
  // TODO: add authentication
  // TODO: add local data update method after upload

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Uploading payroll file'),
    errorMessage: variables =>
      t('Error uploading payroll file to charge ID [{chargeId}]', { chargeId: variables.chargeId }),
    commonErrorPath: 'insertSalaryRecordsFromFile',
    select: data => data.insertSalaryRecordsFromFile,
    successToast: { description: t('Payroll file added') },
  });

  const uploadPayrollFile = useCallback(
    async (variables: Variables) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    uploadPayrollFile,
  };
};
