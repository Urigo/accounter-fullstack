import { useCallback, useState } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import type { NetSuiteBankFeedRequest } from '../gql/schema-types.js';
import { downloadEncodedFile } from '../helpers/payroll.js';
import { requestErrorMessage } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseDownloadBankStatementQuery } from '../relay/__generated__/UseDownloadBankStatementQuery.graphql.js';
import { fetchCompleteAnswer } from '../relay/fetch-complete-answer.js';

const query = graphql`
  query UseDownloadBankStatementQuery($request: NetSuiteBankFeedRequest!) {
    netSuiteBankStatementFile(request: $request) {
      id
      fileName
      mimeType
      encodedContent
      transactionCount
    }
  }
`;

/** Downloads the lines of a bank account or card as the CSV file that NetSuite imports. */
export function useDownloadBankStatement(): {
  /** The key of the account whose file is being made */
  downloadingKey: string | null;
  downloadBankStatement: (request: NetSuiteBankFeedRequest) => Promise<void>;
} {
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const downloadBankStatement = useCallback(async (request: NetSuiteBankFeedRequest) => {
    const id = `bankStatement-${request.accountMappingKey}`;
    setDownloadingKey(request.accountMappingKey);
    toast.loading(t('Making the file'), { id });
    try {
      const { netSuiteBankStatementFile: file } =
        await fetchCompleteAnswer<UseDownloadBankStatementQuery>(query, { request });
      if (file.transactionCount === 0) {
        // NetSuite refuses a file with no lines
        toast.info(t('No lines in these dates'), { id });
        return;
      }
      downloadEncodedFile(file);
      toast.success(t('Downloaded'), {
        id,
        description:
          file.transactionCount === 1
            ? t('{fileName}, 1 line', { fileName: file.fileName })
            : t('{fileName}, {count} lines', {
                fileName: file.fileName,
                count: file.transactionCount,
              }),
      });
    } catch (error) {
      toast.error(t('Could not make the file'), {
        id,
        description: requestErrorMessage(error as Error),
        duration: 100_000,
        closeButton: true,
      });
    } finally {
      setDownloadingKey(null);
    }
  }, []);

  return { downloadingKey, downloadBankStatement };
}
