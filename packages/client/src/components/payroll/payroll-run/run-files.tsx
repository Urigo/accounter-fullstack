import { useState, type ReactElement } from 'react';
import { FileCog, FileDown } from 'lucide-react';
import { toast } from 'sonner';
import { useClient } from 'urql';
import {
  PayrollFormKind,
  PayrollRunFilesDocument,
  PayrollRunStatus,
  type PayrollRunFileKind,
} from '../../../gql/graphql.js';
import {
  describePayrollError,
  downloadEncodedFile,
  RUN_FILE_LABELS,
  splitMonth,
  type PayrollMonth,
} from '../../../helpers/payroll.js';
import { useDownloadPayrollForm } from '../../../hooks/use-download-payroll-form.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { GenerateFilesDialog } from './generate-files-dialog.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollRunFiles($month: String!) {
    payrollRunFiles(month: $month) {
      id
      kind
      fileName
      mimeType
      encodedContent
    }
  }
`;

type Props = {
  month: PayrollMonth;
  run: {
    status: PayrollRunStatus;
    files: { id: string; kind: PayrollRunFileKind; fileName: string }[];
  } | null;
  /** the owner generates the files of a finalized run */
  isOwner: boolean;
  /** called after files were generated */
  onChange: () => void;
};

/** Files generated from the run (MASAV, pension, Bituach Leumi) and the Form 102 PDF. */
export function RunFiles({ month, run, isOwner, onChange }: Props): ReactElement {
  const client = useClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const finalized = run?.status === PayrollRunStatus.Finalized;
  const { downloading, downloadForm } = useDownloadPayrollForm();
  const [year, monthNumber] = splitMonth(month);

  const download = async (fileId: string): Promise<void> => {
    setBusy(fileId);
    try {
      // The contents come with a separate request: the run itself is read without them.
      const result = await client
        .query(PayrollRunFilesDocument, { month }, { requestPolicy: 'network-only' })
        .toPromise();
      const file = result.data?.payrollRunFiles.find(candidate => candidate.id === fileId);
      if (!file || !downloadEncodedFile(file)) {
        toast.error(t('Could not download the file'), {
          description: result.error
            ? describePayrollError(result.error).message
            : t('File not found'),
        });
      }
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
        {run === null ? (
          <p className="text-gray-500">{t('Files are generated once a run is created.')}</p>
        ) : run.files.length === 0 ? (
          <p className="text-gray-500">
            {finalized
              ? t('No files generated for this run yet.')
              : t('Files are generated when the run is finalized.')}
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
        {isOwner && finalized && (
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
