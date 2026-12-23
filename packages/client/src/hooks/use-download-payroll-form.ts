import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { useClient } from 'urql';
import {
  PayrollForm126FileDocument,
  PayrollFormDocument,
  type PayrollFormQueryVariables,
} from '../gql/graphql.js';
import { describePayrollError, downloadEncodedFile } from '../helpers/payroll.js';
import { t } from '../i18n/index.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollForm($workerId: UUID, $form: PayrollFormKind!, $year: Int!, $month: Int) {
    payrollForm(workerId: $workerId, form: $form, year: $year, month: $month) {
      id
      fileName
      mimeType
      encodedContent
    }
  }
`;

/**
 * Downloads a payroll form (Form 101, 106, 102, 126 or a payslip) as a PDF. The form is generated
 * on request, so it is fetched when asked for rather than with the screen.
 */
export function useDownloadPayrollForm(): {
  downloading: boolean;
  downloadForm: (variables: PayrollFormQueryVariables) => Promise<boolean>;
} {
  const client = useClient();
  const [downloading, setDownloading] = useState(false);

  const downloadForm = useCallback(
    async (variables: PayrollFormQueryVariables): Promise<boolean> => {
      const id = `payrollForm-${variables.form}-${variables.workerId ?? ''}-${variables.year}-${variables.month ?? ''}`;
      setDownloading(true);
      toast.loading(t('Preparing the form'), { id });
      try {
        const result = await client
          .query(PayrollFormDocument, variables, { requestPolicy: 'network-only' })
          .toPromise();
        if (result.error || !result.data) {
          const { message } = describePayrollError(result.error);
          toast.error(t('Could not download the form'), {
            id,
            description: message,
            duration: 100_000,
            closeButton: true,
          });
          return false;
        }
        downloadEncodedFile(result.data.payrollForm);
        toast.success(t('Downloaded'), { id, description: result.data.payrollForm.fileName });
        return true;
      } finally {
        setDownloading(false);
      }
    },
    [client],
  );

  return { downloading, downloadForm };
}

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollForm126File($year: Int!) {
    payrollForm126File(year: $year) {
      id
      fileName
      mimeType
      encodedContent
    }
  }
`;

/**
 * Downloads the annual Form 126 file of a tax year: the fixed-width text file the Tax Authority
 * takes, built from the year's finalized payslips.
 */
export function useDownloadForm126File(): {
  downloading: boolean;
  downloadForm126File: (year: number) => Promise<boolean>;
} {
  const client = useClient();
  const [downloading, setDownloading] = useState(false);

  const downloadForm126File = useCallback(
    async (year: number): Promise<boolean> => {
      const id = `payrollForm126File-${year}`;
      setDownloading(true);
      toast.loading(t('Preparing the Form 126 file'), { id });
      try {
        const result = await client
          .query(PayrollForm126FileDocument, { year }, { requestPolicy: 'network-only' })
          .toPromise();
        if (result.error || !result.data) {
          const { message } = describePayrollError(result.error);
          toast.error(t('Could not download the Form 126 file'), {
            id,
            description: message,
            duration: 100_000,
            closeButton: true,
          });
          return false;
        }
        downloadEncodedFile(result.data.payrollForm126File);
        toast.success(t('Downloaded'), {
          id,
          description: result.data.payrollForm126File.fileName,
        });
        return true;
      } finally {
        setDownloading(false);
      }
    },
    [client],
  );

  return { downloading, downloadForm126File };
}
