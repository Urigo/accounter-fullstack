import { useCallback, useState } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { describePayrollError, downloadEncodedFile } from '../helpers/payroll.js';
import { t } from '../i18n/index.js';
import type { UseDownloadPayrollForm126FileQuery } from '../relay/__generated__/UseDownloadPayrollForm126FileQuery.graphql.js';
import type { UseDownloadPayrollFormQuery } from '../relay/__generated__/UseDownloadPayrollFormQuery.graphql.js';
import { fetchCompleteAnswer } from '../relay/fetch-complete-answer.js';

const payrollFormQuery = graphql`
  query UseDownloadPayrollFormQuery(
    $workerId: UUID
    $form: PayrollFormKind!
    $year: Int!
    $month: Int
  ) {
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
  downloadForm: (variables: UseDownloadPayrollFormQuery['variables']) => Promise<boolean>;
} {
  const [downloading, setDownloading] = useState(false);

  const downloadForm = useCallback(
    async (variables: UseDownloadPayrollFormQuery['variables']): Promise<boolean> => {
      const id = `payrollForm-${variables.form}-${variables.workerId ?? ''}-${variables.year}-${variables.month ?? ''}`;
      setDownloading(true);
      toast.loading(t('Preparing the form'), { id });
      try {
        const { payrollForm } = await fetchCompleteAnswer<UseDownloadPayrollFormQuery>(
          payrollFormQuery,
          variables,
        );
        downloadEncodedFile(payrollForm);
        toast.success(t('Downloaded'), { id, description: payrollForm.fileName });
        return true;
      } catch (error) {
        toast.error(t('Could not download the form'), {
          id,
          description: describePayrollError(error).message,
          duration: 100_000,
          closeButton: true,
        });
        return false;
      } finally {
        setDownloading(false);
      }
    },
    [],
  );

  return { downloading, downloadForm };
}

const payrollForm126FileQuery = graphql`
  query UseDownloadPayrollForm126FileQuery($year: Int!) {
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
  const [downloading, setDownloading] = useState(false);

  const downloadForm126File = useCallback(async (year: number): Promise<boolean> => {
    const id = `payrollForm126File-${year}`;
    setDownloading(true);
    toast.loading(t('Preparing the Form 126 file'), { id });
    try {
      const { payrollForm126File } = await fetchCompleteAnswer<UseDownloadPayrollForm126FileQuery>(
        payrollForm126FileQuery,
        { year },
      );
      downloadEncodedFile(payrollForm126File);
      toast.success(t('Downloaded'), { id, description: payrollForm126File.fileName });
      return true;
    } catch (error) {
      toast.error(t('Could not download the Form 126 file'), {
        id,
        description: describePayrollError(error).message,
        duration: 100_000,
        closeButton: true,
      });
      return false;
    } finally {
      setDownloading(false);
    }
  }, []);

  return { downloading, downloadForm126File };
}
