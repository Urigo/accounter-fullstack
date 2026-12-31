import type { ReactElement } from 'react';
import { t } from '../../i18n/index.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';

interface Props {
  /** The number of records the query asked for, and so the most it can have returned */
  limit: number;
}

/** Tells the reader that a ledger list stopped at its limit: it asks for the newest records, so older rows may be missing */
export function LedgerTruncationNotice({ limit }: Props): ReactElement {
  return (
    <Alert data-testid="ledger-truncation" className="mb-4">
      <AlertTitle>{t('Ledger records may be incomplete')}</AlertTitle>
      <AlertDescription>
        {t('Showing the newest {limit} records; older records may be missing.', {
          limit: limit.toLocaleString('en-US'),
        })}{' '}
        {t('Narrow the period to see them.')}
      </AlertDescription>
    </Alert>
  );
}
