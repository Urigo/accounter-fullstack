import { useState, type ReactElement } from 'react';
import { FileCog, FileDown } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { toast } from 'sonner';
import { PayrollFormKind, PayrollRunStatus } from '../../../gql/schema-types.js';
import {
  describePayrollError,
  downloadEncodedFile,
  RUN_FILE_LABELS,
  splitMonth,
  type PayrollMonth,
} from '../../../helpers/payroll.js';
import { useDownloadPayrollForm } from '../../../hooks/use-download-payroll-form.js';
import { t } from '../../../i18n/index.js';
import type { RunFiles_run$key } from '../../../relay/__generated__/RunFiles_run.graphql.js';
import type { RunFilesQuery } from '../../../relay/__generated__/RunFilesQuery.graphql.js';
import { fetchCompleteAnswer } from '../../../relay/fetch-complete-answer.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { GenerateFilesDialog } from './generate-files-dialog.js';

const runFragment = graphql`
  fragment RunFiles_run on PayrollRun {
    status
    files {
      id
      kind
      fileName
    }
  }
`;

const filesQuery = graphql`
  query RunFilesQuery($month: String!) {
    payrollRunFiles(month: $month) {
      id
      fileName
      mimeType
      encodedContent
    }
  }
`;

type Props = {
  month: PayrollMonth;
  run: RunFiles_run$key | null;
  /** the owner generates the files, once the run is approved */
  isOwner: boolean;
  /** called after files were generated */
  onChange: () => void;
};

/** Files generated from the run (MASAV, pension, Bituach Leumi) and the Form 102 PDF. */
export function RunFiles({ month, run: runKey, isOwner, onChange }: Props): ReactElement {
  const run = useFragment(runFragment, runKey);
  const [busy, setBusy] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  // the salaries and the funds are paid, and reported, before the run is finalized
  const canGenerate =
    run?.status === PayrollRunStatus.Approved || run?.status === PayrollRunStatus.Finalized;
  const { downloading, downloadForm } = useDownloadPayrollForm();
  const [year, monthNumber] = splitMonth(month);

  const download = async (fileId: string): Promise<void> => {
    setBusy(fileId);
    try {
      // The contents come with a separate request: the run itself is read without them.
      const { payrollRunFiles } = await fetchCompleteAnswer<RunFilesQuery>(filesQuery, { month });
      const file = payrollRunFiles.find(candidate => candidate.id === fileId);
      if (!file || !downloadEncodedFile(file)) {
        toast.error(t('Could not download the file'), { description: t('File not found') });
      }
    } catch (error) {
      toast.error(t('Could not download the file'), {
        description: describePayrollError(error).message,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('Files')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {run == null ? (
          <p className="text-gray-500">{t('Files are generated once a run is created.')}</p>
        ) : run.files.length === 0 ? (
          <p className="text-gray-500">
            {canGenerate
              ? t('No files generated for this run yet.')
              : t('Files can be generated once the run is approved.')}
          </p>
        ) : (
          run.files.map(file => (
            <Button
              key={file.id}
              variant="outline"
              className="justify-start"
              disabled={busy === file.id}
              onClick={() => download(file.id)}
            >
              <FileDown className="size-4" />
              <span className="truncate">
                {RUN_FILE_LABELS[file.kind] ?? file.kind}
                <span className="ms-2 text-xs text-gray-500">{file.fileName}</span>
              </span>
            </Button>
          ))
        )}
        <Button
          variant="outline"
          className="justify-start"
          disabled={downloading}
          onClick={() => downloadForm({ form: PayrollFormKind.Form_102, year, month: monthNumber })}
        >
          <FileDown className="size-4" />
          {t('Form 102 (PDF)')}
        </Button>
        {isOwner && canGenerate && (
          <Button className="justify-start" onClick={() => setGenerating(true)}>
            <FileCog className="size-4" />
            {t('Generate files')}
          </Button>
        )}
        {generating && (
          <GenerateFilesDialog
            open={generating}
            onOpenChange={setGenerating}
            month={month}
            onGenerated={onChange}
          />
        )}
      </CardContent>
    </Card>
  );
}
