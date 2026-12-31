import { useState } from 'react';
import type { PayrollFormKind } from '../gql/schema-types.js';
import { useDownloadPayrollForm } from './use-download-payroll-form.js';

/**
 * Downloads a worker's forms of the chosen year (Forms 101 and 106), and keeps what the last one
 * leaves out for the screen to show, as long as its year is the chosen one.
 */
export function useWorkerTaxForms({ workerId, year }: { workerId: string; year: number }): {
  downloading: boolean;
  /** as the server wrote them; empty when the form leaves nothing out, or did not download */
  warnings: readonly string[];
  downloadTaxForm: (form: PayrollFormKind) => Promise<void>;
} {
  const { downloading, downloadForm } = useDownloadPayrollForm();
  const [downloaded, setDownloaded] = useState<{ year: number; warnings: readonly string[] }>();

  const downloadTaxForm = async (form: PayrollFormKind): Promise<void> => {
    setDownloaded(undefined);
    const warnings = await downloadForm({ workerId, form, year });
    setDownloaded({ year, warnings: warnings ?? [] });
  };

  return {
    downloading,
    warnings: downloaded?.year === year ? downloaded.warnings : [],
    downloadTaxForm,
  };
}
