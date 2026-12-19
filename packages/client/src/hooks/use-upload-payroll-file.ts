import { useCallback } from 'react';
import {
  UploadPayrollFileDocument,
  type UploadPayrollFileMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UploadPayrollFile($file: FileScalar!, $chargeId: UUID!) {
    # eslint-disable-next-line @graphql-eslint/no-deprecated -- legacy import kept for history
    insertSalaryRecordsFromFile(file: $file, chargeId: $chargeId)
  }
`;

type UseUploadPayrollFile = {
  fetching: boolean;
  uploadPayrollFile: (variables: UploadPayrollFileMutationVariables) => Promise<boolean>;
};

const NOTIFICATION_ID = 'insertSalaryRecordsFromFile';

export const useUploadPayrollFile = (): UseUploadPayrollFile => {
  // TODO: add authentication
  // TODO: add local data update method after upload

  const { fetching, execute } = useApiMutation({
    document: UploadPayrollFileDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Uploading payroll file'),
    errorMessage: variables =>
      t('Error uploading payroll file to charge ID [{chargeId}]', { chargeId: variables.chargeId }),
    commonErrorPath: 'insertSalaryRecordsFromFile',
    select: data => data.insertSalaryRecordsFromFile,
    successToast: { description: t('Payroll file added') },
  });

  const uploadPayrollFile = useCallback(
    async (variables: UploadPayrollFileMutationVariables) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    uploadPayrollFile,
  };
};
