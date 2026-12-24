import { useCallback, useId, useState, type ReactElement } from 'react';
import { Download } from 'lucide-react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { base64ToBytes, downloadFile } from '../../../../helpers/files.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { t } from '../../../../i18n/index.js';
import type { DownloadButtonForm1214FileQuery } from '../../../../relay/__generated__/DownloadButtonForm1214FileQuery.graphql.js';
import { fetchCompleteAnswer } from '../../../../relay/fetch-complete-answer.js';
import { Button } from '../../../ui/button.js';
import { Spinner } from '../../../ui/spinner.js';

const downloadButtonForm1214FileQuery = graphql`
  query DownloadButtonForm1214FileQuery($year: Int!) {
    report1214(year: $year) {
      id
      file {
        id
        fileName
        encodedContent
      }
    }
  }
`;

type Props = {
  year: number;
  /**
   * Why the file cannot be downloaded now (e.g. the report has blocking validation errors); the
   * button is enabled when there is none.
   */
  disabledReason?: string;
};

/** Downloads the form 1214 file for upload to SHAAM (Windows-1255, as the server encoded it). */
export function Form1214DownloadButton({ year, disabledReason }: Props): ReactElement {
  const [fetching, setFetching] = useState(false);

  const download = useCallback(async () => {
    setFetching(true);
    try {
      // Asked for on each click: the file reflects the current books.
      const data = await fetchCompleteAnswer<DownloadButtonForm1214FileQuery>(
        downloadButtonForm1214FileQuery,
        { year },
      );
      const { file } = data.report1214;
      if (!file) {
        throw new Error(t('Failed to generate the 1214 file'));
      }
      downloadFile(
        new File([base64ToBytes(file.encodedContent)], file.fileName, {
          type: 'application/octet-stream',
        }),
      );
    } catch (error) {
      toast.error(t('Error'), { description: requestErrorMessage(error as Error) });
    } finally {
      setFetching(false);
    }
  }, [year]);

  const reasonId = useId();
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="outline"
        className="flex items-center gap-2"
        onClick={download}
        disabled={!!disabledReason || fetching}
        aria-describedby={disabledReason ? reasonId : undefined}
      >
        {fetching ? <Spinner /> : <Download className="h-4 w-4" />}
        {t('Download file')}
      </Button>
      {disabledReason && (
        <span id={reasonId} className="text-xs text-muted-foreground">
          {disabledReason}
        </span>
      )}
    </span>
  );
}
