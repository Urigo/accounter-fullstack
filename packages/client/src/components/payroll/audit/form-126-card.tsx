import { useState, type ReactElement } from 'react';
import { AlertTriangle, ExternalLink, FileDown } from 'lucide-react';
import { PayrollForm126Report, PayrollFormKind } from '../../../gql/schema-types.js';
import {
  useDownloadForm126File,
  useDownloadPayrollForm,
} from '../../../hooks/use-download-payroll-form.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { YearStepper } from '../period-pickers.js';

const REPORTS = [
  PayrollForm126Report.Annual,
  PayrollForm126Report.BituachLeumiYear,
  PayrollForm126Report.BituachLeumiHalfYear,
] as const;

const reportLabel = (report: PayrollForm126Report): string => {
  switch (report) {
    case PayrollForm126Report.Annual:
      return t('Final report of the year, by April 30');
    case PayrollForm126Report.BituachLeumiYear:
      return t('Bituach Leumi: whole year, by January 18');
    case PayrollForm126Report.BituachLeumiHalfYear:
      return t('Bituach Leumi: January to June, by July 18');
  }
};

/** Where the owner sends the file: Accounter only makes it. */
const TAX_AUTHORITY_UPLOAD = 'https://www.gov.il/he/service/report126';
const BITUACH_LEUMI_UPLOAD = 'https://b2b.btl.gov.il/BTL.ILG.Payments/F126Info.aspx';

function UploadLink({ href, children }: { href: string; children: string }): ReactElement {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-blue-700 underline"
    >
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

/** The employer's annual report of a tax year: the file for both authorities and its summary. */
export function Form126Card({ initialYear }: { initialYear: number }): ReactElement {
  const [year, setYear] = useState(initialYear);
  const [report, setReport] = useState<PayrollForm126Report>(PayrollForm126Report.Annual);
  const [correction, setCorrection] = useState(false);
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
        <Select value={report} onValueChange={value => setReport(value as PayrollForm126Report)}>
          <SelectTrigger className="w-80" aria-label={t('Report')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORTS.map(value => (
              <SelectItem key={value} value={value}>
                {reportLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Label className="flex items-center gap-2 font-normal">
          <Checkbox
            checked={correction}
            onCheckedChange={checked => setCorrection(checked === true)}
          />
          {t('Corrects a report that was already sent')}
        </Label>
        <Button
          variant="outline"
          disabled={fileDownloading}
          onClick={() => show(downloadForm126File({ year, report, correction }))}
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
        <div className="flex basis-full flex-wrap gap-x-4 gap-y-1 text-gray-500">
          <span>
            {t(
              'From the finalized payslips and salary records. Accounter does not send the report: upload the file yourself.',
            )}
          </span>
          {report === PayrollForm126Report.Annual && (
            <UploadLink href={TAX_AUTHORITY_UPLOAD}>{t('Tax Authority upload page')}</UploadLink>
          )}
          <UploadLink href={BITUACH_LEUMI_UPLOAD}>{t('Bituach Leumi upload page')}</UploadLink>
        </div>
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
