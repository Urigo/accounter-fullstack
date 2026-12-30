import { useCallback, useState, type ReactElement } from 'react';
import { FileDigit } from 'lucide-react';
import { fetchQuery, graphql, useRelayEnvironment } from 'react-relay';
import { toast } from 'sonner';
import { downloadFile } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import type { PcnGeneratorQuery } from '../../../relay/__generated__/PcnGeneratorQuery.graphql.js';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { FAILURE_REPORTED_BY_CALLER } from '../../../relay/network.js';
import { Tooltip } from '../../common/index.js';
import { Button } from '../../ui/button.js';

const pcnGeneratorQuery = graphql`
  query PcnGeneratorQuery($monthDate: TimelessDate!, $financialEntityId: UUID!) {
    pcnFile(monthDate: $monthDate, financialEntityId: $financialEntityId) {
      reportContent
      fileName
    }
  }
`;

type Props = {
  filter: VatReportFilter;
  isLoading: boolean;
  /** A button with its name, rather than an icon. */
  labelled?: boolean;
};

/** Builds the month's PCN874 file on the server and downloads it. */
export const PCNGenerator = ({
  filter: { monthDate, financialEntityId },
  isLoading,
  labelled = false,
}: Props): ReactElement => {
  const environment = useRelayEnvironment();
  const [fetching, setFetching] = useState(false);

  const generate = useCallback(async (): Promise<void> => {
    setFetching(true);
    try {
      // Built anew on every click. A failure with no file is reported here, by the button.
      const data = await fetchQuery<PcnGeneratorQuery>(
        environment,
        pcnGeneratorQuery,
        { monthDate, financialEntityId },
        { fetchPolicy: 'network-only', networkCacheConfig: FAILURE_REPORTED_BY_CALLER },
      ).toPromise();
      if (!data) {
        throw new Error('No data');
      }
      const blob = new File([data.pcnFile.reportContent], 'pcn874.txt', { type: 'text/plain' });
      downloadFile(blob);
    } catch (error) {
      const message = 'Error generating PCN874 file';
      console.error(`${message}:`, error);
      toast.error(t('Error'), {
        description: t('Error generating PCN874 file'),
        duration: 5000,
        closeButton: true,
      });
    } finally {
      setFetching(false);
    }
  }, [environment, monthDate, financialEntityId]);

  if (labelled) {
    return (
      <Button disabled={fetching || isLoading} onClick={() => void generate()}>
        <FileDigit className="size-4" />
        {fetching ? t('Generating PCN874…') : t('Generate PCN874 file')}
      </Button>
    );
  }
  return (
    <Tooltip content={t('Generate and Download PCN874 File')}>
      <Button
        disabled={fetching || isLoading}
        variant="outline"
        size="icon"
        className="size-7.5"
        onClick={() => void generate()}
      >
        <FileDigit className="size-5" />
      </Button>
    </Tooltip>
  );
};
