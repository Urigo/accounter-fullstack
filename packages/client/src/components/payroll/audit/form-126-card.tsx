import { useState, type ReactElement } from 'react';
import { FileDown } from 'lucide-react';
import { PayrollFormKind } from '../../../gql/schema-types.js';
import {
  useDownloadForm126File,
  useDownloadPayrollForm,
} from '../../../hooks/use-download-payroll-form.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { YearStepper } from '../period-pickers.js';

/** The employer's annual report of a tax year: the file for the Tax Authority and its summary. */
export function Form126Card({ initialYear }: { initialYear: number }): ReactElement {
  const [year, setYear] = useState(initialYear);
  const { downloading: fileDownloading, downloadForm126File } = useDownloadForm126File();
  const { downloading: pdfDownloading, downloadForm } = useDownloadPayrollForm();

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
          onClick={() => downloadForm126File(year)}
        >
          <FileDown className="size-4" />
          {t('Form 126 file')}
        </Button>
        <Button
          variant="outline"
          disabled={pdfDownloading}
          onClick={() => downloadForm({ form: PayrollFormKind.Form_126, year })}
        >
          <FileDown className="size-4" />
          {t('Summary (PDF)')}
        </Button>
        <span className="text-gray-500">{t('From the year’s finalized payslips.')}</span>
      </CardContent>
    </Card>
  );
}
