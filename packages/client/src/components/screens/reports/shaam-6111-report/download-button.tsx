import { useCallback, useState, type ReactElement } from 'react';
import { Download } from 'lucide-react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { base64ToBytes, downloadFile } from '../../../../helpers/files.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { t } from '../../../../i18n/index.js';
import type { DownloadButtonShaam6111FileQuery } from '../../../../relay/__generated__/DownloadButtonShaam6111FileQuery.graphql.js';
import { fetchCompleteAnswer } from '../../../../relay/fetch-complete-answer.js';
import { Button } from '../../../ui/button.js';
import { Spinner } from '../../../ui/spinner.js';

const downloadButtonShaam6111FileQuery = graphql`
  query DownloadButtonShaam6111FileQuery($year: Int!, $businessId: UUID) {
    shaam6111(year: $year, businessId: $businessId) {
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
  businessId: string;
  /** Whether the report passed validation; an invalid report has no file to download. */
  disabled?: boolean;
};

/** Downloads the 6111 file for upload to SHAAM (Windows-1255, as the server encoded it). */
export function Shaam6111DownloadButton({ year, businessId, disabled }: Props): ReactElement {
  const [fetching, setFetching] = useState(false);

  const download = useCallback(async () => {
    setFetching(true);
    try {
      // Asked for on each click: the file reflects the current books.
      const data = await fetchCompleteAnswer<DownloadButtonShaam6111FileQuery>(
        downloadButtonShaam6111FileQuery,
        { year, businessId },
      );
      const { file } = data.shaam6111;
      if (!file) {
        throw new Error(t('Failed to generate the 6111 file'));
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
  }, [year, businessId]);

  // The title sits on a wrapper: a disabled button has `pointer-events: none` and never shows it
  return (
    <span title={disabled ? t('Resolve the blocking issues to download the file') : undefined}>
      <Button
        variant="outline"
        className="flex items-center gap-2"
        onClick={download}
        disabled={disabled || fetching}
      >
        {fetching ? <Spinner /> : <Download className="h-4 w-4" />}
        הורד קובץ
      </Button>
    </span>
  );
}
