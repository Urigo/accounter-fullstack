import { useState, type ReactElement } from 'react';
import { AlertTriangle, FileDown } from 'lucide-react';
import { PayrollFormKind } from '../../../gql/schema-types.js';
import {
  useDownloadForm126File,
  useDownloadPayrollForm,
} from '../../../hooks/use-download-payroll-form.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { YearStepper } from '../period-pickers.js';

/** The employer's annual report of a tax year: the file for the Tax Authority and its summary. */
export function Form126Card({ initialYear }: { initialYear: number }): ReactElement {
  const [year, setYear] = useState(initialYear);
  const { downloading: fileDownloading, downloadForm126File } = useDownloadForm126File();
  const { downloading: pdfDownloading, downloadForm } = useDownloadPayrollForm();
  /** What the last downloaded report could not fill, and the year it is of. */
  const [downloaded, setDownloaded] = useState<{ year: number; warnings: readonly string[] }>();
  const warnings = downloaded?.year === year ? downloaded.warnings : [];

  const show = async (download: Promise<readonly string[] | null>): Promise<void> => {
    setDownloaded(undefined);
    setDownloaded({ year, warnings: (await download) ?? [] });
  };

  return (
    <Card data-testid="form-126">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t('Annual report (Form 126)')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3 text-sm">
        <YearStepper year={year} onChange={setYear} />
        <Button
          variant="outline"
          disabled={fileDownloading}
          onClick={() => show(downloadForm126File(year))}
        >
          <FileDown className="size-4" />
          {t('Form 126 file')}
        </Button>
        <Button
          variant="outline"
          disabled={pdfDownloading}
          onClick={() => show(downloadForm({ form: PayrollFormKind.Form_126, year }))}
        >
          <FileDown className="size-4" />
          {t('Summary (PDF)')}
        </Button>
        <span className="text-gray-500">
          {t('From the year’s finalized payslips and salary records.')}
        </span>
        {warnings.length > 0 && (
          <div
            data-testid="form-126-warnings"
            className="basis-full rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900"
          >
            <p className="font-medium">{t('Check these before sending the report:')}</p>
            <ul className="mt-1 flex flex-col gap-1">
              {warnings.map(warning => (
                <li key={warning} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  {serverText(warning)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
