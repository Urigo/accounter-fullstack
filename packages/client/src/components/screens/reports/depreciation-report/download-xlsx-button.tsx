import { useCallback, useRef, useState, type ReactElement } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { type DepreciationReportFilter } from '../../../../gql/schema-types.js';
import { base64ToBytes, downloadFile } from '../../../../helpers/files.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import type { DownloadXlsxButtonQuery } from '../../../../relay/__generated__/DownloadXlsxButtonQuery.graphql.js';
import { fetchCompleteAnswer } from '../../../../relay/fetch-complete-answer.js';
import { Button } from '../../../ui/button.js';
import { Spinner } from '../../../ui/spinner.js';
import type { TranslateFn } from './i18n.js';

const downloadXlsxButtonQuery = graphql`
  query DownloadXlsxButtonQuery($filters: DepreciationReportFilter!) {
    depreciationReportXlsx(filters: $filters) {
      id
      fileName
      mimeType
      encodedContent
    }
  }
`;

type Props = {
  /** The filters of the report on screen; the file is generated for exactly these */
  filters: DepreciationReportFilter;
  /** While the report loads, or when there is none, there is nothing to export */
  disabled?: boolean;
  t: TranslateFn;
};

/** Downloads the depreciation report as a form 1342 XLSX workbook, generated on click */
export function DepreciationXlsxDownloadButton({ filters, disabled, t }: Props): ReactElement {
  const [fetching, setFetching] = useState(false);
  // guards a double click that lands before the disabled state re-renders
  const inFlight = useRef(false);

  const download = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setFetching(true);
    try {
      // Asked for on each click: the file reflects the current books.
      const data = await fetchCompleteAnswer<DownloadXlsxButtonQuery>(downloadXlsxButtonQuery, {
        filters,
      });
      const file = data.depreciationReportXlsx;
      if (!file) {
        throw new Error(t('exportForm1342XlsxFailed'));
      }
      downloadFile(
        new File([base64ToBytes(file.encodedContent)], file.fileName, { type: file.mimeType }),
      );
    } catch (error) {
      toast.error(t('exportForm1342XlsxFailed'), {
        description: requestErrorMessage(error as Error),
      });
    } finally {
      inFlight.current = false;
      setFetching(false);
    }
  }, [filters, t]);

  return (
    <Button variant="outline" onClick={download} disabled={disabled || fetching}>
      {fetching ? <Spinner /> : <FileSpreadsheet className="size-4" />}
      {t('exportForm1342Xlsx')}
    </Button>
  );
}
