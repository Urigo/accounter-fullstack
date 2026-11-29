import { useCallback, useRef, useState, type ReactElement } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { useClient } from 'urql';
import {
  DepreciationReportXlsxDocument,
  type DepreciationReportFilter,
} from '../../../../gql/graphql.js';
import { base64ToBytes, downloadFile } from '../../../../helpers/files.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../providers/urql-error-handler.js';
import { Button } from '../../../ui/button.js';
import { Spinner } from '../../../ui/spinner.js';
import type { TranslateFn } from './i18n.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DepreciationReportXlsx($filters: DepreciationReportFilter!) {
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
  const client = useClient();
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
      const { data, error } = await client
        .query(
          DepreciationReportXlsxDocument,
          { filters },
          // This button reports its own failure (one toast, not two). The workbook carries a
          // generation stamp and reflects the current books, so it is never served from a cache.
          { ...SUPPRESS_ERROR_TOAST_CONTEXT, requestPolicy: 'network-only' },
        )
        .toPromise();
      const file = data?.depreciationReportXlsx;
      if (error || !file) {
        toast.error(t('exportForm1342XlsxFailed'), {
          // the GraphQL message, without urql's "[GraphQL] " / "[Network] " prefix
          description:
            error?.graphQLErrors[0]?.message ?? error?.networkError?.message ?? error?.message,
        });
        return;
      }
      downloadFile(
        new File([base64ToBytes(file.encodedContent)], file.fileName, { type: file.mimeType }),
      );
    } finally {
      inFlight.current = false;
      setFetching(false);
    }
  }, [client, filters, t]);

  return (
    <Button variant="outline" onClick={download} disabled={disabled || fetching}>
      {fetching ? <Spinner /> : <FileSpreadsheet className="size-4" />}
      {t('exportForm1342Xlsx')}
    </Button>
  );
}
