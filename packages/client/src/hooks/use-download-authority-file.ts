import { useCallback, useState } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { downloadEncodedFile } from '../helpers/payroll.js';
import { requestErrorMessage } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseDownloadAuthorityFileQuery } from '../relay/__generated__/UseDownloadAuthorityFileQuery.graphql.js';
import { fetchCompleteAnswer } from '../relay/fetch-complete-answer.js';

const query = graphql`
  query UseDownloadAuthorityFileQuery($id: UUID!) {
    authoritySnapshotFile(id: $id) {
      id
      fileName
      mimeType
      contentBase64
    }
  }
`;

/** Downloads the exported page a snapshot was read from, as it was received. */
export function useDownloadAuthorityFile(): {
  /** The id of the file being fetched */
  downloadingId: string | null;
  downloadAuthorityFile: (id: string) => Promise<void>;
} {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const downloadAuthorityFile = useCallback(async (id: string) => {
    setDownloadingId(id);
    try {
      const { authoritySnapshotFile: file } =
        await fetchCompleteAnswer<UseDownloadAuthorityFileQuery>(query, { id });
      if (
        !file ||
        !downloadEncodedFile({
          fileName: file.fileName,
          mimeType: file.mimeType,
          encodedContent: file.contentBase64,
        })
      ) {
        toast.error(t('The file was not found'));
      }
    } catch (error) {
      toast.error(t('Could not download the file'), {
        description: requestErrorMessage(error as Error),
        closeButton: true,
      });
    } finally {
      setDownloadingId(null);
    }
  }, []);

  return { downloadingId, downloadAuthorityFile };
}
